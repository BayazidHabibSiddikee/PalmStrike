import { productionResponseHeaders } from './server/responseHeaders.ts';
import { FixedStepClock } from './server/fixedStepClock.ts';
import { productionReadiness } from './server/productionReadiness.ts';
import { RoomVoiceService, createVoiceTransport, voiceConfiguration, voiceIceServers } from './server/roomVoice.ts';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { randomBytes, randomInt } from 'node:crypto';
import { WEAPONS, weaponStatAdjustment } from './src/platform/weaponRegistry.ts';
import type { WeaponId } from './src/platform/weaponRegistry.ts';

type RoomMode = '1v1' | '4v4' | 'royale';
type GamePackId = 'hand_combat' | 'sword_duel' | 'wrestling_brawl' | 'sorcery_clash';
type TeamSide = 'red' | 'blue' | 'ffa' | 'spectator';

interface PackTuning {
  dmg: number;
  range: number;
  speed: number;
  chi: number;
}

const PACK_TUNING: Record<GamePackId, PackTuning> = {
  hand_combat: { dmg: 1.0, range: 1.0, speed: 1.0, chi: 1.0 },
  sword_duel: { dmg: 1.12, range: 1.28, speed: 0.96, chi: 1.05 },
  wrestling_brawl: { dmg: 1.22, range: 0.95, speed: 0.92, chi: 1.15 },
  sorcery_clash: { dmg: 0.96, range: 1.45, speed: 1.08, chi: 1.35 },
};

const MOVE_SPECS: Record<
  string,
  { dmg: number; range: number; dur: number; chi: number; guardBreak?: boolean }
> = {
  left_punch: { dmg: 9, range: 1.35, dur: 0.34, chi: 10 },
  right_punch: { dmg: 12, range: 1.4, dur: 0.4, chi: 14 },
  heavy_strike: { dmg: 20, range: 1.5, dur: 0.62, chi: 18, guardBreak: true },
  kick: { dmg: 14, range: 1.6, dur: 0.7, chi: 14 },
  special: { dmg: 28, range: 2.5, dur: 0.72, chi: 0, guardBreak: true },
  dodge_left: { dmg: 0, range: 0, dur: 0.34, chi: 0 },
  dodge_right: { dmg: 0, range: 0, dur: 0.34, chi: 0 },
};

interface ServerFighter {
  id: string;
  name: string;
  styleId: string;
  weaponId: WeaponId;
  ready: boolean;
  team: TeamSide;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  chi: number;
  guard: number;
  stamina: number;
  exhausted: boolean;
  move: string;
  moveTimer: number;
  moveDur: number;
  hitDone: boolean;
  blocking: boolean;
  strongGuard: boolean;
  parryTimer: number;
  dodgeTimer: number;
  hitstunTimer: number;
  respawnTimer: number;
  ko: boolean;
  kills: number;
  deaths: number;
  inputX: number;
  inputZ: number;
  inputExpiresAt?: number;
  walkX?: number;
  walkZ?: number;
  vx: number;
  vz: number;
}

interface RoomEvent {
  id: number;
  kind: 'hit' | 'parry' | 'block' | 'break' | 'ko' | 'slip';
  x: number;
  z: number;
  text: string;
  targetId: string;
  attackerId: string;
  ttl: number;
}

interface ClientConn {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  spectator: boolean;
  name: string;
  styleId: string;
  messageWindowStartedAt: number;
  messageCount: number;
  resumeToken: string;
  voiceToken: string;
}

interface ArenaRoom {
  code: string;
  mode: RoomMode;
  gamePack: GamePackId;
  phase: 'lobby' | 'fighting' | 'ended';
  hostId: string;
  roundTimer: number;
  roundNumber: number;
  roundTransitionTimer: number;
  countdown: number;
  roundDraw: boolean;
  redScore: number;
  blueScore: number;
  winnerText: string;
  winnerId: string;
  rematchVotes: Set<string>;
  nextEventId: number;
  fighters: Map<string, ServerFighter>;
  clients: Map<string, ClientConn>;
  reservations: Map<string, { conn: ClientConn; expiresAt: number }>;
  events: RoomEvent[];
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RING_RADIUS = 5.6;
const KNOCKBACK_DECAY = 9; // exponential velocity decay, in 1/s
const WEAPON_IDS = new Set(Object.keys(WEAPONS));

function clampToRing(f: { x: number; z: number }): void {
  const len = Math.hypot(f.x, f.z);
  if (len > RING_RADIUS) {
    f.x = (f.x / len) * RING_RADIUS;
    f.z = (f.z / len) * RING_RADIUS;
  }
}

function genRoomCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[randomInt(CODE_CHARS.length)];
  }
  return out;
}

function maxFightersForMode(mode: RoomMode): number {
  return mode === '1v1' ? 2 : 8;
}

function pickTeam(room: ArenaRoom): TeamSide {
  if (room.mode === 'royale') return 'ffa';
  let red = 0;
  let blue = 0;
  for (const f of room.fighters.values()) {
    if (f.team === 'red') red++;
    else if (f.team === 'blue') blue++;
  }
  return red <= blue ? 'red' : 'blue';
}

function rebalanceTeams(room: ArenaRoom): void {
  let index = 0;
  for (const fighter of room.fighters.values()) {
    fighter.team = room.mode === 'royale' ? 'ffa' : index++ % 2 === 0 ? 'red' : 'blue';
  }
}

function assignSpawns(room: ArenaRoom): void {
  const reds: ServerFighter[] = [];
  const blues: ServerFighter[] = [];
  const ffas: ServerFighter[] = [];
  for (const f of room.fighters.values()) {
    if (f.team === 'red') reds.push(f);
    else if (f.team === 'blue') blues.push(f);
    else ffas.push(f);
  }

  reds.forEach((f, idx) => {
    const spread = (idx - (reds.length - 1) * 0.5) * 1.35;
    f.x = spread;
    f.z = 0.9;
    f.yaw = Math.PI;
  });
  blues.forEach((f, idx) => {
    const spread = (idx - (blues.length - 1) * 0.5) * 1.35;
    f.x = spread;
    f.z = -0.9;
    f.yaw = 0;
  });
  ffas.forEach((f, idx) => {
    const angle = (idx / Math.max(1, ffas.length)) * Math.PI * 2;
    f.x = Math.sin(angle) * 2.05;
    f.z = Math.cos(angle) * 2.05;
    f.yaw = Math.atan2(-f.x, -f.z);
  });
}

function resetFighterForFight(f: ServerFighter): void {
  f.hp = 100;
  f.maxHp = 100;
  f.chi = 30;
  f.guard = 0;
  f.stamina = 100;
  f.exhausted = false;
  f.move = 'none';
  f.moveTimer = 0;
  f.moveDur = 0;
  f.hitDone = false;
  f.blocking = false;
  f.strongGuard = false;
  f.parryTimer = 0;
  f.dodgeTimer = 0;
  f.hitstunTimer = 0;
  f.respawnTimer = 0;
  f.ko = false;
  f.kills = 0;
  f.deaths = 0;
  f.vx = 0;
  f.vz = 0;
  f.walkX = f.walkZ = 0;
  f.inputX = f.inputZ = 0;
  f.inputExpiresAt = 0;
}

function pushEvent(
  room: ArenaRoom,
  ev: Omit<RoomEvent, 'id' | 'ttl'>,
): void {
  room.events.push({
    ...ev,
    id: room.nextEventId++,
    ttl: 1.5,
  });
  if (room.events.length > 24) {
    room.events.splice(0, room.events.length - 24);
  }
}

function broadcastRoom(room: ArenaRoom): void {
  let spectators = 0;
  for (const c of room.clients.values()) {
    if (c.spectator) spectators++;
  }
  const payload = JSON.stringify({
    type: 'room_state',
    roomCode: room.code,
    mode: room.mode,
    gamePack: room.gamePack,
    phase: room.phase,
    hostId: room.hostId,
    roundTimer: Number(room.roundTimer.toFixed(1)),
    roundNumber: room.roundNumber,
    roundTransitionTimer: Number(room.roundTransitionTimer.toFixed(1)),
    countdown: Math.ceil(room.countdown),
    redScore: room.redScore,
    blueScore: room.blueScore,
    winnerId: room.winnerId || '',
    winnerText: room.winnerText,
    rematchVotes: room.rematchVotes.size,
    rematchRequired: room.fighters.size,
    rematchVoterIds: Array.from(room.rematchVotes),
    maxPlayers: maxFightersForMode(room.mode),
    spectatorCount: spectators,
    fighters: Array.from(room.fighters.values()).map((f) => ({
      id: f.id,
      name: f.name,
      styleId: f.styleId,
      weaponId: f.weaponId,
      ready: f.ready,
      team: f.team,
      x: Number(f.x.toFixed(3)),
      z: Number(f.z.toFixed(3)),
      yaw: Number(f.yaw.toFixed(3)),
      hp: Math.round(f.hp),
      maxHp: f.maxHp,
      chi: Math.round(f.chi),
      guard: Math.round(f.guard),
      stamina: Math.round(f.stamina),
      exhausted: f.exhausted,
      move: f.move,
      moveProgress: f.moveDur > 0 ? Number(Math.min(1, f.moveTimer / f.moveDur).toFixed(2)) : 0,
      blocking: f.blocking,
      strongGuard: f.strongGuard,
      dodging: f.dodgeTimer > 0,
      hitstun: f.hitstunTimer > 0,
      ko: f.ko,
      kills: f.kills,
      deaths: f.deaths,
    })),
    events: room.events.map(({ ttl: _ttl, ...rest }) => rest),
  });

  for (const c of room.clients.values()) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

function stepRoom(room: ArenaRoom, dt: number): void {
  const now = Date.now();
  // Expire transient combat events
  for (let i = room.events.length - 1; i >= 0; i--) {
    room.events[i].ttl -= dt;
    if (room.events[i].ttl <= 0) room.events.splice(i, 1);
  }

  if (room.phase !== 'fighting') return;
  if (room.countdown > 0) {
    room.countdown = Math.max(0, Math.round((room.countdown - dt) * 1000) / 1000);
    return;
  }

  if (room.mode === '1v1' && room.roundTransitionTimer > 0) {
    room.roundTransitionTimer = Math.max(0, room.roundTransitionTimer - dt);
    if (room.roundTransitionTimer > 0) return;
    if (room.redScore >= 2 || room.blueScore >= 2) {
      room.phase = 'ended';
      room.winnerId = [...room.fighters.values()].find(f => f.team === (room.redScore > room.blueScore ? 'red' : 'blue'))?.id ?? '';
      room.winnerText = room.redScore > room.blueScore ? 'PLAYER RED WINS THE DUEL!' : 'PLAYER BLUE WINS THE DUEL!';
      return;
    }
    if (!room.roundDraw) room.roundNumber += 1;
    room.roundDraw = false;
    room.roundTimer = 99;
    room.events = [];
    for (const fighter of room.fighters.values()) {
      const kills = fighter.kills;
      const deaths = fighter.deaths;
      resetFighterForFight(fighter);
      fighter.kills = kills;
      fighter.deaths = deaths;
    }
    assignSpawns(room);
    return;
  }

  room.roundTimer = Math.max(0, room.roundTimer - dt);
  const pack = PACK_TUNING[room.gamePack] ?? PACK_TUNING.hand_combat;
  const list = Array.from(room.fighters.values());

  // 1. Update timers, movement & attacks
  for (const f of list) {
    if (f.inputExpiresAt && now >= f.inputExpiresAt) {
      f.inputX = f.inputZ = 0;
      f.blocking = f.strongGuard = false;
      f.inputExpiresAt = 0;
    }
    if (f.parryTimer > 0) f.parryTimer = Math.max(0, f.parryTimer - dt);
    if (f.dodgeTimer > 0) f.dodgeTimer = Math.max(0, f.dodgeTimer - dt);
    if (f.hitstunTimer > 0) f.hitstunTimer = Math.max(0, f.hitstunTimer - dt);
    if (f.blocking || f.strongGuard) {
      f.stamina = Math.max(0, f.stamina - dt * (f.strongGuard ? 30 : 18));
      if (f.stamina <= 0) { f.blocking = false; f.strongGuard = false; f.exhausted = true; }
    } else if (f.move === 'none') {
      f.stamina = Math.min(100, f.stamina + dt * 22);
      if (f.exhausted && f.stamina >= 20) f.exhausted = false;
    }
    if (!f.blocking && !f.strongGuard && f.guard > 0) {
      f.guard = Math.max(0, f.guard - dt * 15);
    }

    if (f.ko) {
      if (room.mode !== 'royale' && f.respawnTimer > 0) {
        f.respawnTimer -= dt;
        if (f.respawnTimer <= 0) {
          f.ko = false;
          f.walkX = f.walkZ = 0;
          f.hp = f.maxHp;
          f.guard = 0;
          f.stamina = 100;
          f.exhausted = false;
          f.chi = Math.min(100, f.chi + 20);
          f.x = (Math.random() - 0.5) * 0.8;
          f.z = f.team === 'red' ? 0.9 : f.team === 'blue' ? -0.9 : 0;
        }
      }
      continue;
    }

    // Face nearest active opponent
    let nearest: ServerFighter | null = null;
    let bestD2 = Infinity;
    for (const other of list) {
      if (other.id === f.id || other.ko) continue;
      if (room.mode !== 'royale' && other.team === f.team) continue;
      const dx = other.x - f.x;
      const dz = other.z - f.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = other;
      }
    }

    if (nearest) {
      const aim = Math.atan2(nearest.x - f.x, nearest.z - f.z);
      const delta = Math.atan2(Math.sin(aim - f.yaw), Math.cos(aim - f.yaw));
      f.yaw += delta * -Math.expm1(-24 * dt);
    }
    const speed = f.hitstunTimer > 0 ? 0 :
      f.move !== 'none' || f.blocking || f.strongGuard ? 0.9 : 3.1 * pack.speed;
    const mag = Math.max(1, Math.hypot(f.inputX, f.inputZ));
    const ix = f.inputX / mag, iz = f.inputZ / mag;
    const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
    const tx = (fx * iz - fz * ix) * speed, tz = (fz * iz + fx * ix) * speed;
    if (f.hitstunTimer > 0) {
      f.walkX = f.walkZ = 0;
    } else {
      const vx = f.walkX || 0, vz = f.walkZ || 0;
      const blend = -Math.expm1(-18 * dt), travel = blend / 18;
      f.x += tx * dt + (vx - tx) * travel;
      f.z += tz * dt + (vz - tz) * travel;
      f.walkX = vx + (tx - vx) * blend;
      f.walkZ = vz + (tz - vz) * blend;
    }
    clampToRing(f);

    if (f.move !== 'none') {
      f.moveTimer += dt;
      const prog = f.moveDur > 0 ? f.moveTimer / f.moveDur : 1;
      if (!f.hitDone && prog >= 0.36) {
        f.hitDone = true;
        resolveAuthoritativeHit(room, f, pack);
      }
      if (f.moveTimer >= f.moveDur) {
        f.move = 'none';
        f.moveTimer = 0;
        f.moveDur = 0;
      }
    }
  }

  // Advance all knockback after attacks have been resolved for this tick.
  // Analytic integration keeps the total slide distance stable across tick rates.
  for (const f of list) {
    if (f.ko || (f.vx === 0 && f.vz === 0)) continue;
    const decay = Math.exp(-KNOCKBACK_DECAY * dt);
    const travel = (1 - decay) / KNOCKBACK_DECAY;
    f.x += f.vx * travel;
    f.z += f.vz * travel;
    f.vx *= decay;
    f.vz *= decay;
    if (Math.abs(f.vx) < 0.02) f.vx = 0;
    if (Math.abs(f.vz) < 0.02) f.vz = 0;
    clampToRing(f);
  }

  // 2. Push apart overlapping fighters
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.ko) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (b.ko) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const minSep = 0.95;
      if (dist > 0.001 && dist < minSep) {
        const push = (minSep - dist) * 0.5;
        const nx = dx / dist;
        const nz = dz / dist;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
      } else if (dist <= 0.001) {
        // Deterministic fallback when two fighters occupy exactly the same point.
        a.x -= minSep * 0.5;
        b.x += minSep * 0.5;
      }
    }
  }
  for (const f of list) {
    if (!f.ko) clampToRing(f);
  }

  if (room.mode === '1v1' && room.roundTransitionTimer > 0) return;

  // 3. Check match win conditions
  const targetScore = room.mode === '1v1' ? 2 : 8;
  if (room.mode === 'royale') {
    const alive = list.filter((f) => !f.ko);
    if (list.length >= 2 && alive.length <= 1) {
      room.phase = 'ended';
      room.winnerId = alive[0]?.id ?? '';
      room.winnerText = alive[0]
        ? `${alive[0].name.toUpperCase()} WINS ROYALE!`
        : 'DRAW MATCH!';
    } else if (room.roundTimer <= 0) {
      const sorted = alive.sort((a, b) => b.kills - a.kills || b.hp - a.hp);
      room.phase = 'ended';
      room.winnerId = sorted[0]?.id ?? '';
      room.winnerText = sorted[0]
        ? `${sorted[0].name.toUpperCase()} TOPS ROYALE!`
        : 'TIME UP!';
    }
  } else if (room.mode === '1v1') {
    if (room.roundTimer <= 0) {
      const red = list.find((fighter) => fighter.team === 'red');
      const blue = list.find((fighter) => fighter.team === 'blue');
      room.roundDraw = !!red && !!blue && red.hp === blue.hp;
      if (red && blue && red.hp !== blue.hp) {
        if (red.hp > blue.hp) room.redScore += 1;
        else room.blueScore += 1;
      }
      room.roundTransitionTimer = 2.4;
    }
  } else {
    if (room.redScore >= targetScore) {
      room.phase = 'ended';
      room.winnerText = 'TEAM RED VICTORY!';
    } else if (room.blueScore >= targetScore) {
      room.phase = 'ended';
      room.winnerText = 'TEAM BLUE VICTORY!';
    } else if (room.roundTimer <= 0) {
      room.phase = 'ended';
      room.winnerText =
        room.redScore > room.blueScore
          ? 'TEAM RED VICTORY!'
          : room.blueScore > room.redScore
            ? 'TEAM BLUE VICTORY!'
            : 'DRAW MATCH!';
    }
  }
}

function resolveAuthoritativeHit(
  room: ArenaRoom,
  attacker: ServerFighter,
  pack: PackTuning,
): void {
  const spec = MOVE_SPECS[attacker.move];
  if (!spec || spec.dmg <= 0) return;
  const weaponReach = room.gamePack === 'sword_duel'
    ? weaponStatAdjustment(attacker.weaponId, 'reachMultiplier')
    : 1;
  const weaponDamage = room.gamePack === 'sword_duel'
    ? weaponStatAdjustment(attacker.weaponId, 'damageMultiplier')
    : 1;
  const maxRange = spec.range * pack.range * weaponReach;

  for (const target of room.fighters.values()) {
    if (target.id === attacker.id || target.ko) continue;
    if (room.mode !== 'royale' && target.team === attacker.team) continue;

    const dx = target.x - attacker.x;
    const dz = target.z - attacker.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxRange + 0.46) continue;

    // Require target roughly in front of attacker's facing cone (~115 deg)
    if (dist > 0.2) {
      const dot = (dx / dist) * Math.sin(attacker.yaw) + (dz / dist) * Math.cos(attacker.yaw);
      if (dot < 0.25 && attacker.move !== 'special') continue;
    }

    const fx = Math.sin(attacker.yaw), fz = Math.cos(attacker.yaw);
    const rx = -fz, rz = fx;
    const side = attacker.move === 'left_punch' ? -0.22 : attacker.move === 'right_punch' ? 0.22 : 0;
    const sx = attacker.x + rx * side, sz = attacker.z + rz * side;
    const vx = fx * maxRange, vz = fz * maxRange;
    const t = Math.max(0, Math.min(1, ((target.x - sx) * vx + (target.z - sz) * vz) / Math.max(1e-8, vx * vx + vz * vz)));
    if ((target.x - sx - vx * t) ** 2 + (target.z - sz - vz * t) ** 2 > 0.46 ** 2) continue;

    if (target.dodgeTimer > 0) {
      target.chi = Math.min(100, target.chi + 14);
      pushEvent(room, {
        kind: 'slip',
        x: target.x,
        z: target.z,
        text: 'SLIP!',
        targetId: target.id,
        attackerId: attacker.id,
      });
      continue;
    }

    const blocking = target.blocking || target.strongGuard;
    if (blocking && target.parryTimer > 0 && attacker.move !== 'special') {
      target.parryTimer = 0;
      target.chi = Math.min(100, target.chi + 22);
      attacker.hitstunTimer = 0.5;
      attacker.move = 'none';
      pushEvent(room, {
        kind: 'parry',
        x: target.x,
        z: target.z,
        text: 'PARRY!',
        targetId: target.id,
        attackerId: attacker.id,
      });
      continue;
    }

    const guardBroken = blocking && !!spec.guardBreak && !target.strongGuard;
    if (blocking && !guardBroken) {
      const chip = Math.max(1, Math.round(spec.dmg * pack.dmg * weaponDamage * (target.strongGuard ? 0.14 : 0.28)));
      target.guard = Math.min(100, target.guard + (attacker.move === 'heavy_strike' ? 35 : 18));
      if (target.guard >= 100) {
        target.guard = 0;
        target.hitstunTimer = 0.72;
        target.blocking = false;
        target.strongGuard = false;
        pushEvent(room, {
          kind: 'break',
          x: target.x,
          z: target.z,
          text: 'CRUSH!',
          targetId: target.id,
          attackerId: attacker.id,
        });
      } else {
        target.hp = Math.max(1, target.hp - chip);
        attacker.chi = Math.min(100, attacker.chi + 5 * pack.chi);
        pushEvent(room, {
          kind: 'block',
          x: target.x,
          z: target.z,
          text: `-${chip}`,
          targetId: target.id,
          attackerId: attacker.id,
        });
      }
      continue;
    }

    const dmg = Math.round(spec.dmg * pack.dmg * weaponDamage * (guardBroken ? 1.18 : 1.0));
    target.hp = Math.max(0, target.hp - dmg);
    target.hitstunTimer = guardBroken ? 0.52 : 0.24;
    target.move = 'none';
    attacker.chi = Math.min(100, attacker.chi + spec.chi * pack.chi);

    if (dist > 0.05) {
      const pushDist = attacker.move === 'special' ? 0.65 : 0.28;
      target.vx += (dx / dist) * pushDist * KNOCKBACK_DECAY;
      target.vz += (dz / dist) * pushDist * KNOCKBACK_DECAY;
    }

    pushEvent(room, {
      kind: guardBroken ? 'break' : 'hit',
      x: target.x,
      z: target.z,
      text: `-${dmg}`,
      targetId: target.id,
      attackerId: attacker.id,
    });

    if (target.hp <= 0) {
      target.ko = true;
      target.vx = 0;
      target.vz = 0;
      target.deaths += 1;
      target.respawnTimer = room.mode === '1v1' ? 0 : 2.6;
      attacker.kills += 1;
      if (attacker.team === 'red') room.redScore += 1;
      else if (attacker.team === 'blue') room.blueScore += 1;
      pushEvent(room, {
        kind: 'ko',
        x: target.x,
        z: target.z,
        text: 'K.O.!',
        targetId: target.id,
        attackerId: attacker.id,
      });
      if (room.mode === '1v1') room.roundTransitionTimer = 2.4;
    }
  }
}

function startRoomMatch(room: ArenaRoom): void {
  if (room.mode === '4v4') {
    const red = [...room.fighters.values()].filter(f => f.team === 'red').length;
    if (Math.abs(2 * red - room.fighters.size) > 1) rebalanceTeams(room);
  }
  room.phase = 'fighting';
  room.countdown = room.mode === '1v1' ? 3 : 0;
  room.redScore = 0;
  room.blueScore = 0;
  room.roundNumber = 1;
  room.roundTransitionTimer = 0;
  room.roundDraw = false;
  room.winnerId = '';
  room.winnerText = '';
  room.roundTimer = room.mode === '1v1' ? 99 : 120;
  room.events = [];
  room.rematchVotes.clear();
  for (const fighter of room.fighters.values()) resetFighterForFight(fighter);
  assignSpawns(room);
}

async function main(): Promise<void> {
  const app = express();
  const projectRoot = path.dirname(fileURLToPath(import.meta.url));
  const staticRoot = path.resolve(projectRoot, process.env.PALMSTRIKE_STATIC_ROOT || 'dist');
  if (process.env.NODE_ENV === 'production') app.use(productionResponseHeaders);
  app.use(express.json({ limit: '32kb' }));

  const rooms = new Map<string, ArenaRoom>();
  const voice = new RoomVoiceService(createVoiceTransport(process.env), () => voiceIceServers(process.env));
  let clientSeq = 1;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, voice: voiceConfiguration(process.env) });
  });

  app.post('/api/voice/:room/:action', async (req, res) => {
    const room = rooms.get(String(req.params.room).toUpperCase());
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const member = room?.clients.get(typeof body.playerId === 'string' ? body.playerId : '');
    if (!room || !member || member.spectator || typeof body.voiceToken !== 'string' ||
      body.voiceToken !== member.voiceToken) {
      res.status(403).json({ error: 'Voice access is not authorized for this room member.' });
      return;
    }
    const action = String(req.params.action);
    if (room.phase === 'ended' && action !== 'leave') {
      res.status(409).json({ error: 'This room is no longer active.' });
      return;
    }
    if (!voiceConfiguration(process.env).sfuConfigured && action !== 'leave') {
      res.status(503).json({ error: 'Voice chat is not configured on the room server.' });
      return;
    }
    const result = await voice.handle(member, action, body,
      () => rooms.get(room.code) === room && room.clients.get(member.id) === member &&
        (room.phase !== 'ended' || action === 'leave'),
      () => room.clients.values());
    res.status(result.status).json(result.data);
  });

  app.get('/api/ready', (_req, res) => {
    const production = process.env.NODE_ENV === 'production';
    const ready = !production || productionReadiness(staticRoot);
    res.status(ready ? 200 : 503).json({ ready });
  });

  app.get('/api/rooms', (_req, res) => {
    const list = Array.from(rooms.values()).map((r) => {
      let spectators = 0;
      for (const c of r.clients.values()) {
        if (c.spectator) spectators++;
      }
      return {
        code: r.code,
        mode: r.mode,
        gamePack: r.gamePack,
        players: r.fighters.size,
        maxPlayers: maxFightersForMode(r.mode),
        spectators,
        phase: r.phase,
      };
    });
    res.json({ rooms: list });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws/arena',
    maxPayload: 16 * 1024,
    perMessageDeflate: false,
  });

  const detachClient = (conn: ClientConn) => {
    if (!conn.roomCode) return;
    const room = rooms.get(conn.roomCode);
    conn.roomCode = null;
    voice.release(conn);
    if (!room) return;

    room.clients.delete(conn.id);
    room.reservations.delete(conn.id);
    room.fighters.delete(conn.id);
    room.rematchVotes.delete(conn.id);

    if (room.clients.size === 0 && room.reservations.size === 0) {
      rooms.delete(room.code);
      return;
    }

    if (room.hostId === conn.id) {
      const next = room.fighters.keys().next().value ?? room.clients.keys().next().value;
      if (next) room.hostId = next;
    }
    if (room.phase === 'fighting') {
      const remaining = [...room.fighters.values()];
      if (room.mode === 'royale') {
        const alive = remaining.filter(f => !f.ko);
        if (alive.length <= 1) {
          room.phase = 'ended';
          room.winnerId = alive[0]?.id ?? '';
          room.winnerText = alive[0] ? alive[0].name.toUpperCase() + ' WINS ROYALE!' : 'DRAW MATCH!';
        }
      } else if (!remaining.some(f => f.team === 'red') || !remaining.some(f => f.team === 'blue')) {
        room.phase = 'ended';
        room.roundTransitionTimer = 0;
        const winner = remaining[0]?.team;
        if (winner === 'red') room.redScore = room.mode === '1v1' ? 2 : 8;
        if (winner === 'blue') room.blueScore = room.mode === '1v1' ? 2 : 8;
        room.winnerText = winner ? 'TEAM ' + winner.toUpperCase() + ' WINS BY FORFEIT' : 'DRAW MATCH!';
      }
    }
    if (room.phase === 'ended') {
      for (const member of room.clients.values()) voice.release(member);
    }
    if (room.phase === 'ended' && room.fighters.size >= 2 && room.rematchVotes.size >= room.fighters.size) {
      startRoomMatch(room);
    }
    broadcastRoom(room);
  };

  const reserveClient = (conn: ClientConn) => {
    const room = conn.roomCode ? rooms.get(conn.roomCode) : undefined;
    if (!room || room.phase !== 'fighting' || !room.fighters.has(conn.id) || room.reservations.has(conn.id)) {
      detachClient(conn);
      return;
    }
    const fighter = room.fighters.get(conn.id)!;
    fighter.inputX = 0;
    fighter.inputZ = 0;
    fighter.walkX = fighter.walkZ = 0;
    fighter.blocking = false;
    fighter.strongGuard = false;
    // Suppress pending hits without resetting recovery or attack cooldowns.
    fighter.hitDone = true;
    voice.release(conn);
    room.clients.delete(conn.id);
    room.reservations.set(conn.id, { conn, expiresAt: Date.now() + 15000 });
    broadcastRoom(room);
  };

  wss.on('connection', (ws, request) => {
    const conn: ClientConn = {
      id: `p_${clientSeq++}_${Math.random().toString(36).slice(2, 6)}`,
      ws,
      roomCode: null,
      spectator: false,
      name: 'Fighter',
      styleId: 'boxing',
      messageWindowStartedAt: Date.now(),
      messageCount: 0,
      resumeToken: randomBytes(32).toString('hex'),
      voiceToken: randomBytes(32).toString('hex'),
    };

    const handleMessage = (raw: unknown) => {
      const now = Date.now();
      if (now - conn.messageWindowStartedAt >= 1000) {
        conn.messageWindowStartedAt = now;
        conn.messageCount = 0;
      }
      conn.messageCount += 1;
      if (conn.messageCount > 90) {
        ws.close(1008, 'Message rate limit exceeded');
        detachClient(conn);
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', ts: msg.ts }));
        return;
      }

      if (msg.type === 'create_room' || msg.type === 'join_room') {
        // Validate the destination before leaving an existing room.
        const requestedCode = String(msg.roomCode ?? '')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 6);
        const requestedRoom = msg.type === 'join_room' ? rooms.get(requestedCode) : undefined;
        if (requestedRoom && requestedRoom.code === conn.roomCode) {
          ws.send(JSON.stringify({ type: 'error', message: 'Already in this room.' }));
          return;
        }
        if (msg.type === 'join_room' && !requestedRoom) {
          ws.send(JSON.stringify({ type: 'error', message: `Room ${requestedCode || '?'} not found.` }));
          return;
        }
        detachClient(conn);
        const mode: RoomMode =
          msg.mode === '1v1' || msg.mode === '4v4' || msg.mode === 'royale'
            ? msg.mode
            : '4v4';
        const gamePack: GamePackId =
          msg.gamePack === 'hand_combat' ||
          msg.gamePack === 'sword_duel' ||
          msg.gamePack === 'wrestling_brawl' ||
          msg.gamePack === 'sorcery_clash'
            ? msg.gamePack
            : 'hand_combat';
        const requestedName = typeof msg.name === 'string'
          ? msg.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
          : '';
        conn.name = requestedName ? requestedName.slice(0, 18) : 'Fighter';
        conn.styleId =
          typeof msg.styleId === 'string' && /^[a-z0-9_-]{1,24}$/i.test(msg.styleId)
            ? msg.styleId
            : 'boxing';

        let room: ArenaRoom | undefined;
        if (msg.type === 'create_room') {
          let code = genRoomCode();
          while (rooms.has(code)) code = genRoomCode();
          room = {
            code,
            mode,
            gamePack,
            phase: 'lobby',
            hostId: conn.id,
            roundTimer: mode === '1v1' ? 99 : 120,
            roundNumber: 1,
            roundTransitionTimer: 0,
            countdown: 0,
            roundDraw: false,
            redScore: 0,
            blueScore: 0,
            winnerId: '',
            winnerText: '',
            rematchVotes: new Set(),
            nextEventId: 1,
            fighters: new Map(),
            clients: new Map(),
            reservations: new Map(),
            events: [],
          };
          rooms.set(code, room);
        } else {
          room = requestedRoom;
        }

        if (!room) return;

        const cap = maxFightersForMode(room.mode);
        const asSpectator = !!msg.spectate || room.fighters.size >= cap || room.phase === 'fighting';
        conn.roomCode = room.code;
        conn.spectator = asSpectator;
        room.clients.set(conn.id, conn);

        let team: TeamSide = 'spectator';
        if (!asSpectator) {
          if (!room.fighters.has(room.hostId)) room.hostId = conn.id;
          team = pickTeam(room);
          const fighter: ServerFighter = {
            id: conn.id,
            name: conn.name,
            styleId: conn.styleId,
            weaponId: 'chevalier_sword',
            ready: false,
            team,
            x: 0,
            z: 0,
            yaw: 0,
            hp: 100,
            maxHp: 100,
            chi: 30,
            guard: 0,
            stamina: 100,
            exhausted: false,
            move: 'none',
            moveTimer: 0,
            moveDur: 0,
            hitDone: false,
            blocking: false,
            strongGuard: false,
            parryTimer: 0,
            dodgeTimer: 0,
            hitstunTimer: 0,
            respawnTimer: 0,
            ko: false,
            kills: 0,
            deaths: 0,
            inputX: 0,
            inputZ: 0,
            vx: 0,
            vz: 0,
          };
          room.fighters.set(conn.id, fighter);
          if (room.phase !== 'fighting') assignSpawns(room);
        }

        ws.send(
          JSON.stringify({
            type: 'joined',
            selfId: conn.id,
            roomCode: room.code,
            team,
            resumeToken: asSpectator ? '' : conn.resumeToken,
            voiceToken: asSpectator ? '' : conn.voiceToken,
          }),
        );
        broadcastRoom(room);
        return;
      }

      if (!conn.roomCode) return;
      const room = rooms.get(conn.roomCode);
      if (!room) return;

      if (msg.type === 'room_config' && conn.id === room.hostId && room.phase === 'lobby') {
        for (const fighter of room.fighters.values()) fighter.ready = false;
        if (msg.mode === '1v1' || msg.mode === '4v4' || msg.mode === 'royale') {
          if (msg.mode === room.mode || room.fighters.size <= maxFightersForMode(msg.mode)) {
            room.mode = msg.mode;
            rebalanceTeams(room);
            assignSpawns(room);
          }
        }
        if (
          msg.gamePack === 'hand_combat' ||
          msg.gamePack === 'sword_duel' ||
          msg.gamePack === 'wrestling_brawl' ||
          msg.gamePack === 'sorcery_clash'
        ) {
          room.gamePack = msg.gamePack;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'switch_team' && !conn.spectator && room.phase === 'lobby' && room.mode === '4v4') {
        const f = room.fighters.get(conn.id);
        if (f && (msg.team === 'red' || msg.team === 'blue')) {
          const redCount = Array.from(room.fighters.values()).filter((fighter) => fighter.team === 'red' && fighter.id !== f.id).length;
          const blueCount = Array.from(room.fighters.values()).filter((fighter) => fighter.team === 'blue' && fighter.id !== f.id).length;
          const nextRedCount = redCount + Number(msg.team === 'red');
          const nextBlueCount = blueCount + Number(msg.team === 'blue');
          if (Math.abs(nextRedCount - nextBlueCount) <= 1) {
            f.team = msg.team;
            assignSpawns(room);
            broadcastRoom(room);
          }
        }
        return;
      }

      if (msg.type === 'select_weapon' && !conn.spectator && room.phase === 'lobby' && room.gamePack === 'sword_duel') {
        const fighter = room.fighters.get(conn.id);
        const weaponId = msg.weaponId;
        if (fighter && typeof weaponId === 'string' && WEAPON_IDS.has(weaponId)) {
          fighter.weaponId = weaponId as WeaponId;
          broadcastRoom(room);
        }
        return;
      }

      if (msg.type === 'ready' && room.phase === 'lobby' && !conn.spectator) {
        const fighter = room.fighters.get(conn.id);
        if (fighter) fighter.ready = msg.ready === true;
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'start_match' && conn.id === room.hostId && room.phase === 'lobby') {
        if (room.fighters.size < 2) {
          ws.send(JSON.stringify({
            type: 'error',
            message: 'At least two fighters must join before the match can start.',
          }));
          return;
        }
        if ([...room.fighters.values()].some(f => f.id !== room.hostId && !f.ready)) {
          ws.send(JSON.stringify({ type: 'error', message: 'Waiting for fighters to ready up.' }));
          return;
        }
        startRoomMatch(room);
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'rematch' && room.phase === 'ended' && !conn.spectator && room.fighters.has(conn.id)) {
        room.rematchVotes.add(conn.id);
        if (room.fighters.size >= 2 && room.rematchVotes.size >= room.fighters.size) {
          startRoomMatch(room);
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'input' && room.countdown <= 0 && !conn.spectator && room.phase === 'fighting') {
        const f = room.fighters.get(conn.id);
        if (!f || f.ko) return;
        const mx = typeof msg.moveX === 'number' && Number.isFinite(msg.moveX) ? msg.moveX : 0;
        const mz = typeof msg.moveZ === 'number' && Number.isFinite(msg.moveZ) ? msg.moveZ : 0;
        f.inputExpiresAt = Date.now() + 500;
        f.inputX = Math.max(-1, Math.min(1, mx));
        f.inputZ = Math.max(-1, Math.min(1, mz));

        const nextBlock = msg.blocking === true;
        const nextGuard = msg.strongGuard === true;
        if ((nextBlock || nextGuard) && (f.stamina <= 0 || f.exhausted)) { f.blocking = false; f.strongGuard = false; }
        else {
        if ((nextBlock && !f.blocking) || (nextGuard && !f.strongGuard)) {
          f.parryTimer = 0.24;
        }
        f.blocking = nextBlock;
        f.strongGuard = nextGuard;
        }

        const action = typeof msg.action === 'string' ? msg.action : 'none';
        if (
          msg.pressed === true &&
          action !== 'none' &&
          action !== 'block' &&
          action !== 'strong_guard' &&
          f.move === 'none' &&
          f.hitstunTimer <= 0
        ) {
          const spec = Object.hasOwn(MOVE_SPECS, action) ? MOVE_SPECS[action] : undefined;
          if (!spec) return;
          if (action === 'special' && f.chi < 100) return;
          const staminaCost: Record<string, number> = { left_punch: 8, right_punch: 9, heavy_strike: 20, kick: 16, special: 24, dodge_left: 10, dodge_right: 10 };
          const cost = staminaCost[action] ?? 0;
          if (f.exhausted || f.stamina < cost) return;
          f.stamina = Math.max(0, f.stamina - cost);
          if (f.stamina <= 0) f.exhausted = true;
          if (action === 'special') f.chi = 0;
          const pack = PACK_TUNING[room.gamePack] ?? PACK_TUNING.hand_combat;
          f.move = action;
          f.moveTimer = 0;
          const weaponSpeed = room.gamePack === 'sword_duel'
            ? weaponStatAdjustment(f.weaponId, 'attackSpeedMultiplier')
            : 1;
          f.moveDur = spec.dur / (pack.speed * weaponSpeed);
          f.hitDone = false;
          if (action === 'dodge_left' || action === 'dodge_right') {
            f.dodgeTimer = 0.34;
          }
        }
      }
    };

    ws.on('message', handleMessage);
    // Browser clients send their initial room request in the upgrade URL.
    // Keep the message-based handshake for existing native clients.
    const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
    const action = params.get('action');
    if (action === 'join' && ws.protocol.startsWith('ps-resume.')) {
      const token = ws.protocol.slice('ps-resume.'.length);
      const code = (params.get('room') ?? '').toUpperCase();
      const room = rooms.get(code);
      const reservation = room && [...room.reservations.values()].find(item =>
        item.expiresAt > Date.now() && item.conn.resumeToken === token);
      // A network partition can leave the old socket apparently open.
      const active = room?.phase === 'fighting'
        ? [...room.clients.values()].find(item => !item.spectator && item.resumeToken === token)
        : undefined;
      const previous = reservation?.conn ?? active;
      if (!room || !previous || room.phase === 'lobby') {
        ws.send(JSON.stringify({ type: 'error', message: 'The reconnect window has expired.' }));
        ws.close(1008, 'Invalid reconnect');
      } else {
        room.reservations.delete(previous.id);
        room.clients.delete(previous.id);
        conn.id = previous.id;
        conn.roomCode = room.code;
        conn.name = previous.name;
        conn.styleId = previous.styleId;
        voice.release(previous);
        previous.roomCode = null;
        if (active) previous.ws.close(4001, 'Session resumed elsewhere');
        room.clients.set(conn.id, conn);
        const fighter = room.fighters.get(conn.id)!;
        fighter.inputX = 0;
        fighter.inputZ = 0;
        fighter.walkX = fighter.walkZ = 0;
        fighter.blocking = false;
        fighter.strongGuard = false;
        fighter.hitDone = true;
        ws.send(JSON.stringify({ type: 'joined', selfId: conn.id, roomCode: room.code,
          team: fighter.team, resumeToken: conn.resumeToken, voiceToken: conn.voiceToken }));
        broadcastRoom(room);
      }
    } else if (action === 'create' || action === 'join') {
      handleMessage(JSON.stringify({
        type: action + '_room', roomCode: params.get('room'), mode: params.get('mode'),
        gamePack: params.get('gamePack'), name: params.get('name'),
        styleId: params.get('styleId'), spectate: params.get('spectate') === '1',
      }));
    }
    ws.on('close', code => code === 1006 || code === 1011 ? reserveClient(conn) : detachClient(conn));
    ws.on('error', () => { /* The close event handles cleanup. */ });
  });

  // 20 Hz Authoritative Simulation Tick across all independent rooms
  const simulationClock = new FixedStepClock(performance.now());
  const simulationTimer = setInterval(() => {
    const steps = simulationClock.advance(performance.now());
    if (steps === 0) return;
    for (const room of rooms.values()) {
      for (const reservation of room.reservations.values()) {
        if (reservation.expiresAt <= Date.now()) detachClient(reservation.conn);
      }
      const previousPhase = room.phase;
      for (let i = 0; i < steps; i++) stepRoom(room, 0.05);
      // Send one snapshot per callback even when recovering several ticks.
      if (room.phase === 'ended' && previousPhase !== 'ended') {
        for (const member of room.clients.values()) voice.release(member);
      }
      if (room.phase === 'fighting' || room.phase !== previousPhase) {
        broadcastRoom(room);
      }
    }
  }, 50);

  let closeDevelopmentServer: (() => Promise<void>) | undefined;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    closeDevelopmentServer = () => vite.close();
    app.use(vite.middlewares);
  } else {
    const distDir = staticRoot;
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      }),
    );
    app.use(express.static(distDir, { maxAge: '5m' }));
    app.get('/{*splat}', (req, res) => {
      // Missing files and API endpoints must not masquerade as the SPA entry.
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      if (path.extname(req.path)) {
        res.sendStatus(404);
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(simulationTimer);
    void closeDevelopmentServer?.().catch(error => console.error("Failed to close Vite:", error));
    // Close upgraded connections explicitly because HTTP shutdown excludes them.
    for (const client of wss.clients) client.close(1001, 'Server shutting down');
    wss.close();
    const deadline = setTimeout(() => {
      for (const client of wss.clients) client.terminate();
      server.closeAllConnections();
    }, 3000);
    deadline.unref();
    server.close(() => clearTimeout(deadline));
    server.closeIdleConnections();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`PalmStrike Authoritative Arena Server listening on :${port}`);
  });
}

void main();
