import express from 'express';
import http from 'node:http';
import https from 'node:https';
import {readFileSync} from 'node:fs';
import {lanHostConfig,sameLanOrigin,validLanHost} from './src/server/lanConfig.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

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
  left_punch: { dmg: 9, range: 1.75, dur: 0.34, chi: 10 },
  right_punch: { dmg: 12, range: 1.85, dur: 0.4, chi: 14 },
  heavy_strike: { dmg: 20, range: 2.0, dur: 0.62, chi: 18, guardBreak: true },
  special: { dmg: 28, range: 2.5, dur: 0.72, chi: 0, guardBreak: true },
  dodge_left: { dmg: 0, range: 0, dur: 0.34, chi: 0 },
  dodge_right: { dmg: 0, range: 0, dur: 0.34, chi: 0 },
};

interface ServerFighter {
  id: string;
  name: string;
  styleId: string;
  team: TeamSide;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  chi: number;
  guard: number;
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
  lastInputAt: number;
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
  spell?: string;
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
}

interface RoomSpell {
  id:number; move:string; ownerId:string; targetId:string; x:number; z:number; age:number; ownerDeaths:number; targetDeaths:number;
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
  roundCountdown: number;
  redScore: number;
  blueScore: number;
  winnerText: string;
  notice: string;
  matchId: string;
  nextEventId: number;
  nextSpellId:number;
  spells:RoomSpell[];
  fighters: Map<string, ServerFighter>;
  clients: Map<string, ClientConn>;
  events: RoomEvent[];
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RING_RADIUS = 5.6;
const KNOCKBACK_DECAY = 9; // exponential velocity decay, in 1/s
const MAX_ROOM_SPELLS = 24;
const SPELL_LIFETIME = 1.35;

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
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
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

// Held camera input is a short lease on authoritative server receipt time.
const INPUT_LEASE_MS = 500;
function clearHeldInput(f: ServerFighter): void {
  f.inputX = f.inputZ = 0;
  f.blocking = f.strongGuard = false;
  f.parryTimer = 0;
  f.lastInputAt = 0;
}
function expireHeldInput(f: ServerFighter, now: number): void {
  if (f.ko || !Number.isFinite(f.lastInputAt) || f.lastInputAt <= 0 ||
      now < f.lastInputAt || now - f.lastInputAt >= INPUT_LEASE_MS) clearHeldInput(f);
}

function resetFighterForFight(f: ServerFighter): void {
  f.hp = 100;
  f.maxHp = 100;
  f.chi = 30;
  f.guard = 0;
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
  clearHeldInput(f);
  f.vx = 0;
  f.vz = 0;
}

/** Reopen the same code without carrying old combat data or awarding a result. */
function returnRoomToLobby(room: ArenaRoom, notice: string): void {
  room.phase='lobby';
  room.matchId=crypto.randomUUID(); // reject late starts and inputs from the old generation
  room.roundTimer=room.mode==='1v1'?99:120;
  room.roundNumber=1;
  room.roundCountdown=room.roundTransitionTimer=room.redScore=room.blueScore=0;
  room.winnerText='';
  room.notice=notice;
  room.events=[];
  room.spells=[];
  for(const f of room.fighters.values())resetFighterForFight(f);
  assignSpawns(room);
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
    matchId: room.matchId,
    hostId: room.hostId,
    roundTimer: Number(room.roundTimer.toFixed(1)),
    roundNumber: room.roundNumber,
    roundTransitionTimer: Number(room.roundTransitionTimer.toFixed(1)),
    roundCountdown: room.roundCountdown,
    redScore: room.redScore,
    blueScore: room.blueScore,
    winnerText: room.winnerText,
    notice: room.notice,
    maxPlayers: maxFightersForMode(room.mode),
    spectatorCount: spectators,
    fighters: Array.from(room.fighters.values()).map((f) => ({
      id: f.id,
      name: f.name,
      styleId: f.styleId,
      team: f.team,
      x: Number(f.x.toFixed(3)),
      z: Number(f.z.toFixed(3)),
      yaw: Number(f.yaw.toFixed(3)),
      hp: Math.round(f.hp),
      maxHp: f.maxHp,
      chi: Math.round(f.chi),
      guard: Math.round(f.guard),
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
    spells: (room.phase === 'fighting' && room.roundCountdown === 0 && room.roundTransitionTimer === 0 ? room.spells : []).map(({id, move, ownerId, targetId, x, z})=>({id,move,ownerId,targetId,x:Number(x.toFixed(3)),z:Number(z.toFixed(3))})),
  });

  for (const c of room.clients.values()) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

function stepRoom(room: ArenaRoom, dt: number, now = Date.now()): void {
  // Expire every fighter before resolving any hit (independent of iteration order).
  for (const f of room.fighters.values()) {
    if (room.phase !== 'fighting' || room.roundCountdown > 0 || room.roundTransitionTimer > 0) clearHeldInput(f);
    else expireHeldInput(f, now);
  }
  // Expire transient combat events
  for (let i = room.events.length - 1; i >= 0; i--) {
    room.events[i].ttl -= dt;
    if (room.events[i].ttl <= 0) room.events.splice(i, 1);
  }

  if (room.phase !== 'fighting') { room.spells.length=0; return; }
  if (room.roundCountdown > 0) {
    room.spells.length=0;
    room.roundCountdown = Math.max(0, room.roundCountdown - dt);
    if (room.roundCountdown < 1e-6) room.roundCountdown = 0;
    return;
  }

  if (room.mode === '1v1' && room.roundTransitionTimer > 0) {
    room.spells.length=0;
    room.roundTransitionTimer = Math.max(0, room.roundTransitionTimer - dt);
    if (room.roundTransitionTimer > 0) return;
    if (room.redScore >= 2 || room.blueScore >= 2) {
      room.phase = 'ended';
      room.winnerText = room.redScore > room.blueScore ? 'PLAYER RED WINS THE DUEL!' : 'PLAYER BLUE WINS THE DUEL!';
      return;
    }
    room.roundNumber += 1;
    room.roundTimer = 99;
    room.roundCountdown = 3;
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
    if (f.parryTimer > 0) f.parryTimer = Math.max(0, f.parryTimer - dt);
    if (f.dodgeTimer > 0) f.dodgeTimer = Math.max(0, f.dodgeTimer - dt);
    if (f.hitstunTimer > 0) f.hitstunTimer = Math.max(0, f.hitstunTimer - dt);
    if (!f.blocking && !f.strongGuard && f.guard > 0) {
      f.guard = Math.max(0, f.guard - dt * 15);
    }

    if (f.ko) {
      if (room.mode !== 'royale' && f.respawnTimer > 0) {
        f.respawnTimer -= dt;
        if (f.respawnTimer <= 0) {
          f.ko = false;
          f.hp = f.maxHp;
          f.guard = 0;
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
      f.yaw = Math.atan2(nearest.x - f.x, nearest.z - f.z);
    }

    // Move along world-space or facing-relative axes
    const spd =
      f.hitstunTimer > 0
        ? 0
        : f.move !== 'none' || f.blocking || f.strongGuard
          ? 0.9
          : 3.1 * pack.speed;
    if (spd > 0 && (f.inputX !== 0 || f.inputZ !== 0)) {
      // Normalize movement so diagonal input cannot exceed straight-line speed.
      let ix = f.inputX;
      let iz = f.inputZ;
      const inputMagnitude = Math.hypot(ix, iz);
      if (inputMagnitude > 1) {
        ix /= inputMagnitude;
        iz /= inputMagnitude;
      }
      const fwdX = Math.sin(f.yaw);
      const fwdZ = Math.cos(f.yaw);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      f.x += (fwdX * iz + rightX * ix) * spd * dt;
      f.z += (fwdZ * iz + rightZ * ix) * spd * dt;
    }

    clampToRing(f);

    if (f.move !== 'none') {
      f.moveTimer += dt;
      const prog = f.moveDur > 0 ? f.moveTimer / f.moveDur : 1;
      if (!f.hitDone && prog >= 0.36) {
        f.hitDone = true;
        if(room.gamePack==="sorcery_clash")castRoomSpell(room,f,pack);
        else resolveAuthoritativeHit(room, f, pack);
      }
      if (f.moveTimer >= f.moveDur) {
        f.move = 'none';
        f.moveTimer = 0;
        f.moveDur = 0;
      }
    }
  }

  advanceRoomSpells(room,dt,pack);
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
      room.winnerText = alive[0]
        ? `${alive[0].name.toUpperCase()} WINS ROYALE!`
        : 'DRAW MATCH!';
    } else if (room.roundTimer <= 0) {
      const sorted = [...list].sort((a, b) => b.kills - a.kills || b.hp - a.hp);
      room.phase = 'ended';
      room.winnerText = sorted[0]
        ? `${sorted[0].name.toUpperCase()} TOPS ROYALE!`
        : 'TIME UP!';
    }
  } else if (room.mode === '1v1') {
    if (room.roundTimer <= 0) {
      const red = list.find((fighter) => fighter.team === 'red');
      const blue = list.find((fighter) => fighter.team === 'blue');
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
  if(room.phase!=="fighting"||room.roundTransitionTimer>0)room.spells.length=0;
}

function spellSpeed(move:string):number {
  return move === "special" ? 12.2 : move === "heavy_strike" ? 9.2 : 11;
}
function castRoomSpell(room:ArenaRoom, attacker:ServerFighter, pack:PackTuning):void {
  const move = attacker.move, spec = MOVE_SPECS[move];
  if (!spec || spec.dmg <= 0) return;
  const candidates: {target:ServerFighter;distance:number}[] = [];
  for (const target of room.fighters.values()) {
    if (target === attacker || target.ko || room.mode !== "royale" && target.team === attacker.team) continue;
    const dx = target.x - attacker.x, dz = target.z - attacker.z, distance = Math.hypot(dx, dz);
    if (distance > spec.range * pack.range + .35) continue;
    if (distance > .2 && move !== "special" && (dx*Math.sin(attacker.yaw)+dz*Math.cos(attacker.yaw))/distance < .25) continue;
    candidates.push({target,distance});
  }
  candidates.sort((a,b)=>a.distance-b.distance || (a.target.id < b.target.id ? -1 : a.target.id > b.target.id ? 1 : 0));
  const targets = candidates.slice(0, move === "special" ? 3 : 1);
  for (const {target} of targets) {
    if (room.spells.length >= MAX_ROOM_SPELLS) break;
    room.spells.push({id:room.nextSpellId++,move,ownerId:attacker.id,targetId:target.id,
      x:attacker.x,z:attacker.z,age:0,ownerDeaths:attacker.deaths,targetDeaths:target.deaths});
  }
}
function advanceRoomSpells(room:ArenaRoom,dt:number,pack:PackTuning):void {
  if (room.gamePack !== "sorcery_clash" || room.phase !== "fighting" || room.roundCountdown > 0 || room.roundTransitionTimer > 0) {
    room.spells.length=0;return;
  }
  const surviving:RoomSpell[]=[];
  for (const s of room.spells) {
    if (room.roundTransitionTimer > 0) break;
    const owner=room.fighters.get(s.ownerId),target=room.fighters.get(s.targetId);
    if (!owner||!target||owner.ko||target.ko||owner.deaths!==s.ownerDeaths||target.deaths!==s.targetDeaths||
        (room.mode!=="royale"&&owner.team===target.team)) continue;
    // A new cast is visible in one authoritative snapshot before advancing.
    if(s.age===0){s.age=dt;surviving.push(s);continue;}
    s.age+=dt;if(s.age>=SPELL_LIFETIME)continue;
    const dx=target.x-s.x,dz=target.z-s.z,d=Math.hypot(dx,dz);
    const step=spellSpeed(s.move)*dt;
    if(d<=.42+step){resolveAuthoritativeHit(room,owner,pack,target,s.move);continue;}
    s.x+=dx/d*step;s.z+=dz/d*step;surviving.push(s);
  }
  room.spells=room.roundTransitionTimer>0?[]:surviving;
}
function resolveAuthoritativeHit(
  room: ArenaRoom,
  attacker: ServerFighter,
  pack: PackTuning,
  onlyTarget?: ServerFighter,
  spellMove?: string,
): void {
  const move = spellMove ?? attacker.move;
  const spec = MOVE_SPECS[move];
  if (!spec || spec.dmg <= 0) return;
  const maxRange = spec.range * pack.range + 0.35;

  for (const target of room.fighters.values()) {
    if (target.id === attacker.id || target.ko || (onlyTarget && target !== onlyTarget)) continue;
    if (room.mode !== 'royale' && target.team === attacker.team) continue;

    const dx = target.x - attacker.x;
    const dz = target.z - attacker.z;
    const dist = Math.hypot(dx, dz);
    if (!onlyTarget && dist > maxRange) continue;

    // Require target roughly in front of attacker's facing cone (~115 deg)
    if (!onlyTarget && dist > 0.2) {
      const dot = (dx / dist) * Math.sin(attacker.yaw) + (dz / dist) * Math.cos(attacker.yaw);
      if (dot < 0.25 && move !== 'special') continue;
    }

    if (target.dodgeTimer > 0) {
      target.chi = Math.min(100, target.chi + 14);
      pushEvent(room, {
        kind: 'slip',
        x: target.x,
        z: target.z,
        text: 'SLIP!',
        targetId: target.id,
        attackerId: attacker.id,
        ...(spellMove ? { spell: spellMove } : {}),
      });
      continue;
    }

    const blocking = target.blocking || target.strongGuard;
    if (blocking && target.parryTimer > 0 && move !== 'special') {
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
        ...(spellMove ? { spell: spellMove } : {}),
      });
      continue;
    }

    const guardBroken = blocking && !!spec.guardBreak && !target.strongGuard;
    if (blocking && !guardBroken) {
      const chip = Math.max(1, Math.round(spec.dmg * pack.dmg * (target.strongGuard ? 0.14 : 0.28)));
      target.guard = Math.min(100, target.guard + (move === 'heavy_strike' ? 35 : 18));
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
          ...(spellMove ? { spell: spellMove } : {}),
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
          ...(spellMove ? { spell: spellMove } : {}),
        });
      }
      continue;
    }

    const dmg = Math.round(spec.dmg * pack.dmg * (guardBroken ? 1.18 : 1.0));
    target.hp = Math.max(0, target.hp - dmg);
    target.hitstunTimer = guardBroken ? 0.52 : 0.24;
    target.move = 'none';
    attacker.chi = Math.min(100, attacker.chi + spec.chi * pack.chi);

    if (dist > 0.05) {
      const pushDist = move === 'special' ? 0.65 : 0.28;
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
      ...(spellMove ? { spell: spellMove } : {}),
    });

    if (target.hp <= 0) {
      target.ko = true;
      clearHeldInput(target);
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

async function main(): Promise<void> {
  const rehearsal = process.env.PALMSTRIKE_REHEARSAL === '1';
  const localConfig = rehearsal ? lanHostConfig(process.env) : null;
  if(rehearsal && process.env.NODE_ENV !== 'production')throw Error('Use the production rehearsal build for private device testing.');
  const app = express();
  if(localConfig) app.use((req,res,next)=>{
    if(!validLanHost(req.headers.host,localConfig)){res.sendStatus(403);return;}
    const host=req.headers.host;
    const httpOrigin=(localConfig.secure?'https://':'http://')+host;
    const wsOrigin=(localConfig.secure?'wss://':'ws://')+host;
    // No remote media, network inference, ad requests or third-party frames.
    res.setHeader('Content-Security-Policy', "default-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' blob: data:; connect-src 'self' "+httpOrigin+" "+wsOrigin+" blob: data:; frame-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    res.setHeader('Permissions-Policy','camera=(self), microphone=()');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    next();
  });
  app.use(express.json({ limit: '32kb' }));

  const rooms = new Map<string, ArenaRoom>();
  let clientSeq = 1;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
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

  const server = localConfig?.secure ? https.createServer({cert:readFileSync(localConfig.cert!),key:readFileSync(localConfig.key!)}, app) : http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws/arena',
    ...(localConfig?{verifyClient:(info:{origin:string;req:http.IncomingMessage})=>validLanHost(info.req.headers.host,localConfig)&&sameLanOrigin(info.origin,info.req.headers.host,localConfig.secure)}:{}),
    maxPayload: 16 * 1024,
    perMessageDeflate: false,
  });

  const detachClient = (conn: ClientConn) => {
    if (!conn.roomCode) return;
    const room = rooms.get(conn.roomCode);
    conn.roomCode = null;
    if (!room) return;

    room.clients.delete(conn.id);
    const fighterLeft=room.fighters.delete(conn.id);

    if (room.clients.size === 0) {
      rooms.delete(room.code);
      return;
    }

    if (room.hostId === conn.id) {
      const next = Array.from(room.clients.values()).find(c=>!c.spectator) ?? room.clients.values().next().value;
      room.hostId = next?.id ?? '';
    }
    if(fighterLeft&&room.phase==='fighting')returnRoomToLobby(room,'Match cancelled because a fighter left. Invite a fighter and start again.');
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
    };

    ws.on('message', (raw) => {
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

      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      handleMessage(msg);
    });

    // The browser client uses query-based create/join, like the Cloudflare Worker.
    // Keep the legacy JSON handshake supported as well.
    const query = new URL(request.url ?? '/ws/arena', 'http://localhost').searchParams;
    const action = query.get('action');
    if (action === 'create' || action === 'join') {
      handleMessage({
        type: action === 'create' ? 'create_room' : 'join_room',
        mode: query.get('mode'), gamePack: query.get('gamePack'),
        name: query.get('name'), styleId: query.get('styleId'),
        roomCode: query.get('room'), spectate: query.get('spectate') === '1',
      });
    }

    function handleMessage(msg: Record<string, unknown>): void {
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', ts: msg.ts }));
        return;
      }

      if (msg.type === 'create_room' || msg.type === 'join_room') {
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
            roundCountdown: 0,
            redScore: 0,
            blueScore: 0,
            winnerText: '',
            notice: '',
            matchId: '',
            nextEventId: 1,
            nextSpellId:1,
            spells:[],
            fighters: new Map(),
            clients: new Map(),
            events: [],
          };
          rooms.set(code, room);
        } else {
          const code = String(msg.roomCode ?? '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 6);
          room = rooms.get(code);
          if (!room) {
            ws.send(JSON.stringify({ type: 'error', message: `Room ${code || '?'} not found.` }));
            return;
          }
        }

        const cap = maxFightersForMode(room.mode);
        const asSpectator = !!msg.spectate || room.fighters.size >= cap || room.phase !== 'lobby';
        conn.roomCode = room.code;
        conn.spectator = asSpectator;
        room.clients.set(conn.id, conn);

        let team: TeamSide = 'spectator';
        if (!asSpectator) {
          team = pickTeam(room);
          const fighter: ServerFighter = {
            id: conn.id,
            name: conn.name,
            styleId: conn.styleId,
            team,
            x: 0,
            z: 0,
            yaw: 0,
            hp: 100,
            maxHp: 100,
            chi: 30,
            guard: 0,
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
            lastInputAt: 0,
            vx: 0,
            vz: 0,
          };
          room.fighters.set(conn.id, fighter);
          if (room.phase === 'lobby') assignSpawns(room);
        }

        ws.send(
          JSON.stringify({
            type: 'joined',
            selfId: conn.id,
            roomCode: room.code,
            team,
          }),
        );
        broadcastRoom(room);
        return;
      }

      if (!conn.roomCode) return;
      const room = rooms.get(conn.roomCode);
      if (!room) return;

      if (msg.type === 'room_config' && conn.id === room.hostId && room.phase === 'lobby') {
        if (msg.mode === '1v1' || msg.mode === '4v4' || msg.mode === 'royale') {
          if(msg.mode==='1v1'&&room.fighters.size>2){
            ws.send(JSON.stringify({type:'error',message:'A duel supports two fighters. Ask extra fighters to leave first.'}));return;
          }
          if(msg.mode!==room.mode){
            room.mode=msg.mode;
            let index=0;for(const f of room.fighters.values())f.team=room.mode==='royale'?'ffa':index++%2===0?'red':'blue';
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
          f.team = msg.team;
          assignSpawns(room);
          broadcastRoom(room);
        }
        return;
      }

      if (msg.type === 'reopen_lobby' && conn.id === room.hostId && room.phase === 'ended' &&
          (msg.matchId === undefined || msg.matchId === room.matchId)) {
        returnRoomToLobby(room,'Room reopened. Invite new fighters before starting.');
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'start_match' && conn.id === room.hostId && (room.phase === 'lobby' || room.phase === 'ended') &&
          (msg.matchId === undefined || msg.matchId === room.matchId)) {
        if (room.fighters.size < 2) {
          ws.send(JSON.stringify({
            type: 'error',
            message: 'At least two fighters must join before the match can start.',
          }));
          return;
        }
        if (room.mode !== 'royale' && (!Array.from(room.fighters.values()).some(f => f.team === 'red') ||
            !Array.from(room.fighters.values()).some(f => f.team === 'blue'))) {
          ws.send(JSON.stringify({ type: 'error', message: 'Both teams need a fighter.' }));
          return;
        }
        room.phase = 'fighting';
        room.matchId = crypto.randomUUID();
        room.redScore = 0;
        room.blueScore = 0;
        room.roundNumber = 1;
        room.roundTransitionTimer = 0;
        room.roundCountdown = 3;
        room.winnerText = '';
        room.notice = '';
        room.roundTimer = room.mode === '1v1' ? 99 : 120;
        room.events = [];
        room.spells = [];
        for (const f of room.fighters.values()) {
          resetFighterForFight(f);
        }
        assignSpawns(room);
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'input' && !conn.spectator && room.phase === 'fighting' &&
        room.roundCountdown <= 0 && room.roundTransitionTimer <= 0 &&
        (msg.matchId === undefined || msg.matchId === room.matchId) &&
        (msg.roundNumber === undefined || msg.roundNumber === room.roundNumber)) {
        const f = room.fighters.get(conn.id);
        if (!f || f.ko) return;
        const receivedAt = Date.now();
        expireHeldInput(f, receivedAt);
        f.lastInputAt = receivedAt;
        const mx = typeof msg.moveX === 'number' && Number.isFinite(msg.moveX) ? msg.moveX : 0;
        const mz = typeof msg.moveZ === 'number' && Number.isFinite(msg.moveZ) ? msg.moveZ : 0;
        f.inputX = Math.max(-1, Math.min(1, mx));
        f.inputZ = Math.max(-1, Math.min(1, mz));

        const nextBlock = msg.blocking === true;
        const nextGuard = msg.strongGuard === true;
        if ((nextBlock && !f.blocking) || (nextGuard && !f.strongGuard)) {
          f.parryTimer = 0.24;
        }
        f.blocking = nextBlock;
        f.strongGuard = nextGuard;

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
          if (action === 'special') f.chi = 0;
          const pack = PACK_TUNING[room.gamePack] ?? PACK_TUNING.hand_combat;
          f.move = action;
          f.moveTimer = 0;
          f.moveDur = spec.dur / pack.speed;
          f.hitDone = false;
          if (action === 'dodge_left' || action === 'dodge_right') {
            f.dodgeTimer = 0.34;
          }
        }
      }
    }

    ws.on('close', () => detachClient(conn));
    ws.on('error', () => detachClient(conn));
  });

  // 20 Hz Authoritative Simulation Tick across all independent rooms
  setInterval(() => {
    for (const room of rooms.values()) {
      const wasFighting = room.phase === 'fighting';
      stepRoom(room, 0.05);
      if (wasFighting) {
        broadcastRoom(room);
      }
    }
  }, 50);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const distDir = path.join(__dirname, rehearsal ? 'dist-rehearsal' : 'dist');
    if (rehearsal) app.use('/vrm', (_req, res) => { res.sendStatus(404); });
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      }),
    );
    // Versioned, hash-pinned hand AI assets: never fall through to SPA HTML
    // when a packaged model or WASM file is missing.
    app.use('/hand-ai', express.static(path.join(distDir, 'hand-ai'), {
      maxAge: '1y',
      immutable: true,
      fallthrough: false,
    }));
    app.use(express.static(distDir, { maxAge: '5m' }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = localConfig?.port ?? (Number(process.env.PORT) || 3000);
  server.listen(port, localConfig?.bind ?? '0.0.0.0', () => {
    console.log(localConfig ? `PalmStrike private rehearsal: ${localConfig.secure?'https':'http'}://${localConfig.bind}:${port}` : `PalmStrike Authoritative Arena Server listening on :${port}`);
  });
}

void main();
