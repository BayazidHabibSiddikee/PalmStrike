import { DurableObject } from "cloudflare:workers";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RING_RADIUS = 5.6;
const KNOCKBACK_DECAY = 9;
function clampToRing(fighter) {
  const len = Math.hypot(fighter.x, fighter.z);
  if (len > RING_RADIUS) {
    fighter.x = (fighter.x / len) * RING_RADIUS;
    fighter.z = (fighter.z / len) * RING_RADIUS;
  }
}
const PACK_TUNING = {
  hand_combat: { dmg: 1, range: 1, speed: 1, chi: 1 },
  sword_duel: { dmg: 1.12, range: 1.28, speed: 0.96, chi: 1.05 },
  wrestling_brawl: { dmg: 1.22, range: 0.95, speed: 0.92, chi: 1.15 },
  sorcery_clash: { dmg: 0.96, range: 1.45, speed: 1.08, chi: 1.35 },
};
const MOVE_SPECS = {
  left_punch: { dmg: 9, range: 1.35, dur: 0.34, chi: 10 },
  right_punch: { dmg: 12, range: 1.4, dur: 0.4, chi: 14 },
  heavy_strike: { dmg: 20, range: 1.5, dur: 0.62, chi: 18, guardBreak: true },
  kick: { dmg: 14, range: 1.6, dur: 0.7, chi: 14 },
  special: { dmg: 28, range: 2.5, dur: 0.72, chi: 0, guardBreak: true },
  dodge_left: { dmg: 0, range: 0, dur: 0.34, chi: 0 },
  dodge_right: { dmg: 0, range: 0, dur: 0.34, chi: 0 },
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function makeCode() {
  let code = "";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  for (const byte of bytes) code += CODE_CHARS[byte % CODE_CHARS.length];
  return code;
}

function validMode(value) {
  return value === "1v1" || value === "4v4" || value === "royale";
}
function validPack(value) {
  return value === "hand_combat" || value === "sword_duel" ||
    value === "wrestling_brawl" || value === "sorcery_clash";
}
function maxFighters(mode) {
  return mode === "1v1" ? 2 : 8;
}
function safeName(value) {
  if (typeof value !== "string") return "Fighter";
  const name = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return name ? name.slice(0, 18) : "Fighter";
}
function safeStyle(value) {
  return typeof value === "string" && /^[a-z0-9_-]{1,24}$/i.test(value) ? value : "boxing";
}
function safePlayerId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : crypto.randomUUID();
}
function serializeRoomClient(conn) {
  return {
    id: conn.id,
    playerId: conn.playerId,
    name: conn.name,
    styleId: conn.styleId,
    spectator: conn.spectator,
    voiceToken: conn.voiceToken,
    resumeToken: conn.resumeToken || "",
    voice: conn.voice || null,
    messageWindowStartedAt: conn.messageWindowStartedAt,
    messageCount: conn.messageCount,
  };
}
async function callRealtimeSfu(env, path, method, body) {
  const appId = String(env.REALTIME_SFU_APP_ID || "").trim();
  const secret = String(env.REALTIME_SFU_BEARER_TOKEN || "").trim();
  if (!appId || !secret) {
    throw new Error("Voice chat is not configured on the room server yet.");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let response;
  try {
    response = await fetch("https://rtc.live.cloudflare.com/v1/apps/" +
      encodeURIComponent(appId) + path, {
        method,
        headers: {
          authorization: "Bearer " + secret,
          "content-type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
  } finally {
    clearTimeout(timeout);
  }
  let payload = {};
  try { payload = await response.json(); } catch { /* handled below */ }
  if (!response.ok || payload.errorCode || payload.errorDescription) {
    const upstreamMessage = typeof payload.errorDescription === "string"
      ? payload.errorDescription
      : "Realtime voice service rejected the request.";
    throw new Error(response.status >= 500 ? "Voice service is temporarily unavailable." : upstreamMessage);
  }
  return payload;
}
async function getRealtimeIceServers(env) {
  const keyId = String(env.REALTIME_TURN_KEY_ID || "").trim();
  const keySecret = String(env.REALTIME_TURN_KEY_SECRET || "").trim();
  // Keep local and staging installs usable without TURN, but issue ephemeral
  // relay credentials in production so voice can cross restrictive NATs.
  if (!keyId || !keySecret) {
    return { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], relayAvailable: false };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let response;
  try {
    response = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" +
      encodeURIComponent(keyId) + "/credentials/generate-ice-servers", {
        method: "POST",
        headers: {
          authorization: "Bearer " + keySecret,
          "content-type": "application/json",
        },
        body: JSON.stringify({ ttl: 3600 }),
        signal: controller.signal,
      });
  } finally {
    clearTimeout(timeout);
  }
  let payload = {};
  try { payload = await response.json(); } catch { /* handled below */ }
  if (!response.ok || !Array.isArray(payload.iceServers) || payload.iceServers.length === 0) {
    throw new Error(response.status >= 500
      ? "Voice relay credentials are temporarily unavailable."
      : "Voice relay credentials could not be created.");
  }
  return { iceServers: payload.iceServers, relayAvailable: true };
}
async function createRealtimeSession(env) {
  const result = await callRealtimeSfu(env, "/sessions/new", "POST");
  if (typeof result.sessionId !== "string" || !result.sessionId) {
    throw new Error("Voice service did not create a media session.");
  }
  return result.sessionId;
}
async function discardRealtimeSession(env, sessionId) {
  if (!sessionId) return;
  await callRealtimeSfu(env, "/sessions/" + encodeURIComponent(sessionId), "DELETE");
}
function makeRoom(code, mode, gamePack, hostId) {
  return {
    code,
    mode,
    gamePack,
    phase: "lobby",
    hostId,
    roundTimer: mode === "1v1" ? 99 : 120,
    roundNumber: 1,
    roundTransitionTimer: 0,
    roundDraw: false,
    redScore: 0,
    blueScore: 0,
    winnerId: "",
    winnerText: "",
    rematchVotes: new Set(),
    nextEventId: 1,
    matchId: "",
    matchStartedAt: 0,
    matchRecorded: false,
    fighters: new Map(),
    clients: new Map(),
    reservations: new Map(),
    events: [],
  };
}
function pickTeam(room) {
  if (room.mode === "royale") return "ffa";
  let red = 0;
  let blue = 0;
  for (const fighter of room.fighters.values()) {
    if (fighter.team === "red") red++;
    else if (fighter.team === "blue") blue++;
  }
  return red <= blue ? "red" : "blue";
}
function rebalanceTeams(room) {
  let index = 0;
  for (const fighter of room.fighters.values()) {
    fighter.team = room.mode === "royale" ? "ffa" : index++ % 2 === 0 ? "red" : "blue";
  }
}
function assignSpawns(room) {
  const reds = [];
  const blues = [];
  const ffas = [];
  for (const fighter of room.fighters.values()) {
    if (fighter.team === "red") reds.push(fighter);
    else if (fighter.team === "blue") blues.push(fighter);
    else ffas.push(fighter);
  }
  reds.forEach((fighter, index) => {
    fighter.x = (index - (reds.length - 1) * 0.5) * 1.35;
    fighter.z = 0.9;
    fighter.yaw = Math.PI;
  });
  blues.forEach((fighter, index) => {
    fighter.x = (index - (blues.length - 1) * 0.5) * 1.35;
    fighter.z = -0.9;
    fighter.yaw = 0;
  });
  ffas.forEach((fighter, index) => {
    const angle = (index / Math.max(1, ffas.length)) * Math.PI * 2;
    fighter.x = Math.sin(angle) * 2.05;
    fighter.z = Math.cos(angle) * 2.05;
    fighter.yaw = Math.atan2(-fighter.x, -fighter.z);
  });
}
/** Choose a team-side respawn with room around nearby living fighters. */
function teamRespawnPosition(room, fighter) {
  const z = fighter.team === "red" ? 2.5 : -2.5;
  const slots = [-2.1, -0.7, 0.7, 2.1];
  let offset = 0;
  for (const char of fighter.id) offset = (offset * 31 + char.charCodeAt(0)) % slots.length;
  let bestX = slots[offset], bestScore = -Infinity;
  for (let i = 0; i < slots.length; i++) {
    const x = slots[(offset + i) % slots.length];
    let enemyDistance = Infinity, allyDistance = Infinity;
    for (const other of room.fighters.values()) {
      if (other.id === fighter.id || other.ko) continue;
      const distance = Math.hypot(other.x - x, other.z - z);
      if (other.team === fighter.team) allyDistance = Math.min(allyDistance, distance);
      else enemyDistance = Math.min(enemyDistance, distance);
    }
    const score = Math.min(5, enemyDistance) + 0.65 * Math.min(3, allyDistance)
      - 4 * Math.max(0, 1.4 - allyDistance) - 6 * Math.max(0, 1.5 - enemyDistance);
    if (score > bestScore) { bestScore = score; bestX = x; }
  }
  return { x: bestX, z, yaw: fighter.team === "red" ? Math.PI : 0 };
}
function makeFighter(conn, team) {
  return {
    id: conn.id,
    playerId: conn.playerId,
    name: conn.name,
    styleId: conn.styleId,
    weaponId: "chevalier_sword",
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
    move: "none",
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
    inputExpiresAt: 0,
    vx: 0,
    vz: 0,
  };
}
function resetFighter(fighter) {
  fighter.hp = 100;
  fighter.maxHp = 100;
  fighter.chi = 30;
  fighter.guard = 0;
  fighter.stamina = 100;
  fighter.exhausted = false;
  fighter.move = "none";
  fighter.moveTimer = 0;
  fighter.moveDur = 0;
  fighter.hitDone = false;
  fighter.blocking = false;
  fighter.strongGuard = false;
  fighter.parryTimer = 0;
  fighter.dodgeTimer = 0;
  fighter.hitstunTimer = 0;
  fighter.respawnTimer = 0;
  fighter.ko = false;
  fighter.kills = 0;
  fighter.deaths = 0;
  fighter.inputX = 0;
  fighter.inputZ = 0;
  fighter.inputExpiresAt = 0;
  fighter.vx = 0;
  fighter.vz = 0;
  fighter.walkX = fighter.walkZ = 0;
  fighter.think = fighter.attackPause = 0;
}
function pushEvent(room, event) {
  room.events.push({ ...event, id: room.nextEventId++, ttl: 1.5 });
  if (room.events.length > 24) room.events.splice(0, room.events.length - 24);
}
function roomSummary(room) {
  let spectators = 0;
  for (const conn of room.clients.values()) if (conn.spectator) spectators++;
  return {
    code: room.code,
    mode: room.mode,
    gamePack: room.gamePack,
    players: room.fighters.size,
    anonymous: !!room.anonymous,
    maxPlayers: maxFighters(room.mode),
    spectators,
    phase: room.phase,
  };
}
function serializeRoom(room) {
  return {
    anonymous: !!room.anonymous,
    botAt: room.botAt,
    countdown: room.countdown || 0,
    code: room.code,
    mode: room.mode,
    gamePack: room.gamePack,
    phase: room.phase,
    hostId: room.hostId,
    roundTimer: room.roundTimer,
    roundNumber: room.roundNumber,
    roundTransitionTimer: room.roundTransitionTimer,
    roundDraw: room.roundDraw === true,
    redScore: room.redScore,
    blueScore: room.blueScore,
    winnerId: room.winnerId || "",
    winnerText: room.winnerText,
    rematchVotes: [...room.rematchVotes],
    nextEventId: room.nextEventId,
    matchId: room.matchId || "",
    matchStartedAt: room.matchStartedAt || 0,
    matchRecorded: room.matchRecorded === true,
    fighters: Array.from(room.fighters.values()),
    reservations: Array.from(room.reservations || [], ([id, entry]) => [id, {
      expiresAt: entry.expiresAt,
      conn: { id, playerId: entry.conn.playerId, name: entry.conn.name,
        styleId: entry.conn.styleId, spectator: false, resumeToken: entry.conn.resumeToken },
    }]),
    events: room.events,
  };
}
function restoreRoom(data) {
  return {
    ...data,
    rematchVotes: new Set(data.rematchVotes || []),
    roundNumber: Number.isInteger(data.roundNumber) ? data.roundNumber : 1,
    roundTransitionTimer: Number.isFinite(data.roundTransitionTimer) ? data.roundTransitionTimer : 0,
    roundDraw: data.roundDraw === true,
    matchId: data.matchId || "",
    matchStartedAt: data.matchStartedAt || 0,
    matchRecorded: data.matchRecorded === true,
    // Migrate rooms persisted before knockback velocity was introduced.
    fighters: new Map((data.fighters || []).map((fighter) => [fighter.id, {
      ...fighter,
      inputX: 0, inputZ: 0, blocking: false, strongGuard: false, inputExpiresAt: 0,
      stamina: Number.isFinite(fighter.stamina) ? Math.max(0, Math.min(100, fighter.stamina)) : 100,
      exhausted: fighter.exhausted === true,
      vx: Number.isFinite(fighter.vx) ? fighter.vx : 0,
      vz: Number.isFinite(fighter.vz) ? fighter.vz : 0,
    }])),
    clients: new Map(),
    reservations: new Map(data.reservations || []),
    events: Array.isArray(data.events) ? data.events : [],
  };
}
// Never serialize calls, consent or media. Bind grants to the original sockets.
function endVideo(room) {
  const call = room?.videoCall;
  if (!call) return;
  delete room.videoCall;
  for (const ws of call.sockets) {
    try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({type:"duel_video", op:"stop", id:call.id})); } catch {}
  }
}
function videoMessage(room, conn, msg) {
  const seats = [...room.clients.values()].filter(c => !c.spectator && room.fighters.has(c.id));
  const other = seats.find(c => c.id !== conn.id);
  if (room.mode !== "1v1" || room.phase !== "fighting" || seats.length !== 2 ||
      !seats.some(c => c.ws === conn.ws && c.id === conn.id) || !other) return;
  const now = Date.now();
  const call = room.videoCall;
  const send = (ws, fields) => ws.send(JSON.stringify({type:"duel_video", ...fields}));
  if (msg.op === "request" && !call) {
    if (now < (room.nextVideoInvite || 0)) return;
    room.nextVideoInvite = now + 15000;
    const id = crypto.randomUUID();
    room.videoCall = {id, sockets:[conn.ws,other.ws], expires:now+20000, last:new Map()};
    send(conn.ws,{op:"waiting",id});
    send(other.ws,{op:"invite",id});
    return;
  }
  if (!call || call.id !== msg.id || !call.sockets.includes(conn.ws)) return;
  if (msg.op === "stop" || call.expires < now || !call.sockets.includes(other.ws)) return endVideo(room);
  if (msg.op === "accept" && !call.live && conn.ws === call.sockets[1]) {
    call.live = true;
    call.expires = now + 180000;
    for (const ws of call.sockets) send(ws,{op:"live",id:call.id});
    return;
  }
  if (!call.live || typeof msg.data !== "string") return;
  const audio = msg.op === "audio";
  if (!audio && msg.op !== "frame") return;
  const key = conn.id + msg.op;
  if (now - (call.last.get(key) || 0) < (audio ? 50 : 110)) return;
  if (msg.data.length > (audio ? 4096 : 14000) || !/^[a-zA-Z0-9+/]+={0,2}$/.test(msg.data) ||
      (!audio && !msg.data.startsWith("/9j/"))) return;
  call.last.set(key,now);
  send(other.ws,{op:msg.op,id:call.id,data:msg.data});
}
function broadcastRoom(room) {
  if (room.videoCall && (room.phase !== "fighting" || room.videoCall.expires < Date.now() ||
      room.videoCall.sockets.some(ws => ws.readyState !== WebSocket.OPEN))) endVideo(room);
  let spectators = 0;
  for (const conn of room.clients.values()) if (conn.spectator) spectators++;
  const payload = JSON.stringify({
    type: "room_state",
    anonymous: !!room.anonymous,
    countdown: Math.ceil(room.countdown || 0),
    roomCode: room.code,
    mode: room.mode,
    gamePack: room.gamePack,
    phase: room.phase,
    hostId: room.hostId,
    roundTimer: Number(room.roundTimer.toFixed(1)),
    roundNumber: room.roundNumber,
    roundTransitionTimer: Number(room.roundTransitionTimer.toFixed(1)),
    redScore: room.redScore,
    blueScore: room.blueScore,
    winnerId: room.winnerId || "",
    winnerText: room.winnerText,
    rematchVotes: room.rematchVotes.size,
    rematchRequired: room.fighters.size,
    rematchVoterIds: [...room.rematchVotes],
    maxPlayers: maxFighters(room.mode),
    spectatorCount: spectators,
    fighters: Array.from(room.fighters.values()).map((fighter) => ({
      id: fighter.id,
      name: fighter.name,
      styleId: fighter.styleId,
      weaponId: fighter.weaponId || "chevalier_sword",
      ready: fighter.ready === true,
      team: fighter.team,
      x: Number(fighter.x.toFixed(3)),
      z: Number(fighter.z.toFixed(3)),
      yaw: Number(fighter.yaw.toFixed(3)),
      hp: Math.round(fighter.hp),
      maxHp: fighter.maxHp,
      chi: Math.round(fighter.chi),
      guard: Math.round(fighter.guard),
      stamina: Math.round(fighter.stamina),
      exhausted: fighter.exhausted,
      move: fighter.move,
      moveProgress: fighter.moveDur > 0 ? Number(Math.min(1, fighter.moveTimer / fighter.moveDur).toFixed(2)) : 0,
      blocking: fighter.blocking,
      strongGuard: fighter.strongGuard,
      dodging: fighter.dodgeTimer > 0,
      hitstun: fighter.hitstunTimer > 0,
      ko: fighter.ko,
      kills: fighter.kills,
      deaths: fighter.deaths,
    })),
    events: room.events.map(({ ttl: _ttl, ...event }) => event),
  });
  for (const conn of room.clients.values()) {
    if (conn.ws.readyState === WebSocket.OPEN) {
      try { conn.ws.send(payload); } catch { /* The close handler removes dead sockets. */ }
    }
  }
}
// Relative to the Chevalier baseline in src/platform/weaponRegistry.ts.
function usesSoulsucker(room, fighter) {
  return room.gamePack === "sword_duel" && fighter.weaponId === "soulsucker_sword";
}
function resolveHit(room, attacker, pack) {
  const spec = MOVE_SPECS[attacker.move];
  if (!spec || spec.dmg <= 0) return;
  const upgraded = usesSoulsucker(room, attacker);
  const damageScale = upgraded ? 1.2 / 1.12 : 1;
  const maxRange = spec.range * pack.range * (upgraded ? 1.35 / 1.28 : 1);
  for (const target of room.fighters.values()) {
    if (target.id === attacker.id || target.ko) continue;
    if (room.mode !== "royale" && target.team === attacker.team) continue;
    const dx = target.x - attacker.x;
    const dz = target.z - attacker.z;
    const distance = Math.hypot(dx, dz);
    if (distance > maxRange + 0.46) continue;
    if (distance > 0.2) {
      const dot = (dx / distance) * Math.sin(attacker.yaw) + (dz / distance) * Math.cos(attacker.yaw);
      if (dot < 0.25 && attacker.move !== "special") continue;
    }
    const fx = Math.sin(attacker.yaw), fz = Math.cos(attacker.yaw);
    const rx = -fz, rz = fx;
    const side = attacker.move === "left_punch" ? -0.22 : attacker.move === "right_punch" ? 0.22 : 0;
    const sx = attacker.x + rx * side, sz = attacker.z + rz * side;
    const vx = fx * maxRange, vz = fz * maxRange;
    const t = Math.max(0, Math.min(1, ((target.x - sx) * vx + (target.z - sz) * vz) / Math.max(1e-8, vx * vx + vz * vz)));
    if ((target.x - sx - vx * t) ** 2 + (target.z - sz - vz * t) ** 2 > 0.46 ** 2) continue;
    if (target.dodgeTimer > 0) {
      target.chi = Math.min(100, target.chi + 14);
      pushEvent(room, { kind: "slip", x: target.x, z: target.z, text: "SLIP!", targetId: target.id, attackerId: attacker.id });
      continue;
    }
    const blocking = target.blocking || target.strongGuard;
    if (blocking && target.parryTimer > 0 && attacker.move !== "special") {
      target.parryTimer = 0;
      target.chi = Math.min(100, target.chi + 22);
      attacker.hitstunTimer = 0.5;
      attacker.move = "none";
      pushEvent(room, { kind: "parry", x: target.x, z: target.z, text: "PARRY!", targetId: target.id, attackerId: attacker.id });
      continue;
    }
    const guardBroken = blocking && !!spec.guardBreak && !target.strongGuard;
    if (blocking && !guardBroken) {
      const chip = Math.max(1, Math.round(spec.dmg * pack.dmg * damageScale * (target.strongGuard ? 0.14 : 0.28)));
      target.guard = Math.min(100, target.guard + (attacker.move === "heavy_strike" ? 35 : 18));
      if (target.guard >= 100) {
        target.guard = 0;
        target.hitstunTimer = 0.72;
        target.blocking = false;
        target.strongGuard = false;
        pushEvent(room, { kind: "break", x: target.x, z: target.z, text: "CRUSH!", targetId: target.id, attackerId: attacker.id });
      } else {
        target.hp = Math.max(1, target.hp - chip);
        attacker.chi = Math.min(100, attacker.chi + 5 * pack.chi);
        pushEvent(room, { kind: "block", x: target.x, z: target.z, text: "-" + chip, targetId: target.id, attackerId: attacker.id });
      }
      continue;
    }
    const damage = Math.round(spec.dmg * pack.dmg * damageScale * (guardBroken ? 1.18 : 1));
    target.hp = Math.max(0, target.hp - damage);
    target.hitstunTimer = guardBroken ? 0.52 : 0.24;
    target.move = "none";
    attacker.chi = Math.min(100, attacker.chi + spec.chi * pack.chi);
    if (distance > 0.05) {
      const push = attacker.move === "special" ? 0.65 : 0.28;
      target.vx += (dx / distance) * push * KNOCKBACK_DECAY;
      target.vz += (dz / distance) * push * KNOCKBACK_DECAY;
    }
    pushEvent(room, { kind: guardBroken ? "break" : "hit", x: target.x, z: target.z, text: "-" + damage, targetId: target.id, attackerId: attacker.id });
    if (target.hp <= 0) {
      target.ko = true;
      target.vx = 0;
      target.vz = 0;
      target.deaths += 1;
      target.respawnTimer = room.mode === "1v1" ? 0 : 2.6;
      attacker.kills += 1;
      if (attacker.team === "red") room.redScore += 1;
      else if (attacker.team === "blue") room.blueScore += 1;
      pushEvent(room, { kind: "ko", x: target.x, z: target.z, text: "K.O.!", targetId: target.id, attackerId: attacker.id });
      if (room.mode === "1v1") room.roundTransitionTimer = 2.4;
    }
  }
}
function applyFighterInput(room, fighter, msg) {
      const moveX = typeof msg.moveX === "number" && Number.isFinite(msg.moveX) ? msg.moveX : 0;
      const moveZ = typeof msg.moveZ === "number" && Number.isFinite(msg.moveZ) ? msg.moveZ : 0;
      fighter.inputX = Math.max(-1, Math.min(1, moveX));
      fighter.inputZ = Math.max(-1, Math.min(1, moveZ));
      const nextBlock = msg.blocking === true;
      const nextGuard = msg.strongGuard === true;
      if ((nextBlock || nextGuard) && (fighter.stamina <= 0 || fighter.exhausted)) { fighter.blocking = false; fighter.strongGuard = false; }
      else {
        if ((nextBlock && !fighter.blocking) || (nextGuard && !fighter.strongGuard)) fighter.parryTimer = 0.24;
        fighter.blocking = nextBlock;
        fighter.strongGuard = nextGuard;
      }
      const action = typeof msg.action === "string" ? msg.action : "none";
      if (msg.pressed === true && action !== "none" && action !== "block" &&
        action !== "strong_guard" && fighter.move === "none" && fighter.hitstunTimer <= 0) {
        const spec = Object.hasOwn(MOVE_SPECS, action) ? MOVE_SPECS[action] : undefined;
        if (!spec) return;
        if (action === "special" && fighter.chi < 100) return;
        const staminaCost = { left_punch: 8, right_punch: 9, heavy_strike: 20, kick: 16, special: 24, dodge_left: 10, dodge_right: 10 }[action] || 0;
        if (fighter.exhausted || fighter.stamina < staminaCost) return;
        fighter.stamina = Math.max(0, fighter.stamina - staminaCost);
        if (fighter.stamina <= 0) fighter.exhausted = true;
        if (action === "special") fighter.chi = 0;
        const pack = PACK_TUNING[room.gamePack] || PACK_TUNING.hand_combat;
        fighter.move = action;
        fighter.moveTimer = 0;
        fighter.moveDur = spec.dur / (pack.speed * (usesSoulsucker(room, fighter) ? 0.9 / 0.96 : 1));
        fighter.hitDone = false;
        if (action === "dodge_left" || action === "dodge_right") fighter.dodgeTimer = 0.34;
      }
}

// The bot sees current actions and distance, and obeys the same recovery and stamina rules.
function driveBot(room, dt) {
  const bot = room.fighters.get("bot-hard");
  const human = room.fighters.get(room.hostId);
  if (!bot || !human || bot.ko || human.ko || !room.clients.has(human.id)) return;
  bot.attackPause = Math.max(0, (bot.attackPause || 0) - dt);
  bot.think = (bot.think || 0) - dt;
  if (bot.think > 0) return;
  bot.think = 0.21 + Math.random() * 0.09;
  const gap = Math.hypot(bot.x-human.x, bot.z-human.z);
  const threat = human.move !== "none" && !human.hitDone && gap < 1.95;
  const tired = bot.exhausted || bot.stamina < 14;
  const guard = !tired && threat && bot.move === "none" && Math.random() < 0.57;
  const punish = human.hitstunTimer > 0 || human.exhausted || human.hitDone && human.move !== "none";
  let action = "none";
  if (!guard && !tired && gap < 1.72 && bot.move === "none" && bot.attackPause <= 0) {
    if (bot.chi >= 100 && gap < 1.5) action = "special";
    else if (gap > 1.44) action = "kick";
    else if ((human.blocking || punish) && bot.stamina >= 26) action = "heavy_strike";
    else action = Math.random() < 0.5 ? "left_punch" : "right_punch";
  }
  if (action !== "none") bot.attackPause = 0.72 + Math.random() * 0.24;
  applyFighterInput(room,bot,{action,pressed:true,blocking:guard,
    moveZ:tired ? (gap < 2.35 ? -0.85 : 0) : gap > 1.34 ? 1 : 0,
    moveX:gap > 1.9 ? Math.sin(room.roundTimer*3)*0.32 : 0});
}
function stepRoom(room, dt, now = Date.now()) {
  for (let index = room.events.length - 1; index >= 0; index--) {
    room.events[index].ttl -= dt;
    if (room.events[index].ttl <= 0) room.events.splice(index, 1);
  }
  if (room.phase !== "fighting") return;
  if (room.countdown > 0) {
    room.countdown = Math.max(0, Math.round((room.countdown - dt) * 1000) / 1000);
    return;
  }
  if (room.mode === "1v1" && room.roundTransitionTimer > 0) {
    room.roundTransitionTimer = Math.max(0, room.roundTransitionTimer - dt);
    if (room.roundTransitionTimer > 0) return;
    if (room.redScore >= 2 || room.blueScore >= 2) {
      room.phase = "ended";
      room.winnerId = [...room.fighters.values()].find(f => f.team === (room.redScore > room.blueScore ? "red" : "blue"))?.id ?? "";
      room.winnerText = room.redScore > room.blueScore ? "PLAYER RED WINS THE DUEL!" : "PLAYER BLUE WINS THE DUEL!";
      return;
    }
    if (!room.roundDraw) room.roundNumber += 1;
    room.roundDraw = false;
    room.roundTimer = 99;
    room.events = [];
    for (const fighter of room.fighters.values()) {
      const kills = fighter.kills;
      const deaths = fighter.deaths;
      resetFighter(fighter);
      fighter.kills = kills;
      fighter.deaths = deaths;
    }
    assignSpawns(room);
    return;
  }
  room.roundTimer = Math.max(0, room.roundTimer - dt);
  driveBot(room, dt);
  const pack = PACK_TUNING[room.gamePack] || PACK_TUNING.hand_combat;
  const fighters = Array.from(room.fighters.values());
  for (const fighter of fighters) {
    // Human input is a renewable lease, not persistent intent.
    if (fighter.inputExpiresAt > 0 && now >= fighter.inputExpiresAt) {
      fighter.inputX = fighter.inputZ = 0;
      fighter.blocking = fighter.strongGuard = false;
      fighter.inputExpiresAt = 0;
    }
    fighter.parryTimer = Math.max(0, fighter.parryTimer - dt);
    fighter.dodgeTimer = Math.max(0, fighter.dodgeTimer - dt);
    fighter.hitstunTimer = Math.max(0, fighter.hitstunTimer - dt);
    if (fighter.blocking || fighter.strongGuard) {
      fighter.stamina = Math.max(0, fighter.stamina - dt * (fighter.strongGuard ? 30 : 18));
      if (fighter.stamina <= 0) { fighter.blocking = false; fighter.strongGuard = false; fighter.exhausted = true; }
    } else if (fighter.move === "none") {
      fighter.stamina = Math.min(100, fighter.stamina + dt * 22);
      if (fighter.exhausted && fighter.stamina >= 20) fighter.exhausted = false;
    }
    if (!fighter.blocking && !fighter.strongGuard && fighter.guard > 0) fighter.guard = Math.max(0, fighter.guard - dt * 15);
    if (fighter.ko) {
      if (room.mode !== "royale" && fighter.respawnTimer > 0) {
        fighter.respawnTimer -= dt;
        if (fighter.respawnTimer <= 0) {
          fighter.respawnTimer = 0;
          fighter.ko = false;
          fighter.hp = fighter.maxHp;
          fighter.guard = 0;
          fighter.stamina = 100;
          fighter.exhausted = false;
          fighter.chi = Math.min(100, fighter.chi + 20);
          const spawn = teamRespawnPosition(room, fighter);
          fighter.x = spawn.x;
          fighter.z = spawn.z;
          fighter.yaw = spawn.yaw;
          fighter.move = "none";
          fighter.moveTimer = 0;
          fighter.moveDur = 0;
          fighter.hitDone = false;
          fighter.blocking = false;
          fighter.strongGuard = false;
          fighter.parryTimer = 0;
          fighter.dodgeTimer = 0;
          fighter.hitstunTimer = 0;
          fighter.inputX = 0;
          fighter.inputZ = 0;
          fighter.walkX = fighter.walkZ = 0;
          fighter.vx = 0;
          fighter.vz = 0;
        }
      }
      continue;
    }
    let nearest = null;
    let bestDistance = Infinity;
    for (const other of fighters) {
      if (other.id === fighter.id || other.ko) continue;
      if (room.mode !== "royale" && other.team === fighter.team) continue;
      const dx = other.x - fighter.x;
      const dz = other.z - fighter.z;
      const distanceSquared = dx * dx + dz * dz;
      if (distanceSquared < bestDistance) {
        bestDistance = distanceSquared;
        nearest = other;
      }
    }
    if (nearest) {
      const aim = Math.atan2(nearest.x - fighter.x, nearest.z - fighter.z);
      const delta = Math.atan2(Math.sin(aim - fighter.yaw), Math.cos(aim - fighter.yaw));
      fighter.yaw += delta * -Math.expm1(-24 * dt);
    }
    const speed = fighter.hitstunTimer > 0 ? 0 :
      fighter.move !== "none" || fighter.blocking || fighter.strongGuard ? 0.9 : 3.1 * pack.speed;
    const mag = Math.max(1, Math.hypot(fighter.inputX, fighter.inputZ));
    const ix = fighter.inputX / mag, iz = fighter.inputZ / mag;
    const fx = Math.sin(fighter.yaw), fz = Math.cos(fighter.yaw);
    const tx = (fx * iz - fz * ix) * speed, tz = (fz * iz + fx * ix) * speed;
    if (fighter.hitstunTimer > 0) {
      fighter.walkX = fighter.walkZ = 0;
    } else {
      const vx = fighter.walkX || 0, vz = fighter.walkZ || 0;
      const blend = -Math.expm1(-18 * dt), travel = blend / 18;
      fighter.x += tx * dt + (vx - tx) * travel;
      fighter.z += tz * dt + (vz - tz) * travel;
      fighter.walkX = vx + (tx - vx) * blend;
      fighter.walkZ = vz + (tz - vz) * blend;
    }
    clampToRing(fighter);
    if (fighter.move !== "none") {
      fighter.moveTimer += dt;
      const progress = fighter.moveDur > 0 ? fighter.moveTimer / fighter.moveDur : 1;
      if (!fighter.hitDone && progress >= 0.36) {
        fighter.hitDone = true;
        resolveHit(room, fighter, pack);
      }
      if (fighter.moveTimer >= fighter.moveDur) {
        fighter.move = "none";
        fighter.moveTimer = 0;
        fighter.moveDur = 0;
      }
    }
  }
  // Integrate knockback once all attacks for this tick have resolved.
  // Analytic integration preserves the intended slide distance at different tick rates.
  for (const fighter of fighters) {
    if (fighter.ko || (fighter.vx === 0 && fighter.vz === 0)) continue;
    const decay = Math.exp(-KNOCKBACK_DECAY * dt);
    const travel = (1 - decay) / KNOCKBACK_DECAY;
    fighter.x += fighter.vx * travel;
    fighter.z += fighter.vz * travel;
    fighter.vx *= decay;
    fighter.vz *= decay;
    if (Math.abs(fighter.vx) < 0.02) fighter.vx = 0;
    if (Math.abs(fighter.vz) < 0.02) fighter.vz = 0;
    clampToRing(fighter);
  }

  for (let i = 0; i < fighters.length; i++) {
    const a = fighters[i];
    if (a.ko) continue;
    for (let j = i + 1; j < fighters.length; j++) {
      const b = fighters[j];
      if (b.ko) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 0.001 && distance < 0.95) {
        const push = (0.95 - distance) * 0.5;
        const nx = dx / distance;
        const nz = dz / distance;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
      } else if (distance <= 0.001) {
        a.x -= 0.475;
        b.x += 0.475;
      }
    }
  }
  for (const fighter of fighters) {
    if (!fighter.ko) clampToRing(fighter);
  }
  if (room.mode === "1v1" && room.roundTransitionTimer > 0) return;
  const targetScore = room.mode === "1v1" ? 2 : 8;
  if (room.mode === "royale") {
    const alive = fighters.filter((fighter) => !fighter.ko);
    if (fighters.length >= 2 && alive.length <= 1) {
      room.phase = "ended";
      room.winnerId = alive[0]?.id ?? "";
      room.winnerText = alive[0] ? alive[0].name.toUpperCase() + " WINS ROYALE!" : "DRAW MATCH!";
    } else if (room.roundTimer <= 0) {
      const sorted = alive.sort((a, b) => b.kills - a.kills || b.hp - a.hp);
      room.phase = "ended";
      room.winnerId = sorted[0]?.id ?? "";
      room.winnerText = sorted[0] ? sorted[0].name.toUpperCase() + " TOPS ROYALE!" : "TIME UP!";
    }
  } else if (room.mode === "1v1") {
    if (room.roundTimer <= 0) {
      const red = fighters.find((fighter) => fighter.team === "red");
      const blue = fighters.find((fighter) => fighter.team === "blue");
      room.roundDraw = !!red && !!blue && red.hp === blue.hp;
      if (red && blue && red.hp !== blue.hp) {
        if (red.hp > blue.hp) room.redScore += 1;
        else room.blueScore += 1;
      }
      room.roundTransitionTimer = 2.4;
    }
  } else if (room.redScore >= targetScore) {
    room.phase = "ended";
    room.winnerText = room.mode === "1v1" ? "TEAM RED WINS!" : "TEAM RED VICTORY!";
  } else if (room.blueScore >= targetScore) {
    room.phase = "ended";
    room.winnerText = room.mode === "1v1" ? "TEAM BLUE WINS!" : "TEAM BLUE VICTORY!";
  } else if (room.roundTimer <= 0) {
    room.phase = "ended";
    room.winnerText = room.redScore > room.blueScore ? "TEAM RED VICTORY!" :
      room.blueScore > room.redScore ? "TEAM BLUE VICTORY!" : "DRAW MATCH!";
  }
}

export class RoomHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.room = null;
    this.tickTimer = null;
    this.voiceJoinPromises = new Map();
    this.lastTickAt = 0;
    this.lastPersistAt = 0;
    this.ready = ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS room_state (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS duel_queue (slot INTEGER PRIMARY KEY, code TEXT, expires INTEGER)");
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS room_directory (code TEXT PRIMARY KEY, mode TEXT NOT NULL, game_pack TEXT NOT NULL, players INTEGER NOT NULL, max_players INTEGER NOT NULL, spectators INTEGER NOT NULL, phase TEXT NOT NULL, updated_at INTEGER NOT NULL)");
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ps_match_history (match_id TEXT PRIMARY KEY, room_code TEXT NOT NULL, mode TEXT NOT NULL, game_pack TEXT NOT NULL, winner_team TEXT NOT NULL, duration_seconds INTEGER NOT NULL, ended_at INTEGER NOT NULL)");
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ps_player_stats (player_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0, matches INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0, deaths INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)");
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ps_match_players (match_id TEXT NOT NULL, player_id TEXT NOT NULL, display_name TEXT NOT NULL, team TEXT NOT NULL, outcome TEXT NOT NULL, kills INTEGER NOT NULL, deaths INTEGER NOT NULL, PRIMARY KEY (match_id, player_id))");
      const row = ctx.storage.sql.exec("SELECT data FROM room_state WHERE id = ?", "room").toArray()[0];
      if (row && typeof row.data === "string") {
        try {
          this.room = restoreRoom(JSON.parse(row.data));
          // Hibernatable WebSockets are reattached from their serialized connection
          // metadata after the object wakes; restoreLiveConnections rebuilds the Map.
        } catch {
          this.room = null;
        }
      }
    });
  }

  async restoreLiveConnections(preserved = null) {
    if (!this.room) return;
    const live = new Map();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        if (ws.readyState !== WebSocket.OPEN) continue;
        const attachment = ws.deserializeAttachment();
        if (!attachment || typeof attachment.id !== "string") continue;
        live.set(attachment.id, {
          ...attachment,
          ws,
          spectator: attachment.spectator === true,
          messageWindowStartedAt: Number(attachment.messageWindowStartedAt) || Date.now(),
          messageCount: Number(attachment.messageCount) || 0,
        });
      } catch {
        // Ignore sockets without a valid PalmStrike attachment.
      }
    }
    if (preserved && typeof preserved.id === "string" && !live.has(preserved.id)) {
      live.set(preserved.id, { ...preserved });
    }

    for (const id of this.room.fighters.keys()) {
      if (id !== "bot-hard" && !live.has(id) && !this.room.reservations.has(id)) {
        this.room.fighters.delete(id);
        this.room.rematchVotes.delete(id);
      }
    }
    this.room.clients = live;
    if (live.size) this.resolveDepartures(this.room);

    if (live.size === 0 && this.room.reservations.size === 0) {
      const code = this.room.code;
      this.room = null;
      await this.persistRoom();
      await this.removeFromDirectory(code);
      return;
    }

    if (!this.room.clients.has(this.room.hostId) && !this.room.reservations.has(this.room.hostId)) {
      const nextPlayer = Array.from(live.values()).find((client) => !client.spectator);
      this.room.hostId = nextPlayer?.id || Array.from(live.keys())[0] || "";
    }
    if (this.room.phase === "fighting" && this.tickTimer === null) {
      this.startSimulation();
    }
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname.startsWith("/_directory/")) return this.directoryFetch(request, url);
    if (url.pathname.startsWith("/_voice/")) {
      await this.restoreLiveConnections();
      return this.voiceFetch(request, url);
    }
    if (url.pathname !== "/ws/arena" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "Not found" }, 404);
    }
    await this.restoreLiveConnections();

    const intent = url.searchParams.get("action");
    // Either socket can arrive first, even when the directory assigned them in order.
    const action = intent === "pair" ? (this.room?.clients.size ? "join" : "create") : intent;
    if (intent === "pair" && this.room?.clients.size && !this.room.anonymous)
      return json({ error: "Room unavailable" }, 409);
    const requestedCode = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    const mode = validMode(url.searchParams.get("mode")) ? url.searchParams.get("mode") : "4v4";
    const gamePack = validPack(url.searchParams.get("gamePack")) ? url.searchParams.get("gamePack") : "hand_combat";
    const name = safeName(url.searchParams.get("name"));
    const styleId = safeStyle(url.searchParams.get("styleId"));
    const playerId = safePlayerId(url.searchParams.get("playerId"));
    const spectate = url.searchParams.get("spectate") === "1";
    const protocol = request.headers.get("Sec-WebSocket-Protocol") || "";
    const resume = protocol.startsWith("ps-resume.");
    if (resume && (action !== "join" || !/^ps-resume\.[0-9a-f]{64}$/.test(protocol))) {
      return json({ error: "Invalid reconnect credential." }, 403);
    }

    if (action !== "create" && action !== "join") {
      return json({ error: "Invalid room action." }, 400);
    }
    if (!/^[A-Z0-9]{6}$/.test(requestedCode)) {
      return json({ error: "Enter a valid six-character room code." }, 400);
    }

    const code = requestedCode;
    if (action === "create") {
      if (this.room && this.room.clients.size > 0) {
        return json({ error: "Room code collision. Please create the room again." }, 409);
      }
      this.room = makeRoom(code, mode, gamePack, "");
      this.room.anonymous = mode === "1v1" && url.searchParams.get("anonymous") === "1";
    } else if (!this.room || this.room.code !== code) {
      return json({ error: "Room " + (code || "?") + " not found." }, 404);
    }

    const reservation = resume && action === "join" && this.room.phase !== "lobby"
      ? Array.from(this.room.reservations.values()).find(entry =>
        entry.expiresAt > Date.now() && entry.conn.resumeToken === protocol.slice("ps-resume.".length))
      : null;
    const active = resume && this.room.phase === "fighting"
      ? Array.from(this.room.clients.values()).find(member =>
        !member.spectator && member.resumeToken === protocol.slice("ps-resume.".length))
      : null;
    const previous = reservation?.conn || active;
    if (resume && !previous) return json({ error: "Reconnect window expired." }, 403);

    if (this.room.anonymous && !previous && (spectate || this.room.phase !== "lobby" || this.room.fighters.size >= 2))
      return json({ error: "Duel unavailable. Search again." }, 409);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const conn = {
      id: previous ? previous.id : "p_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12),
      ws: server,
      spectator: false,
      playerId: previous ? previous.playerId : this.room.anonymous ? crypto.randomUUID() : playerId,
      name: previous ? previous.name : this.room.anonymous ? "Guest " + crypto.randomUUID().slice(0, 6) : name,
      styleId: previous ? previous.styleId : styleId,
      messageWindowStartedAt: Date.now(),
      messageCount: 0,
      voiceToken: crypto.randomUUID() + crypto.randomUUID(),
      resumeToken: (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, ""),
      voice: null,
    };
    const room = this.room;
    const full = room.fighters.size >= maxFighters(room.mode);
    conn.spectator = !previous && (spectate || full || room.phase === "fighting");
    if (previous) {
      endVideo(room);
      room.reservations.delete(conn.id);
      room.clients.delete(conn.id);
      if (active) {
        this.ctx.waitUntil(this.discardVoiceSessions(active));
        try { active.ws.close(4001, "Session resumed elsewhere"); } catch { /* already closed */ }
      }
      const fighter = room.fighters.get(conn.id);
      fighter.inputX = 0;
      fighter.inputZ = 0;
      fighter.walkX = fighter.walkZ = 0;
      fighter.blocking = false;
      fighter.strongGuard = false;
      fighter.hitDone = true;
    }
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(serializeRoomClient(conn));
    room.clients.set(conn.id, conn);

    let team = "spectator";
    if (previous) {
      team = room.fighters.get(conn.id).team;
    } else if (!conn.spectator) {
      if (!room.fighters.has(room.hostId)) room.hostId = conn.id;
      team = pickTeam(room);
      room.fighters.set(conn.id, makeFighter(conn, team));
      if (room.phase !== "fighting") assignSpawns(room);
    }
    if (!room.hostId) room.hostId = conn.id;

    if (room.anonymous && action === "create") {
      room.botAt = Date.now() + 15000;
    }
    server.send(JSON.stringify({
      type: "joined",
      selfId: conn.id,
      roomCode: room.code,
      team,
      voiceToken: conn.voiceToken,
      resumeToken: conn.spectator ? "" : conn.resumeToken,
    }));
    if (room.anonymous && room.phase === "lobby" && room.fighters.size === 2)
      this.startRoomMatch(room);
    broadcastRoom(room);
    await this.persistRoom();
    await this.updateDirectory();
    return new Response(null, { status: 101, webSocket: client,
      headers: resume ? { "Sec-WebSocket-Protocol": protocol } : undefined });
  }

  async webSocketMessage(ws, message) {
    await this.ready;
    await this.restoreLiveConnections();
    let attachment = null;
    try {
      attachment = ws.deserializeAttachment();
    } catch {
      return;
    }
    const conn = attachment && this.room?.clients.get(attachment.id);
    if (!conn || conn.ws !== ws) return;
    const raw = typeof message === "string"
      ? message
      : message instanceof ArrayBuffer
        ? new TextDecoder().decode(message)
        : "";
    await this.handleMessage(conn, raw);
    try {
      ws.serializeAttachment(serializeRoomClient(conn));
    } catch {
      // A closing socket no longer needs its attachment refreshed.
    }
  }

  async webSocketClose(ws, code, reason, wasClean) {
    await this.ready;
    let attachment = null;
    try {
      attachment = ws.deserializeAttachment();
    } catch {
      return;
    }
    if (attachment && this.room?.reservations.has(attachment.id)) return;
    const current = attachment && this.room?.clients.get(attachment.id);
    if (current?.ws && current.ws !== ws) return;
    await this.restoreLiveConnections(attachment ? { ...attachment, ws } : null);
    const conn = attachment && this.room?.clients.get(attachment.id);
    if (conn && (!conn.ws || conn.ws === ws)) {
      if (!wasClean && (code === 1006 || code === 1011)) await this.reserveClient(conn);
      else await this.detachClient(conn);
    }
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
        ws.close(code, reason);
      } else {
        ws.close();
      }
    } catch {
      // The peer may already have closed the connection.
    }
  }

  async webSocketError(ws, error) {
    console.error("PalmStrike room socket error", error);
    try { ws.close(1011, "WebSocket error"); } catch { /* ignored */ }
    await this.webSocketClose(ws, 1011, "WebSocket error", false);
  }

  async voiceFetch(request, url) {
    if (request.method !== "POST") return json({ error: "Voice operations require POST." }, 405);
    if (!this.room || this.room.phase === "ended") return json({ error: "This room is no longer active." }, 409);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid voice request." }, 400); }
    const playerId = typeof body.playerId === "string" ? body.playerId : "";
    const token = typeof body.voiceToken === "string" ? body.voiceToken : "";
    const conn = this.room.clients.get(playerId);
    if (!conn || !conn.voiceToken || token !== conn.voiceToken) {
      return json({ error: "Voice access is not authorized for this room member." }, 403);
    }
    if (conn.spectator) return json({ error: "Spectators cannot publish room voice." }, 403);
    const action = url.pathname.slice("/_voice/".length);

    try {
      if (action === "join") {
        let pending = this.voiceJoinPromises.get(conn.id);
        if (!conn.voice && !pending) {
          pending = (async () => {
            const publisherSessionId = await createRealtimeSession(this.env);
            let subscriberSessionId = "";
            try {
              subscriberSessionId = await createRealtimeSession(this.env);
            } catch (error) {
              try { await discardRealtimeSession(this.env, publisherSessionId); } catch { /* best effort */ }
              throw error;
            }
            conn.voice = {
              publisherSessionId,
              subscriberSessionId,
              published: false,
              subscriptions: [],
            };
            try { conn.ws.serializeAttachment(serializeRoomClient(conn)); } catch { /* disconnected */ }
            return conn.voice;
          })();
          this.voiceJoinPromises.set(conn.id, pending);
        }
        if (pending) {
          try { await pending; } finally { this.voiceJoinPromises.delete(conn.id); }
        }
        if (!conn.voice) return json({ error: "Could not create voice sessions." }, 503);
        return json({
          ok: true,
          publisherSessionId: conn.voice.publisherSessionId,
          subscriberSessionId: conn.voice.subscriberSessionId,
        });
      }

      if (!conn.voice) return json({ error: "Join room voice before using this operation." }, 409);

      if (action === "ice-servers") {
        return json(await getRealtimeIceServers(this.env));
      }

      if (action === "publish") {
        if (conn.voice.published) return json({ error: "Your microphone is already published." }, 409);
        const mid = typeof body.mid === "string" ? body.mid : "";
        const description = body.sessionDescription;
        if (!mid || !description || description.type !== "offer" || typeof description.sdp !== "string" || !description.sdp) {
          return json({ error: "A valid microphone offer and media-section ID are required." }, 400);
        }
        const result = await callRealtimeSfu(
          this.env,
          "/sessions/" + encodeURIComponent(conn.voice.publisherSessionId) + "/tracks/new",
          "POST",
          {
            sessionDescription: description,
            tracks: [{ location: "local", mid, trackName: "mic" }],
          },
        );
        const track = Array.isArray(result.tracks) ? result.tracks[0] : null;
        if (!result.sessionDescription || result.sessionDescription.type !== "answer" ||
          typeof result.sessionDescription.sdp !== "string" || !track ||
          track.errorCode || track.errorDescription) {
          throw new Error("Voice service could not publish your microphone.");
        }
        conn.voice.published = true;
        try { conn.ws.serializeAttachment(serializeRoomClient(conn)); } catch { /* disconnected */ }
        return json({ sessionDescription: result.sessionDescription, tracks: result.tracks });
      }

      if (action === "participants") {
        const participants = Array.from(this.room.clients.values())
          .filter((member) => member.id !== conn.id && !member.spectator && member.voice?.published === true)
          .map((member) => ({
            playerId: member.id,
            name: member.name,
            publisherSessionId: member.voice.publisherSessionId,
          }));
        return json({ participants });
      }

      if (action === "subscribe") {
        const requested = Array.isArray(body.publishers) ? body.publishers.slice(0, 7) : [];
        const available = Array.from(this.room.clients.values())
          .filter((member) => member.id !== conn.id && !member.spectator && member.voice?.published === true);
        const selected = requested.flatMap((item) => {
          if (!item || typeof item.playerId !== "string" || typeof item.publisherSessionId !== "string") return [];
          const match = available.find((member) =>
            member.id === item.playerId && member.voice.publisherSessionId === item.publisherSessionId
          );
          return match ? [{ playerId: match.id, name: match.name, publisherSessionId: match.voice.publisherSessionId }] : [];
        });
        if (selected.length === 0) {
          return json({ tracks: [], requiresImmediateRenegotiation: false });
        }
        const result = await callRealtimeSfu(
          this.env,
          "/sessions/" + encodeURIComponent(conn.voice.subscriberSessionId) + "/tracks/new",
          "POST",
          {
            tracks: selected.map((member) => ({
              location: "remote",
              sessionId: member.publisherSessionId,
              trackName: "mic",
            })),
          },
        );
        if (!Array.isArray(result.tracks) || result.tracks.length !== selected.length) {
          throw new Error("Voice service returned an incomplete room subscription.");
        }
        const tracks = result.tracks.map((track, index) => {
          if (track.errorCode || track.errorDescription || typeof track.mid !== "string") {
            throw new Error("Voice service could not subscribe to a room microphone.");
          }
          return {
            mid: track.mid,
            sessionId: typeof track.sessionId === "string" ? track.sessionId : selected[index].publisherSessionId,
            playerId: selected[index].playerId,
            name: selected[index].name,
          };
        });
        conn.voice.subscriptions = Array.from(new Map([
          ...(conn.voice.subscriptions || []).map((track) => [track.playerId, track]),
          ...tracks.map((track) => [track.playerId, track]),
        ]).values());
        try { conn.ws.serializeAttachment(serializeRoomClient(conn)); } catch { /* disconnected */ }
        return json({
          tracks,
          requiresImmediateRenegotiation: result.requiresImmediateRenegotiation === true,
          sessionDescription: result.sessionDescription || null,
        });
      }

      if (action === "unsubscribe") {
        const publisherIds = new Set(
          Array.isArray(body.publisherIds)
            ? body.publisherIds.filter((value) => typeof value === "string").slice(0, 8)
            : [],
        );
        const removing = (conn.voice.subscriptions || []).filter((track) =>
          publisherIds.has(track.playerId)
        );
        if (removing.length > 0) {
          const result = await callRealtimeSfu(
            this.env,
            "/sessions/" + encodeURIComponent(conn.voice.subscriberSessionId) + "/tracks/close",
            "PUT",
            {
              force: true,
              tracks: removing.map((track) => ({ mid: track.mid })),
            },
          );
          if (Array.isArray(result.tracks) && result.tracks.some((track) =>
            track && (track.errorCode || track.errorDescription) &&
            track.errorCode !== "close_track_error"
          )) {
            throw new Error("Voice service could not close a departed participant's audio.");
          }
          conn.voice.subscriptions = (conn.voice.subscriptions || []).filter((track) =>
            !publisherIds.has(track.playerId)
          );
          try { conn.ws.serializeAttachment(serializeRoomClient(conn)); } catch { /* disconnected */ }
        }
        return json({ ok: true, removed: removing.length });
      }

      if (action === "renegotiate") {
        const description = body.sessionDescription;
        if (!description || description.type !== "answer" || typeof description.sdp !== "string" || !description.sdp) {
          return json({ error: "A valid voice answer is required." }, 400);
        }
        await callRealtimeSfu(
          this.env,
          "/sessions/" + encodeURIComponent(conn.voice.subscriberSessionId) + "/renegotiate",
          "PUT",
          { sessionDescription: description },
        );
        return json({ ok: true });
      }

      if (action === "leave") {
        await this.discardVoiceSessions(conn);
        return json({ ok: true });
      }
      return json({ error: "Unknown voice operation." }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Voice service request failed.";
      return json({ error: message.slice(0, 220) }, 503);
    }
  }

  async directoryFetch(request, url) {
    if (url.pathname === "/_directory/pair" && request.method === "POST") {
      // Synchronous SQL in the singleton directory keeps concurrent searches atomic.
      const sql = this.ctx.storage.sql;
      const now = Date.now();
      const waiting = sql.exec("SELECT code FROM duel_queue WHERE slot = 1 AND expires > ?", now).toArray()[0];
      if (waiting) {
        sql.exec("DELETE FROM duel_queue WHERE slot = 1");
        return json({ code: waiting.code });
      }
      const code = makeCode();
      sql.exec("INSERT OR REPLACE INTO duel_queue VALUES (1, ?, ?)", code, now + 15000);
      return json({ code });
    }
    if (url.pathname === "/_directory/list" && request.method === "GET") {
      this.ctx.storage.sql.exec("DELETE FROM room_directory WHERE updated_at < ?", Date.now() - 2 * 60 * 60 * 1000);
      const rows = this.ctx.storage.sql.exec("SELECT code, mode, game_pack AS gamePack, players, max_players AS maxPlayers, spectators, phase FROM room_directory ORDER BY updated_at DESC LIMIT 100").toArray();
      return json({ rooms: rows.map(row => row.mode === "anonymous"
        ? { ...row, mode: "1v1", anonymous: true } : row) });
    }
    if (url.pathname === "/_directory/leaderboard" && request.method === "GET") {
      const requested = Number(url.searchParams.get("limit") || 10);
      const limit = Number.isFinite(requested) ? Math.max(1, Math.min(25, Math.floor(requested))) : 10;
      const rows = this.ctx.storage.sql.exec(
        "SELECT display_name AS name, wins, losses, draws, matches, kills, deaths, ROUND(CASE WHEN matches > 0 THEN 100.0 * wins / matches ELSE 0 END, 1) AS winRate FROM ps_player_stats WHERE matches > 0 ORDER BY wins DESC, winRate DESC, kills DESC, matches ASC, display_name COLLATE NOCASE ASC LIMIT ?",
        limit,
      ).toArray();
      return json({ leaderboard: rows.map((row, index) => ({ rank: index + 1, ...row })) });
    }
    if (url.pathname === "/_directory/record-match" && request.method === "POST") {
      const match = await request.json();
      if (!match || typeof match.matchId !== "string" || !Array.isArray(match.players) || match.players.length < 2 || match.players.length > 8) {
        return json({ error: "Invalid match record." }, 400);
      }
      const stored = this.ctx.storage.transactionSync(() => {
        const inserted = this.ctx.storage.sql.exec(
          "INSERT OR IGNORE INTO ps_match_history (match_id, room_code, mode, game_pack, winner_team, duration_seconds, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING match_id",
          match.matchId.slice(0, 64),
          String(match.roomCode || "").slice(0, 6),
          String(match.mode || "4v4").slice(0, 8),
          String(match.gamePack || "hand_combat").slice(0, 32),
          String(match.winnerTeam || "draw").slice(0, 8),
          Math.max(0, Math.min(3600, Number(match.durationSeconds) || 0)),
          Date.now(),
        ).toArray();
        if (inserted.length === 0) return false;
        for (const player of match.players) {
          const playerId = safePlayerId(player.playerId);
          const displayName = safeName(player.name);
          const outcome = player.outcome === "win" || player.outcome === "loss" ? player.outcome : "draw";
          const kills = Math.max(0, Math.min(1000, Math.floor(Number(player.kills) || 0)));
          const deaths = Math.max(0, Math.min(1000, Math.floor(Number(player.deaths) || 0)));
          this.ctx.storage.sql.exec(
            "INSERT INTO ps_player_stats (player_id, display_name, wins, losses, draws, matches, kills, deaths, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET display_name=excluded.display_name, wins=ps_player_stats.wins+excluded.wins, losses=ps_player_stats.losses+excluded.losses, draws=ps_player_stats.draws+excluded.draws, matches=ps_player_stats.matches+1, kills=ps_player_stats.kills+excluded.kills, deaths=ps_player_stats.deaths+excluded.deaths, updated_at=excluded.updated_at",
            playerId, displayName, outcome === "win" ? 1 : 0, outcome === "loss" ? 1 : 0, outcome === "draw" ? 1 : 0, kills, deaths, Date.now(),
          );
          this.ctx.storage.sql.exec(
            "INSERT OR IGNORE INTO ps_match_players (match_id, player_id, display_name, team, outcome, kills, deaths) VALUES (?, ?, ?, ?, ?, ?, ?)",
            String(match.matchId).slice(0, 64), playerId, displayName,
            String(player.team || "ffa").slice(0, 12), outcome, kills, deaths,
          );
        }
        return true;
      });
      return json({ ok: true, stored });
    }
    if (url.pathname === "/_directory/upsert" && request.method === "POST") {
      const summary = await request.json();
      if (summary.players >= 2 || summary.phase !== "lobby")
        this.ctx.storage.sql.exec("DELETE FROM duel_queue WHERE code = ?", summary.code);
      this.ctx.storage.sql.exec(
        "INSERT INTO room_directory (code, mode, game_pack, players, max_players, spectators, phase, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET mode=excluded.mode, game_pack=excluded.game_pack, players=excluded.players, max_players=excluded.max_players, spectators=excluded.spectators, phase=excluded.phase, updated_at=excluded.updated_at",
        summary.code, summary.anonymous ? "anonymous" : summary.mode, summary.gamePack, summary.players, summary.maxPlayers, summary.spectators, summary.phase, Date.now(),
      );
      return json({ ok: true });
    }
    if (url.pathname === "/_directory/delete" && request.method === "POST") {
      const body = await request.json();
      this.ctx.storage.sql.exec("DELETE FROM duel_queue WHERE code = ?", String(body.code || ""));
      this.ctx.storage.sql.exec("DELETE FROM room_directory WHERE code = ?", String(body.code || ""));
      return json({ ok: true });
    }
    return json({ error: "Not found" }, 404);
  }

  async updateDirectory() {
    if (!this.room) return;
    const directory = this.env.ROOMS.getByName("__directory__");
    await directory.fetch(new Request("https://internal/_directory/upsert", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(roomSummary(this.room)),
    }));
  }

  async removeFromDirectory(code) {
    const directory = this.env.ROOMS.getByName("__directory__");
    await directory.fetch(new Request("https://internal/_directory/delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    }));
  }

  async persistRoom() {
    if (!this.room) {
      this.ctx.storage.sql.exec("DELETE FROM room_state WHERE id = ?", "room");
      return;
    }
    this.ctx.storage.sql.exec(
      "INSERT INTO room_state (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      "room",
      JSON.stringify(serializeRoom(this.room)),
    );
  }

  async discardVoiceSessions(conn) {
    const voice = conn.voice;
    if (!voice) return;
    conn.voice = null;
    try { conn.ws.serializeAttachment(serializeRoomClient(conn)); } catch { /* disconnected */ }
    const sessions = [voice.publisherSessionId, voice.subscriberSessionId].filter(Boolean);
    const results = await Promise.allSettled(
      sessions.map((sessionId) => discardRealtimeSession(this.env, sessionId)),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        console.warn("PalmStrike voice session cleanup deferred", result.reason);
      }
    }
  }

  async reserveClient(conn) {
    const room = this.room;
    const fighter = room?.fighters.get(conn.id);
    if (!room || room.phase !== "fighting" || !fighter || !conn.resumeToken) {
      await this.detachClient(conn);
      return;
    }
    endVideo(room);
    fighter.inputX = 0;
    fighter.inputZ = 0;
      fighter.walkX = fighter.walkZ = 0;
    fighter.blocking = false;
    fighter.strongGuard = false;
    // Suppress pending hits without resetting recovery or attack cooldowns.
    fighter.hitDone = true;
    room.clients.delete(conn.id);
    room.reservations.set(conn.id, { conn, expiresAt: Date.now() + 15000 });
    this.ctx.waitUntil(this.discardVoiceSessions(conn));
    await this.ctx.storage.setAlarm(Math.min(...Array.from(room.reservations.values(), entry => entry.expiresAt)));
    await this.persistRoom();
    await this.updateDirectory();
    broadcastRoom(room);
  }

  async alarm() {
    await this.ready;
    await this.restoreLiveConnections();
    const room = this.room;
    if (!room) return;
    for (const entry of Array.from(room.reservations.values())) {
      if (entry.expiresAt <= Date.now()) await this.detachClient(entry.conn);
    }
    if (this.room?.reservations.size) {
      await this.ctx.storage.setAlarm(Math.min(...Array.from(this.room.reservations.values(), entry => entry.expiresAt)));
    }
  }

  async detachClient(conn) {
    const room = this.room;
    if (!room || (!room.clients.has(conn.id) && !room.reservations.has(conn.id))) return;
    if (!conn.spectator) endVideo(room);
    this.ctx.waitUntil(this.discardVoiceSessions(conn));
    room.clients.delete(conn.id);
    room.reservations.delete(conn.id);
    room.rematchVotes.delete(conn.id);
    room.fighters.delete(conn.id);
    if (room.clients.size === 0 && room.reservations.size === 0) {
      const code = room.code;
      this.room = null;
      if (this.tickTimer !== null) clearInterval(this.tickTimer);
      this.tickTimer = null;
      await this.persistRoom();
      await this.removeFromDirectory(code);
      return;
    }
    if (room.hostId === conn.id) {
      room.hostId = room.fighters.keys().next().value || room.clients.keys().next().value || "";
    }
    this.resolveDepartures(room);
    await this.persistRoom();
    await this.updateDirectory();
    broadcastRoom(room);
  }

  resolveDepartures(room) {
    if (room.phase === "fighting") {
      const remaining = [...room.fighters.values()];
      if (room.mode === "royale") {
        const alive = remaining.filter(f => !f.ko);
        if (alive.length <= 1) {
          room.phase = "ended";
          room.winnerId = alive[0]?.id ?? "";
          room.winnerText = alive[0] ? alive[0].name.toUpperCase() + " WINS ROYALE!" : "DRAW MATCH!";
        }
      } else if (!remaining.some(f => f.team === "red") || !remaining.some(f => f.team === "blue")) {
        room.phase = "ended";
        room.roundTransitionTimer = 0;
        const winner = remaining[0]?.team;
        if (winner === "red") room.redScore = room.mode === "1v1" ? 2 : 8;
        if (winner === "blue") room.blueScore = room.mode === "1v1" ? 2 : 8;
        room.winnerText = winner ? "TEAM " + winner.toUpperCase() + " WINS BY FORFEIT" : "DRAW MATCH!";
      }
    }
    if (room.phase === "ended" && room.fighters.size >= 2 && room.rematchVotes.size === room.fighters.size) {
      this.startRoomMatch(room);
    }
  }

  async fillEmptyDuel(room) {
    if (this.room !== room || !room.anonymous || room.mode !== "1v1" || room.phase !== "lobby" ||
        room.fighters.size !== 1 || !room.clients.has(room.hostId) || !room.fighters.has(room.hostId)) return;
    const bot = makeFighter({id:"bot-hard",name:"Riven",playerId:crypto.randomUUID(),styleId:"boxing"},pickTeam(room));
    room.fighters.set(bot.id,bot);
    this.startRoomMatch(room);
    broadcastRoom(room);
    await this.persistRoom();
    await this.updateDirectory();
  }

  startRoomMatch(room) {
    if (room.mode === "4v4") {
      const red = [...room.fighters.values()].filter(f => f.team === "red").length;
      if (Math.abs(2 * red - room.fighters.size) > 1) rebalanceTeams(room);
    }
    room.rematchVotes.clear();
    room.phase = "fighting";
    room.countdown = room.anonymous ? 3 : 0;
    room.redScore = 0;
    room.blueScore = 0;
    room.roundNumber = 1;
    room.roundTransitionTimer = 0;
    room.roundDraw = false;
    room.winnerId = "";
    room.winnerText = "";
    room.roundTimer = room.mode === "1v1" ? 99 : 120;
    room.events = [];
    room.matchId = crypto.randomUUID();
    room.matchStartedAt = Date.now();
    room.matchRecorded = false;
    for (const fighter of room.fighters.values()) resetFighter(fighter);
    assignSpawns(room);
    this.startSimulation();
  }

  async handleMessage(conn, raw) {
    if (raw.length > 16 * 1024) {
      try { conn.ws.close(1009, "Message too large"); } catch { /* ignored */ }
      await this.detachClient(conn);
      return;
    }
    const now = Date.now();
    if (now - conn.messageWindowStartedAt >= 1000) {
      conn.messageWindowStartedAt = now;
      conn.messageCount = 0;
    }
    conn.messageCount++;
    if (conn.messageCount > 90) {
      try { conn.ws.close(1008, "Message rate limit exceeded"); } catch { /* ignored */ }
      await this.detachClient(conn);
      return;
    }
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "ping") {
      conn.ws.send(JSON.stringify({ type: "pong", ts: msg.ts }));
      if (this.room?.anonymous && this.room.phase === "lobby" && Date.now() >= this.room.botAt)
        await this.fillEmptyDuel(this.room);
      return;
    }
    const room = this.room;
    if (!room || !room.clients.has(conn.id)) return;

    if (msg.type === "duel_video") return videoMessage(room, conn, msg);
    if (msg.type === "quick_chat") {
      if (room.phase !== "fighting" || room.mode !== "1v1" || conn.spectator ||
          !room.fighters.has(conn.id) || !["Nice hit!", "Good luck!", "Well played!", "Rematch?"].includes(msg.text)) return;
      const now = Date.now();
      if (now - (conn.lastChatAt ?? 0) < 2000) return;
      conn.lastChatAt = now;
      for (const other of room.clients.values()) {
        if (other.id !== conn.id && !other.spectator && room.fighters.has(other.id) && other.ws.readyState === WebSocket.OPEN)
          other.ws.send(JSON.stringify({ type: "quick_chat", text: msg.text }));
      }
      return;
    }
    if (msg.type === "room_config" && !room.anonymous && conn.id === room.hostId && room.phase === "lobby") {
      for (const fighter of room.fighters.values()) fighter.ready = false;
      if (validMode(msg.mode) && room.fighters.size <= maxFighters(msg.mode)) {
        room.mode = msg.mode;
        rebalanceTeams(room);
        assignSpawns(room);
      }
      if (validPack(msg.gamePack)) room.gamePack = msg.gamePack;
      broadcastRoom(room);
      await this.persistRoom();
      await this.updateDirectory();
      return;
    }
    if (msg.type === "switch_team" && room.mode === "4v4" && !conn.spectator && room.phase === "lobby") {
      const fighter = room.fighters.get(conn.id);
      if (fighter && (msg.team === "red" || msg.team === "blue")) {
        const red = [...room.fighters.values()].filter(f => f !== fighter && f.team === "red").length + Number(msg.team === "red");
        if (Math.abs(2 * red - room.fighters.size) > 1) return;
        fighter.team = msg.team;
        assignSpawns(room);
        broadcastRoom(room);
        await this.persistRoom();
      }
      return;
    }
    if (msg.type === "select_weapon" && room.phase === "lobby" && room.gamePack === "sword_duel" &&
        !conn.spectator && room.fighters.has(conn.id) &&
        (msg.weaponId === "chevalier_sword" || msg.weaponId === "soulsucker_sword")) {
      room.fighters.get(conn.id).weaponId = msg.weaponId;
      broadcastRoom(room);
      await this.persistRoom();
      return;
    }
    if (msg.type === "rematch" && room.phase === "ended" && !conn.spectator && room.fighters.has(conn.id)) {
      if (room.fighters.has("bot-hard")) room.rematchVotes.add("bot-hard");
      room.rematchVotes.add(conn.id);
      if (room.fighters.size >= 2 && room.rematchVotes.size === room.fighters.size) this.startRoomMatch(room);
      broadcastRoom(room);
      await this.persistRoom();
      await this.updateDirectory();
      return;
    }
    if (msg.type === "ready" && room.phase === "lobby" && !conn.spectator && room.fighters.has(conn.id)) {
      room.fighters.get(conn.id).ready = msg.ready === true;
      broadcastRoom(room);
      await this.persistRoom();
      return;
    }
    if (msg.type === "start_match" && conn.id === room.hostId && room.phase === "lobby") {
      if (room.fighters.size < 2) {
        conn.ws.send(JSON.stringify({ type: "error", message: "At least two fighters must join before the match can start." }));
        return;
      }
      if ([...room.fighters.values()].some(f => f.id !== room.hostId && !f.ready)) {
        conn.ws.send(JSON.stringify({ type: "error", message: "Waiting for fighters to ready up." }));
        return;
      }
      this.startRoomMatch(room);
      broadcastRoom(room);
      await this.persistRoom();
      await this.updateDirectory();
      return;
    }
    if (msg.type === "input" && !(room.countdown > 0) && !conn.spectator && room.phase === "fighting") {
      const fighter = room.fighters.get(conn.id);
      if (!fighter || fighter.ko) return;
      fighter.inputExpiresAt = Date.now() + 500;
      applyFighterInput(room, fighter, msg);
      try {
        conn.ws.serializeAttachment({
          id: conn.id,
          playerId: conn.playerId,
          name: conn.name,
          styleId: conn.styleId,
          spectator: conn.spectator,
          messageWindowStartedAt: conn.messageWindowStartedAt,
          messageCount: conn.messageCount,
        });
      } catch {
        // Socket may have closed while the input was being processed.
      }
    }
  }

  startSimulation() {
    if (this.tickTimer !== null) clearInterval(this.tickTimer);
    this.lastTickAt = Date.now();
    this.lastPersistAt = this.lastTickAt;
    this.tickTimer = setInterval(() => { void this.simulationTick(); }, 50);
  }

  async recordMatch(room) {
    if (room.fighters.has("bot-hard")) return true;
    const fighters = Array.from(room.fighters.values());
    if (fighters.length < 2) return false;
    let winnerTeam = "draw";
    if (room.mode === "royale") {
      winnerTeam = room.winnerId ? "ffa" : "draw";
    } else if (room.redScore > room.blueScore) {
      winnerTeam = "red";
    } else if (room.blueScore > room.redScore) {
      winnerTeam = "blue";
    }
    const durationSeconds = Math.max(0, Math.floor((Date.now() - (room.matchStartedAt || Date.now())) / 1000));
    const players = fighters.map((fighter) => {
      const won = room.mode === "royale"
        ? fighter.id === room.winnerId
        : winnerTeam !== "draw" && fighter.team === winnerTeam;
      return {
        playerId: fighter.playerId,
        name: fighter.name,
        team: fighter.team,
        kills: fighter.kills,
        deaths: fighter.deaths,
        outcome: winnerTeam === "draw" ? "draw" : won ? "win" : "loss",
      };
    });
    const directory = this.env.ROOMS.getByName("__directory__");
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await directory.fetch(new Request("https://internal/_directory/record-match", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            matchId: room.matchId || crypto.randomUUID(),
            roomCode: room.code,
            mode: room.mode,
            gamePack: room.gamePack,
            winnerTeam,
            durationSeconds,
            players,
          }),
        }));
        if (response.ok) return true;
      } catch (error) {
        if (attempt === 2) console.error("PalmStrike match history write failed", error);
      }
    }
    return false;
  }

  async simulationTick() {
    const room = this.room;
    if (!room || room.phase !== "fighting") {
      if (this.tickTimer !== null) clearInterval(this.tickTimer);
      this.tickTimer = null;
      return;
    }
    const now = Date.now();
    const dt = Math.max(0.001, Math.min(0.1, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;
    stepRoom(room, dt, now);
    if (room.phase === "ended" && !room.matchRecorded) {
      room.matchRecorded = await this.recordMatch(room);
    }
    broadcastRoom(room);
    if (room.phase !== "fighting") {
      if (this.tickTimer !== null) clearInterval(this.tickTimer);
      this.tickTimer = null;
      await this.persistRoom();
      await this.updateDirectory();
      return;
    }
    if (now - this.lastPersistAt >= 1000) {
      this.lastPersistAt = now;
      await this.persistRoom();
      await this.updateDirectory();
    }
  }
}

function addCors(request, response) {
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "Content-Type");
  headers.set("cache-control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

// Best-effort protection for installations without both Cloudflare bindings.
// Keep at most one minute of counters per isolate and bound memory usage.
let minute = -1;
const attempts = new Map();
function localAdmission(key, creating) {
  const now = Math.floor(Date.now() / 60000);
  if (minute !== now) {
    attempts.clear();
    minute = now;
  }
  let counts = attempts.get(key);
  if (!counts) {
    if (attempts.size >= 4096) return false;
    counts = { connections: 0, creates: 0 };
    attempts.set(key, counts);
  }
  if (++counts.connections > 60) return false;
  return !creating || ++counts.creates <= 12;
}

function hasArenaLimits(env) {
  return Boolean(env.ARENA_CONNECTIONS && env.ARENA_CREATES);
}

async function arenaAdmission(request, env, creating) {
  // Only use the edge-provided address. Never trust client query parameters.
  const key = request.headers.get("CF-Connecting-IP") || "unknown";
  try {
    if (hasArenaLimits(env)) {
      const connection = await env.ARENA_CONNECTIONS.limit({ key });
      if (connection.success && (!creating || (await env.ARENA_CREATES.limit({ key })).success)) return null;
    } else if (localAdmission(key, creating)) {
      return null;
    }
  } catch {
    return json({ error: "Arena admission temporarily unavailable." }, 503);
  }
  const response = json({ error: "Too many arena attempts. Try again in a minute." }, 429);
  response.headers.set("Retry-After", "60");
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Content-Type",
          "access-control-max-age": "86400",
        },
      });
    }
    if (url.pathname === "/api/health" && request.method === "GET") {
      const directory = env.ROOMS.getByName("__directory__");
      const response = await directory.fetch(new Request("https://internal/_directory/list"));
      const data = await response.json();
      return addCors(request, json({
        ok: true,
        backend: "cloudflare-durable-objects",
        rooms: data.rooms.length,
        arenaRateLimits: hasArenaLimits(env) ? "bindings" : "isolate",
        voice: {
          sfuConfigured: Boolean(env.REALTIME_SFU_APP_ID && env.REALTIME_SFU_BEARER_TOKEN),
          turnConfigured: Boolean(env.REALTIME_TURN_KEY_ID && env.REALTIME_TURN_KEY_SECRET),
        },
      }));
    }
    if (url.pathname === "/api/rooms" && request.method === "GET") {
      const directory = env.ROOMS.getByName("__directory__");
      return addCors(request, await directory.fetch(new Request("https://internal/_directory/list")));
    }
    if (url.pathname === "/api/leaderboard" && request.method === "GET") {
      const directory = env.ROOMS.getByName("__directory__");
      const target = new URL("https://internal/_directory/leaderboard");
      target.searchParams.set("limit", url.searchParams.get("limit") || "10");
      return addCors(request, await directory.fetch(new Request(target)));
    }
    if (url.pathname.startsWith("/api/voice/") && request.method === "POST") {
      const parts = url.pathname.split("/");
      const code = (parts[3] || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      const action = parts[4] || "";
      if (!/^[A-Z0-9]{6}$/.test(code) || !/^(join|ice-servers|publish|participants|subscribe|unsubscribe|renegotiate|leave)$/.test(action)) {
        return addCors(request, json({ error: "Unknown voice room operation." }, 404));
      }
      const body = await request.text();
      const target = new Request("https://internal/_voice/" + action, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      return addCors(request, await env.ROOMS.getByName(code).fetch(target));
    }
    if (url.pathname === "/ws/arena" && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const action = url.searchParams.get("action");
      let code = "";
      if (action === "join") {
        code = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      } else if (action !== "create") {
        return json({ error: "Invalid room action." }, 400);
      }
      if (action === "join" && !/^[A-Z0-9]{6}$/.test(code)) return json({ error: "Enter a valid six-character room code." }, 400);
      const rejection = await arenaAdmission(request, env, action === "create");
      if (rejection) return rejection;
      if (action === "create" && url.searchParams.get("anonymous") === "1" &&
          url.searchParams.get("mode") === "1v1" && url.searchParams.get("gamePack") === "hand_combat" &&
          url.searchParams.get("spectate") !== "1") {
        const directory = env.ROOMS.getByName("__directory__");
        url.searchParams.set("action", "pair");
        for (let attempt = 0; attempt < 2; attempt++) {
          const slot = await directory.fetch(new Request("https://internal/_directory/pair", { method: "POST" }));
          const { code: assigned } = await slot.json();
          url.searchParams.set("room", assigned);
          const result = await env.ROOMS.getByName(assigned).fetch(new Request(url.toString(), request));
          if (result.status !== 409 || attempt) return result;
        }
      }
      if (action === "create") code = makeCode();
      url.searchParams.set("room", code);
      const target = new Request(url.toString(), request);
      return env.ROOMS.getByName(code).fetch(target);
    }
    return addCors(request, json({ error: "Not found" }, 404));
  },
};
