import { DurableObject } from "cloudflare:workers";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// Same immutable, server-assigned arena contract as the local Node server.
const ROOM_ARENA_RADII = {mountain_dojo:5.0,sky_shrine:5.0,dark_arena:5.2,amber_aqueduct:5.2,frostbell_monastery:5.2};
const ROOM_ARENA_IDS = Object.keys(ROOM_ARENA_RADII);
function roomArenaFromCode(code) {
  let hash=2166136261;
  for(const ch of code) hash=Math.imul(hash^ch.charCodeAt(0),16777619);
  return ROOM_ARENA_IDS[(hash>>>0)%ROOM_ARENA_IDS.length];
}
function validRoomArena(value) { return typeof value==="string" && ROOM_ARENA_IDS.includes(value); }
function roomRingRadius(room) {
  return ROOM_ARENA_RADII[validRoomArena(room.arenaId)?room.arenaId:roomArenaFromCode(room.code)]-.55;
}
const KNOCKBACK_DECAY = 9;
// A room listing does not contain the clock or fighter poses.
const DIRECTORY_HEARTBEAT_MS = 30_000;
const MAX_ROOM_SPELLS = 24;
const SPELL_LIFETIME = 1.35;
function clampToRing(fighter, radius) {
  const len = Math.hypot(fighter.x, fighter.z);
  if (len > radius) {
    fighter.x = (fighter.x / len) * radius;
    fighter.z = (fighter.z / len) * radius;
  }
}
const PACK_TUNING = {
  hand_combat: { dmg: 1, range: 1, speed: 1, chi: 1 },
  sword_duel: { dmg: 1.12, range: 1.28, speed: 0.96, chi: 1.05 },
  wrestling_brawl: { dmg: 1.22, range: 0.95, speed: 0.92, chi: 1.15 },
  sorcery_clash: { dmg: 0.96, range: 1.45, speed: 1.08, chi: 1.35 },
};
const MOVE_SPECS = {
  left_punch: { dmg: 9, range: 1.75, dur: 0.34, chi: 10 },
  right_punch: { dmg: 12, range: 1.85, dur: 0.4, chi: 14 },
  heavy_strike: { dmg: 20, range: 2, dur: 0.62, chi: 18, guardBreak: true },
  special: { dmg: 28, range: 4.2, dur: 0.72, chi: 0, guardBreak: true },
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
    voiceEpoch: Number.isSafeInteger(conn.voiceEpoch)?conn.voiceEpoch:0,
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
// The SFU exposes force-close for tracks, not a DELETE-session operation.
async function closeRealtimeTracks(env, sessionId, mids) {
  const unique=Array.from(new Set(mids.filter(mid=>typeof mid==="string"&&mid.length>0))).slice(0,8);
  if(!sessionId||unique.length===0)return;
  const result=await callRealtimeSfu(env,"/sessions/"+encodeURIComponent(sessionId)+"/tracks/close","PUT",
    {force:true,tracks:unique.map(mid=>({mid}))});
  if(!Array.isArray(result.tracks)||result.tracks.length!==unique.length||
    result.tracks.some(track=>track&&(track.errorCode||track.errorDescription)&&track.errorCode!=="close_track_error"))
    throw new Error("Voice service could not confirm all track closures.");
}
function makeRoom(code, mode, gamePack, hostId) {
  return {
    code,
    mode,
    gamePack,
    arenaId: roomArenaFromCode(code),
    phase: "lobby",
    hostId,
    roundTimer: mode === "1v1" ? 99 : 120,
    roundNumber: 1,
    roundTransitionTimer: 0,
    roundCountdown: 0,
    redScore: 0,
    blueScore: 0,
    winnerText: "",
    notice: "",
    nextEventId: 1,
    nextSpellId: 1,
    spells: [],
    matchId: "",
    matchStartedAt: 0,
    matchRecorded: false,
    fighters: new Map(),
    clients: new Map(),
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
function makeFighter(conn, team) {
  return {
    id: conn.id,
    playerId: conn.playerId,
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
    lastInputAt: 0,
    vx: 0,
    vz: 0,
  };
}
// Keep in lockstep with the local authoritative server; no extra storage writes.
const INPUT_LEASE_MS = 500;
function clearHeldInput(fighter) {
  fighter.inputX = fighter.inputZ = 0;
  fighter.blocking = fighter.strongGuard = false;
  fighter.parryTimer = 0;
  fighter.lastInputAt = 0;
}
function expireHeldInput(fighter, now) {
  if (fighter.ko || !Number.isFinite(fighter.lastInputAt) || fighter.lastInputAt <= 0 ||
      now < fighter.lastInputAt || now - fighter.lastInputAt >= INPUT_LEASE_MS) clearHeldInput(fighter);
}
function neutralStoredFighter(fighter) {
  // Movement and held guard never survive eviction, even if the last write
  // happened less than one lease ago. Keep accepted attacks and knockback.
  return {...fighter, inputX:0, inputZ:0, blocking:false, strongGuard:false, parryTimer:0, lastInputAt:0,pendingChiUntil:0};
}

function resetFighter(fighter) {
  fighter.hp = 100;
  fighter.maxHp = 100;
  fighter.chi = 30;fighter.chiReserve=false;fighter.spellDamage=30;fighter.pendingChiUntil=0;
  fighter.guard = 0;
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
  clearHeldInput(fighter);
  fighter.vx = 0;
  fighter.vz = 0;
}
function returnRoomToLobby(room, notice) {
  room.phase="lobby";
  room.matchId=crypto.randomUUID();
  room.roundTimer=room.mode==="1v1"?99:120;
  room.roundNumber=1;
  room.roundCountdown=room.roundTransitionTimer=room.redScore=room.blueScore=0;
  room.winnerText="";
  room.notice=notice;
  room.events=[];
  room.spells=[];
  room.matchStartedAt=0;
  room.matchRecorded=false;
  for(const fighter of room.fighters.values())resetFighter(fighter);
  assignSpawns(room);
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
    maxPlayers: maxFighters(room.mode),
    spectators,
    phase: room.phase,
  };
}
function serializeRoom(room) {
  return {
    anonymous:room.anonymous===true,
    code: room.code,
    mode: room.mode,
    gamePack: room.gamePack,
    arenaId: room.arenaId,
    phase: room.phase,
    hostId: room.hostId,
    roundTimer: room.roundTimer,
    roundNumber: room.roundNumber,
    roundTransitionTimer: room.roundTransitionTimer,
    roundCountdown: room.roundCountdown,
    redScore: room.redScore,
    blueScore: room.blueScore,
    winnerText: room.winnerText,
    notice: room.notice || "",
    nextEventId: room.nextEventId,
    nextSpellId: room.nextSpellId,
    spells: room.spells,
    matchId: room.matchId || "",
    matchStartedAt: room.matchStartedAt || 0,
    matchRecorded: room.matchRecorded === true,
    fighters: Array.from(room.fighters.values(), neutralStoredFighter),
    events: room.events,
  };
}
function restoreRoom(data) {
  const events = Array.isArray(data.events) ? data.events.slice(-24) : [];
  const spells = data.phase === "fighting" && !(data.roundCountdown > 0) && !(data.roundTransitionTimer > 0) ? restoreSpells(data.spells, roomRingRadius(data)).filter(s=>data.gamePack==="sorcery_clash"||s.move==="special") : [];
  return {
    ...data,
    arenaId: validRoomArena(data.arenaId)?data.arenaId:roomArenaFromCode(data.code),
    roundNumber: Number.isInteger(data.roundNumber) ? data.roundNumber : 1,
    roundTransitionTimer: Number.isFinite(data.roundTransitionTimer) ? data.roundTransitionTimer : 0,
    roundCountdown: Number.isFinite(data.roundCountdown) ? Math.min(3, Math.max(0, data.roundCountdown)) : 0,
    matchId: data.matchId || "",
    notice: typeof data.notice==="string"?data.notice.slice(0,180):"",
    matchStartedAt: data.matchStartedAt || 0,
    matchRecorded: data.matchRecorded === true,
    // Migrate rooms persisted before knockback velocity was introduced.
    fighters: new Map((data.fighters || []).map((fighter) => [fighter.id, {
      ...neutralStoredFighter(fighter),
      vx: Number.isFinite(fighter.vx) ? fighter.vx : 0,
      vz: Number.isFinite(fighter.vz) ? fighter.vz : 0,
    }])),
    clients: new Map(),
    events,
    nextEventId: Math.max(Number.isSafeInteger(data.nextEventId) && data.nextEventId > 0 ? data.nextEventId : 1, ...events.filter(e=>e && Number.isSafeInteger(e.id) && e.id>0).map(e=>e.id+1)),
    nextSpellId: Math.max(Number.isSafeInteger(data.nextSpellId) && data.nextSpellId > 0 ? data.nextSpellId : 1,...spells.map(s=>s.id+1)),
    spells,
  };
}
function broadcastRoom(room) {
  let spectators = 0;
  for (const conn of room.clients.values()) if (conn.spectator) spectators++;
  const payload = JSON.stringify({
    type: "room_state",
    anonymous:room.anonymous===true,
    roomCode: room.code,
    mode: room.mode,
    gamePack: room.gamePack,
    arenaId: room.arenaId,
    phase: room.phase,
    matchId: room.matchId,
    voiceLifecycleVersion: room.anonymous?0:2,
    hostId: room.hostId,
    roundTimer: Number(room.roundTimer.toFixed(1)),
    roundNumber: room.roundNumber,
    roundTransitionTimer: Number(room.roundTransitionTimer.toFixed(1)),
    roundCountdown: room.roundCountdown,
    redScore: room.redScore,
    blueScore: room.blueScore,
    winnerText: room.winnerText,
    notice: room.notice || "",
    maxPlayers: maxFighters(room.mode),
    spectatorCount: spectators,
    fighters: Array.from(room.fighters.values()).map((fighter) => ({
      id: fighter.id,
      name: fighter.name,
      styleId: fighter.styleId,
      team: fighter.team,
      x: Number(fighter.x.toFixed(3)),
      z: Number(fighter.z.toFixed(3)),
      yaw: Number(fighter.yaw.toFixed(3)),
      hp: Math.round(fighter.hp),
      maxHp: fighter.maxHp,
      chi: Math.round(fighter.chi),chiReserve:fighter.chiReserve===true,
      guard: Math.round(fighter.guard),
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
    spells: (room.phase === "fighting" && room.roundCountdown === 0 && room.roundTransitionTimer === 0 ? room.spells : []).map(({ id, move, ownerId, targetId, x, z }) => ({ id, move, ownerId, targetId, x: Number(x.toFixed(3)), z: Number(z.toFixed(3)) })),
  });
  for (const conn of room.clients.values()) {
    if (conn.ws.readyState === WebSocket.OPEN) {
      try { conn.ws.send(payload); } catch { /* The close handler removes dead sockets. */ }
    }
  }
}
function canCastFighterChi(f){return f.chi>=100||f.chiReserve===true&&f.chi===50;}
function spendFighterChi(f){
  if(!canCastFighterChi(f))return false;
  const second=f.chiReserve===true;
  f.chi=second?0:50;f.chiReserve=!second;f.spellDamage=second?15:30;return true;
}
function gainFighterChi(f,amount){f.chi=f.chiReserve===true?50:Math.min(100,f.chi+amount);}

/** One fresh deliberate Chi request may wait through a short animation
 * lockout. Charge and release are atomic when the fighter can act.
 */
function requestFighterChi(room,f,now){
  if(room.phase!=="fighting"||room.roundCountdown>0||room.roundTransitionTimer>0||f.ko||!canCastFighterChi(f))return false;
  if(f.move!=="none"||f.hitstunTimer>0){
    if(!((f.pendingChiUntil??0)>now))f.pendingChiUntil=now+1000;
    return true;
  }
  f.pendingChiUntil=0;
  const pack=PACK_TUNING[room.gamePack]||PACK_TUNING.hand_combat;
  if(!spendFighterChi(f))return false;
  f.move="special";f.moveTimer=0;f.moveDur=MOVE_SPECS.special.dur/pack.speed;f.hitDone=true;
  castRoomSpell(room,f,pack);
  return true;
}
function advancePendingChi(room,f,now){
  if(!((f.pendingChiUntil??0)>0))return;
  if(now>=(f.pendingChiUntil??0)||f.ko||room.phase!=="fighting"||room.roundCountdown>0||room.roundTransitionTimer>0||!canCastFighterChi(f)){f.pendingChiUntil=0;return;}
  if(f.move==="none"&&f.hitstunTimer<=0)requestFighterChi(room,f,now);
}

function spellSpeed(move) {
  return move === "special" ? 12.2 : move === "heavy_strike" ? 9.2 : 11;
}
function restoreSpells(values, radius) {
  if (!Array.isArray(values)) return [];
  const seen=new Set();
  return values.slice(0,MAX_ROOM_SPELLS).filter(s => s && Number.isSafeInteger(s.id) && s.id > 0 && s.id < Number.MAX_SAFE_INTEGER &&
    typeof s.ownerId === "string" && typeof s.targetId === "string" &&
    ["left_punch", "right_punch", "heavy_strike", "special"].includes(s.move) &&
    [s.x, s.z, s.age].every(Number.isFinite) && Math.hypot(s.x,s.z) <= radius + .01 &&
    s.age >= 0 && s.age < SPELL_LIFETIME && Number.isInteger(s.ownerDeaths) && Number.isInteger(s.targetDeaths))
    .filter(s=>{if(seen.has(s.id))return false;seen.add(s.id);return true;}).map(s => ({id:s.id,move:s.move,ownerId:s.ownerId,targetId:s.targetId,
      x:s.x,z:s.z,age:s.age,ownerDeaths:s.ownerDeaths,targetDeaths:s.targetDeaths, ...(s.move==="special"?{damage:s.damage===15?15:30}:{})}));
}
function castRoomSpell(room, attacker, pack) {
  const move = attacker.move, spec = MOVE_SPECS[move];
  if (!spec || spec.dmg <= 0) return;
  const candidates = [];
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
      x:attacker.x,z:attacker.z,age:0,ownerDeaths:attacker.deaths,targetDeaths:target.deaths,...(move==="special"?{damage:attacker.spellDamage??30}:{})});
  }
}
function advanceRoomSpells(room,dt,pack) {
  if (room.phase !== "fighting" || room.roundCountdown > 0 || room.roundTransitionTimer > 0) {
    room.spells.length=0;return;
  }
  const surviving=[];
  for (const s of room.spells) {
    if (room.roundTransitionTimer > 0) break;
    if(room.gamePack!=="sorcery_clash"&&s.move!=="special")continue;
    const owner=room.fighters.get(s.ownerId),target=room.fighters.get(s.targetId);
    if (!owner||!target||owner.ko||target.ko||owner.deaths!==s.ownerDeaths||target.deaths!==s.targetDeaths||
        (room.mode!=="royale"&&owner.team===target.team)) continue;
    // A new cast is visible in one authoritative snapshot before advancing.
    if(s.age===0){s.age=dt;surviving.push(s);continue;}
    s.age+=dt;if(s.age>=SPELL_LIFETIME)continue;
    const dx=target.x-s.x,dz=target.z-s.z,d=Math.hypot(dx,dz);
    const step=spellSpeed(s.move)*dt;
    if(d<=.42+step){resolveHit(room,owner,pack,target,s.move,s.damage);continue;}
    s.x+=dx/d*step;s.z+=dz/d*step;surviving.push(s);
  }
  room.spells=room.roundTransitionTimer>0?[]:surviving;
}
function resolveHit(room, attacker, pack, onlyTarget, spellMove,spellDamage) {
  const move = spellMove ?? attacker.move;
  const spec = MOVE_SPECS[move];
  if (!spec || spec.dmg <= 0) return;
  const maxRange = spec.range * pack.range + 0.35;
  for (const target of room.fighters.values()) {
    if (target.id === attacker.id || target.ko || (onlyTarget && target !== onlyTarget)) continue;
    if (room.mode !== "royale" && target.team === attacker.team) continue;
    const dx = target.x - attacker.x;
    const dz = target.z - attacker.z;
    const distance = Math.hypot(dx, dz);
    if (!onlyTarget && distance > maxRange) continue;
    if (!onlyTarget && distance > 0.2) {
      const dot = (dx / distance) * Math.sin(attacker.yaw) + (dz / distance) * Math.cos(attacker.yaw);
      if (dot < 0.25 && move !== "special") continue;
    }
    if (target.dodgeTimer > 0) {
      gainFighterChi(target,14);
      pushEvent(room, { kind: "slip", x: target.x, z: target.z, text: "SLIP!", targetId: target.id, attackerId: attacker.id, ...(spellMove?{spell:spellMove}:{}) });
      continue;
    }
    const blocking = target.blocking || target.strongGuard;
    if (blocking && target.parryTimer > 0 && move !== "special") {
      target.parryTimer = 0;
      gainFighterChi(target,22);
      attacker.hitstunTimer = 0.5;
      attacker.move = "none";
      pushEvent(room, { kind: "parry", x: target.x, z: target.z, text: "PARRY!", targetId: target.id, attackerId: attacker.id, ...(spellMove?{spell:spellMove}:{}) });
      continue;
    }
    const guardBroken = blocking && (move==="special"||!!spec.guardBreak && !target.strongGuard);
    if(guardBroken&&move==="special"){target.guard=0;target.blocking=false;target.strongGuard=false;target.parryTimer=0;}
    if (blocking && !guardBroken) {
      const chip = Math.max(1, Math.round((move==="special"?(spellDamage??attacker.spellDamage??30):spec.dmg*pack.dmg)*(target.strongGuard ? 0.14 : 0.28)));
      target.guard = Math.min(100, target.guard + (move === "heavy_strike" ? 35 : 18));
      if (target.guard >= 100) {
        target.guard = 0;
        target.hitstunTimer = 0.72;
        target.blocking = false;
        target.strongGuard = false;
        pushEvent(room, { kind: "break", x: target.x, z: target.z, text: "CRUSH!", targetId: target.id, attackerId: attacker.id, ...(spellMove?{spell:spellMove}:{}) });
      } else {
        target.hp = Math.max(1, target.hp - chip);
        if(move!=="special")gainFighterChi(attacker,5 * pack.chi);
        pushEvent(room, { kind: "block", x: target.x, z: target.z, text: "-" + chip, targetId: target.id, attackerId: attacker.id, ...(spellMove?{spell:spellMove}:{}) });
      }
      continue;
    }
    const damage = move==="special"?(spellDamage??attacker.spellDamage??30):Math.round(spec.dmg * pack.dmg * (guardBroken ? 1.18 : 1));
    target.hp = Math.max(0, target.hp - damage);
    target.hitstunTimer = guardBroken ? 0.52 : 0.24;
    target.move = "none";
    gainFighterChi(attacker,spec.chi * pack.chi);
    if (distance > 0.05) {
      const push = move === "special" ? 0.65 : 0.28;
      target.vx += (dx / distance) * push * KNOCKBACK_DECAY;
      target.vz += (dz / distance) * push * KNOCKBACK_DECAY;
    }
    pushEvent(room, { kind: guardBroken ? "break" : "hit", x: target.x, z: target.z, text: "-" + damage, targetId: target.id, attackerId: attacker.id, ...(spellMove?{spell:spellMove}:{}) });
    if (target.hp <= 0) {
      target.pendingChiUntil=0;
      target.ko = true;
      clearHeldInput(target);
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
function stepRoom(room, dt, now = Date.now()) {
  // All held inputs expire before the first fighter can resolve a hit.
  for (const fighter of room.fighters.values()) {
    if (room.phase !== "fighting" || room.roundCountdown > 0 || room.roundTransitionTimer > 0) {clearHeldInput(fighter);fighter.pendingChiUntil=0;}
    else expireHeldInput(fighter, now);
  }
  for (let index = room.events.length - 1; index >= 0; index--) {
    room.events[index].ttl -= dt;
    if (room.events[index].ttl <= 0) room.events.splice(index, 1);
  }
  if (room.phase !== "fighting") { room.spells.length=0; return; }
  if (room.roundCountdown > 0) {
    room.spells.length=0;
    room.roundCountdown = Math.max(0, room.roundCountdown - dt);
    if (room.roundCountdown < 1e-6) room.roundCountdown = 0;
    return;
  }
  if (room.mode === "1v1" && room.roundTransitionTimer > 0) {
    room.spells.length=0;
    room.roundTransitionTimer = Math.max(0, room.roundTransitionTimer - dt);
    if (room.roundTransitionTimer > 0) return;
    if (room.redScore >= 2 || room.blueScore >= 2) {
      room.phase = "ended";
      room.winnerText = room.redScore > room.blueScore ? "PLAYER RED WINS THE DUEL!" : "PLAYER BLUE WINS THE DUEL!";
      return;
    }
    room.roundNumber += 1;
    room.roundTimer = 99;
    room.roundCountdown = 3;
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
  const pack = PACK_TUNING[room.gamePack] || PACK_TUNING.hand_combat;
  const fighters = Array.from(room.fighters.values());
  for (const fighter of fighters) {
    fighter.parryTimer = Math.max(0, fighter.parryTimer - dt);
    fighter.dodgeTimer = Math.max(0, fighter.dodgeTimer - dt);
    fighter.hitstunTimer = Math.max(0, fighter.hitstunTimer - dt);
    advancePendingChi(room,fighter,now);
    if (!fighter.blocking && !fighter.strongGuard && fighter.guard > 0) fighter.guard = Math.max(0, fighter.guard - dt * 15);
    if (fighter.ko) {
      if (room.mode !== "royale" && fighter.respawnTimer > 0) {
        fighter.respawnTimer -= dt;
        if (fighter.respawnTimer <= 0) {
          fighter.ko = false;
          fighter.hp = fighter.maxHp;
          fighter.guard = 0;
          gainFighterChi(fighter,20);
          fighter.x = (Math.random() - 0.5) * 0.8;
          fighter.z = fighter.team === "red" ? 0.9 : fighter.team === "blue" ? -0.9 : 0;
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
    if (nearest) fighter.yaw = Math.atan2(nearest.x - fighter.x, nearest.z - fighter.z);
    const speed = fighter.hitstunTimer > 0 ? 0 :
      fighter.move !== "none" || fighter.blocking || fighter.strongGuard ? 0.9 : 3.1 * pack.speed;
    if (speed > 0 && (fighter.inputX !== 0 || fighter.inputZ !== 0)) {
      // Normalize diagonal input so it cannot move faster than straight input.
      let inputX = fighter.inputX;
      let inputZ = fighter.inputZ;
      const inputMagnitude = Math.hypot(inputX, inputZ);
      if (inputMagnitude > 1) {
        inputX /= inputMagnitude;
        inputZ /= inputMagnitude;
      }
      const forwardX = Math.sin(fighter.yaw);
      const forwardZ = Math.cos(fighter.yaw);
      const rightX = -forwardZ;
      const rightZ = forwardX;
      fighter.x += (forwardX * inputZ + rightX * inputX) * speed * dt;
      fighter.z += (forwardZ * inputZ + rightZ * inputX) * speed * dt;
    }
    clampToRing(fighter, roomRingRadius(room));
    if (fighter.move !== "none") {
      fighter.moveTimer += dt;
      const progress = fighter.moveDur > 0 ? fighter.moveTimer / fighter.moveDur : 1;
      if (!fighter.hitDone && progress >= 0.36) {
        fighter.hitDone = true;
        if(room.gamePack==="sorcery_clash"||fighter.move==="special")castRoomSpell(room,fighter,pack);
        else resolveHit(room, fighter, pack);
      }
      if (fighter.moveTimer >= fighter.moveDur) {
        fighter.move = "none";
        fighter.moveTimer = 0;
        fighter.moveDur = 0;
      }
    }
  }
  advanceRoomSpells(room,dt,pack);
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
    clampToRing(fighter, roomRingRadius(room));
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
    if (!fighter.ko) clampToRing(fighter, roomRingRadius(room));
  }
  if (room.mode === "1v1" && room.roundTransitionTimer > 0) return;
  const targetScore = room.mode === "1v1" ? 2 : 8;
  if (room.mode === "royale") {
    const alive = fighters.filter((fighter) => !fighter.ko);
    if (fighters.length >= 2 && alive.length <= 1) {
      room.phase = "ended";
      room.winnerText = alive[0] ? alive[0].name.toUpperCase() + " WINS ROYALE!" : "DRAW MATCH!";
    } else if (room.roundTimer <= 0) {
      const sorted = [...fighters].sort((a, b) => b.kills - a.kills || b.hp - a.hp);
      room.phase = "ended";
      room.winnerText = sorted[0] ? sorted[0].name.toUpperCase() + " TOPS ROYALE!" : "TIME UP!";
    }
  } else if (room.mode === "1v1") {
    if (room.roundTimer <= 0) {
      const red = fighters.find((fighter) => fighter.team === "red");
      const blue = fighters.find((fighter) => fighter.team === "blue");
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
  if(room.phase!=="fighting"||room.roundTransitionTimer>0)room.spells.length=0;
}

export class RoomHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.room = null;
    this.tickTimer = null;
    this.finishingMatch = null;
    this.voiceJoinPromises = new Map();
    this.lastTickAt = 0;
    this.lastPersistAt = 0;
    this.lastDirectoryAttemptAt = -Infinity;
    this.directoryTail = Promise.resolve();
    this.ready = ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS anonymous_wait (id TEXT PRIMARY KEY, code TEXT NOT NULL, expires INTEGER NOT NULL)");
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS room_state (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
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
        if(ws.readyState !== WebSocket.OPEN)continue;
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

    const room=this.room;
    const previous=room.clients || new Map();
    // A freshly restored room has an empty client map but persisted fighters.
    // Reconcile against the sockets themselves, not only the old client map.
    let changed=previous.size>0&&previous.size!==live.size;
    let fighterLost=false;
    for(const id of room.fighters.keys()){
      if(!live.has(id)){room.fighters.delete(id);fighterLost=true;}
    }
    for(const id of previous.keys())if(!live.has(id))changed=true;
    room.clients=live;

    if(live.size===0){
      this.room=null;
      if(this.tickTimer!==null)clearInterval(this.tickTimer);
      this.tickTimer=null;
      await this.persistRoom();
      if(!room.anonymous)await this.removeFromDirectory(room.code);
      return;
    }
    if(!live.has(room.hostId)){
      room.hostId=Array.from(live.values()).find(c=>!c.spectator)?.id || Array.from(live.keys())[0] || "";
      changed=true;
    }
    let voiceCleanup=null;
    if(fighterLost&&room.phase==="fighting"){
      returnRoomToLobby(room,"Match cancelled because a fighter left. Invite a fighter and start again.");
      if(this.tickTimer!==null)clearInterval(this.tickTimer);
      this.tickTimer=null;
      voiceCleanup=this.closeRoomVoice(room);
    }
    if(fighterLost||changed){
      broadcastRoom(room);
      await this.persistRoom();
      if(this.room===room)await this.updateDirectory();
    }
    if(this.room===room&&room.phase==="fighting"&&this.tickTimer===null)this.startSimulation();
    if(voiceCleanup)await voiceCleanup;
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

    const action = url.searchParams.get("action");
    const requestedCode = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    const mode = validMode(url.searchParams.get("mode")) ? url.searchParams.get("mode") : "4v4";
    const gamePack = validPack(url.searchParams.get("gamePack")) ? url.searchParams.get("gamePack") : "hand_combat";
    const name = safeName(url.searchParams.get("name"));
    const styleId = safeStyle(url.searchParams.get("styleId"));
    const playerId = safePlayerId(url.searchParams.get("playerId"));
    const spectate = url.searchParams.get("spectate") === "1";

    if (action !== "create" && action !== "join" && action!=="anonymous") {
      return json({ error: "Invalid room action." }, 400);
    }
    if (!/^[A-Z0-9]{6}$/.test(requestedCode)) {
      return json({ error: "Enter a valid six-character room code." }, 400);
    }

    const code = requestedCode;
    const anonymous=action==='anonymous';
    if(anonymous){
      if(!this.room){this.room=makeRoom(code,'1v1','hand_combat','');this.room.anonymous=true;}
      else if(!this.room.anonymous||this.room.phase!=='lobby'||this.room.clients.size>=2)return json({error:'Match unavailable. Try again.'},409);
    } else if(this.room?.anonymous)return json({error:'Room not found.'},404);
    else if (action === "create") {
      if (this.room && this.room.clients.size > 0) {
        return json({ error: "Room code collision. Please create the room again." }, 409);
      }
      this.room = makeRoom(code, mode, gamePack, "");
    } else if (!this.room || this.room.code !== code) {
      return json({ error: "Room " + (code || "?") + " not found." }, 404);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const conn = {
      id: "p_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12),
      ws: server,
      spectator: false,
      playerId:anonymous?crypto.randomUUID():playerId,
      name:anonymous?'Anonymous Fighter':name,
      styleId,
      messageWindowStartedAt: Date.now(),
      messageCount: 0,
      voiceToken: crypto.randomUUID() + crypto.randomUUID(),
      voiceEpoch:0,
      voice: null,
    };
    const room = this.room;
    const full = room.fighters.size >= maxFighters(room.mode);
    conn.spectator = (!anonymous&&spectate) || full || room.phase !== "lobby";
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(serializeRoomClient(conn));
    room.clients.set(conn.id, conn);

    let team = "spectator";
    if (!conn.spectator) {
      if (!room.hostId) room.hostId = conn.id;
      team = pickTeam(room);
      room.fighters.set(conn.id, makeFighter(conn, team));
      if (room.phase !== "fighting") assignSpawns(room);
    }
    if (!room.hostId) room.hostId = conn.id;

    server.send(JSON.stringify({
      type: "joined",
      selfId: conn.id,
      roomCode: room.code,
      team,
      voiceToken: conn.voiceToken,
    }));
    broadcastRoom(room);
    if(anonymous&&room.fighters.size===2){
      await this.handleMessage(room.clients.get(room.hostId),JSON.stringify({type:'start_match',matchId:room.matchId}),true);
    }
    await this.persistRoom();
    await this.updateDirectory();
    return new Response(null, { status: 101, webSocket: client });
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
    if (!conn) return;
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
    await this.restoreLiveConnections(attachment?{...attachment,ws}:null);
    const conn = attachment && this.room?.clients.get(attachment.id);
    if (conn) await this.detachClient(conn);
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
    if(this.room?.anonymous)return json({error:'Voice is disabled in anonymous matches.'},403);
    if (request.method !== "POST") return json({ error: "Voice operations require POST." }, 405);
    let body;
    try { body=await request.json(); } catch { return json({error:"Invalid voice request."},400); }
    if(!body||typeof body!=="object")return json({error:"Invalid voice request."},400);
    const room=this.room;
    if(!room)return json({error:"This room is no longer active."},409);
    const playerId=typeof body.playerId==="string"?body.playerId:"";
    const token=typeof body.voiceToken==="string"?body.voiceToken:"";
    const matchId=typeof body.matchId==="string"?body.matchId:"";
    const attemptId=body.attemptId;
    let conn=room.clients.get(playerId);
    if(!conn||!conn.voiceToken||token!==conn.voiceToken)return json({error:"Voice access is not authorized for this room member."},403);
    if(conn.spectator||!room.fighters.has(playerId))return json({error:"Spectators cannot publish room voice."},403);
    if(!matchId||matchId.length>64||!Number.isSafeInteger(attemptId)||attemptId<1)
      return json({error:"Update the game before using room voice."},409);
    const action=url.pathname.slice("/_voice/".length);
    const epoch=c=>Number.isSafeInteger(c.voiceEpoch)?c.voiceEpoch:0;
    const getActive=()=>{
      if(this.room!==room||room.phase!=="fighting"||room.matchId!==matchId)return null;
      const member=room.clients.get(playerId);
      return member&&member.voiceToken===token&&!member.spectator&&room.fighters.has(playerId)&&epoch(member)===attemptId?member:null;
    };
    const save=c=>{try{c.ws.serializeAttachment(serializeRoomClient(c));}catch{/* disconnected */}};
    const matchingVoice=c=>c?.voice?.attemptId===attemptId&&c.voice.matchId===matchId;
    const getVoice=()=>{
      const c=getActive();
      if(!matchingVoice(c))throw new Error("Voice attempt has ended.");
      return c;
    };
    try{
      if(action==="leave"){
        // Cancellation can arrive before join; store an epoch tombstone.
        // A delayed old leave must never revoke a newer microphone attempt.
        const pending=this.voiceJoinPromises.get(playerId);
        if(attemptId<epoch(conn)||(matchId!==room.matchId&&conn.voice?.matchId!==matchId&&pending?.matchId!==matchId))
          return json({ok:true,ignored:true});
        conn.voiceEpoch=attemptId;save(conn);
        await this.discardVoiceSessions(conn);
        return json({ok:true});
      }
      if(room.phase!=="fighting"||room.matchId!==matchId)return json({error:"Voice is available only during the current match."},409);
      if(action==="join"){
        let pending=this.voiceJoinPromises.get(playerId);
        if(matchingVoice(conn)&&epoch(conn)===attemptId){
          return json({ok:true,attemptId,publisherSessionId:conn.voice.publisherSessionId,subscriberSessionId:conn.voice.subscriberSessionId});
        }
        if(!(pending&&pending.attemptId===attemptId&&pending.matchId===matchId&&!pending.cancelled&&epoch(conn)===attemptId)){
          if(attemptId<=epoch(conn))return json({error:"Voice attempt already cancelled."},409);
          conn.voiceEpoch=attemptId;save(conn);
          if(pending||conn.voice){
            await this.discardVoiceSessions(conn);
            return json({error:"Previous voice connection closed. Retry voice."},409);
          }
          pending={attemptId,matchId,cancelled:false,promise:null};
          this.voiceJoinPromises.set(playerId,pending);
          const entry=pending;
          entry.promise=(async()=>{
            let publisherSessionId="",subscriberSessionId="";
            const active=()=>!entry.cancelled&&getActive();
            try{
              if(!active())throw new Error("Voice attempt cancelled.");
              publisherSessionId=await createRealtimeSession(this.env);
              if(!active())throw new Error("Voice attempt cancelled.");
              subscriberSessionId=await createRealtimeSession(this.env);
              const member=active();
              if(!member)throw new Error("Voice attempt cancelled.");
              member.voice={attemptId,matchId,publisherSessionId,subscriberSessionId,published:false,subscriptions:[]};
              save(member);
            }catch(error){
              // No tracks have been negotiated. Forget unused session IDs;
              // the endpoint has no media and the SFU reclaims inactive resources.
              throw error;
            }finally{
              if(this.voiceJoinPromises.get(playerId)===entry)this.voiceJoinPromises.delete(playerId);
            }
          })();
        }
        await pending.promise;
        conn=getVoice();
        return json({ok:true,attemptId,publisherSessionId:conn.voice.publisherSessionId,subscriberSessionId:conn.voice.subscriberSessionId});
      }
      conn=getVoice();
      const voice=conn.voice;
      // getVoice re-resolves the current socket member after asynchronous SFU work.
      if (action === "ice-servers") {
        const ice=await getRealtimeIceServers(this.env);getVoice();return json(ice);
      }

      if (action === "publish") {
        if (voice.published||voice.publishing) return json({ error: "Your microphone is already being published." }, 409);
        const mid = typeof body.mid === "string" ? body.mid : "";
        const description = body.sessionDescription;
        if (!mid || mid.length>128 || !description || description.type !== "offer" || typeof description.sdp !== "string" || !description.sdp) {
          return json({ error: "A valid microphone offer and media-section ID are required." }, 400);
        }
        voice.publisherMid=mid;voice.publishing=true;save(conn);
        const result = await callRealtimeSfu(
          this.env,
          "/sessions/" + encodeURIComponent(voice.publisherSessionId) + "/tracks/new",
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
        try{conn=getVoice();}
        catch(error){await Promise.allSettled([closeRealtimeTracks(this.env,voice.publisherSessionId,[mid])]);throw error;}
        conn.voice.published=true;conn.voice.publishing=false;conn.voice.publisherMid=mid;save(conn);
        return json({ sessionDescription: result.sessionDescription, tracks: result.tracks });
      }

      if (action === "participants") {
        const participants = Array.from(this.room.clients.values())
          .filter((member) => member.id !== conn.id && !member.spectator && member.voice?.published === true && member.voice.matchId===matchId)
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
          .filter((member) => member.id !== conn.id && !member.spectator && member.voice?.published === true && member.voice.matchId===matchId);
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
          "/sessions/" + encodeURIComponent(voice.subscriberSessionId) + "/tracks/new",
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
        try{conn=getVoice();}
        catch(error){await Promise.allSettled([closeRealtimeTracks(this.env,voice.subscriberSessionId,tracks.map(t=>t.mid))]);throw error;}
        conn.voice.subscriptions = Array.from(new Map([
          ...(conn.voice.subscriptions || []).map((track) => [track.playerId, track]),
          ...tracks.map((track) => [track.playerId, track]),
        ]).values());
        save(conn);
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
            "/sessions/" + encodeURIComponent(voice.subscriberSessionId) + "/tracks/close",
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
          conn=getVoice();
          conn.voice.subscriptions = (conn.voice.subscriptions || []).filter((track) =>
            !publisherIds.has(track.playerId)
          );
          save(conn);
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
          "/sessions/" + encodeURIComponent(voice.subscriberSessionId) + "/renegotiate",
          "PUT",
          { sessionDescription: description },
        );
        getVoice();return json({ ok: true });
      }
      return json({ error: "Unknown voice operation." }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Voice service request failed.";
      return json({ error: message.slice(0, 220) }, 503);
    }
  }

  async directoryFetch(request, url) {
    if(url.pathname==='/_directory/anonymous-claim'&&request.method==='POST'){
      // SQLite transaction: exactly two allocations per random room. No IP or nickname retained.
      const code=this.ctx.storage.transactionSync(()=>{
        const now=Date.now();
        const waiting=this.ctx.storage.sql.exec("SELECT code, expires FROM anonymous_wait WHERE id = ?",'pair').toArray()[0];
        if(waiting&&waiting.expires>now){
          this.ctx.storage.sql.exec("DELETE FROM anonymous_wait WHERE id = ?",'pair');return waiting.code;
        }
        const created=makeCode();
        this.ctx.storage.sql.exec("INSERT INTO anonymous_wait (id,code,expires) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET code=excluded.code,expires=excluded.expires",'pair',created,now+40000);
        return created;
      });
      return json({code});
    }
    if (url.pathname === "/_directory/list" && request.method === "GET") {
      this.ctx.storage.sql.exec("DELETE FROM room_directory WHERE updated_at < ?", Date.now() - 2 * 60 * 60 * 1000);
      const rows = this.ctx.storage.sql.exec("SELECT code, mode, game_pack AS gamePack, players, max_players AS maxPlayers, spectators, phase FROM room_directory ORDER BY updated_at DESC LIMIT 100").toArray();
      return json({ rooms: rows });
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
      this.ctx.storage.sql.exec(
        "INSERT INTO room_directory (code, mode, game_pack, players, max_players, spectators, phase, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET mode=excluded.mode, game_pack=excluded.game_pack, players=excluded.players, max_players=excluded.max_players, spectators=excluded.spectators, phase=excluded.phase, updated_at=excluded.updated_at",
        summary.code, summary.mode, summary.gamePack, summary.players, summary.maxPlayers, summary.spectators, summary.phase, Date.now(),
      );
      return json({ ok: true });
    }
    if (url.pathname === "/_directory/delete" && request.method === "POST") {
      const body = await request.json();
      this.ctx.storage.sql.exec("DELETE FROM room_directory WHERE code = ?", String(body.code || ""));
      return json({ ok: true });
    }
    return json({ error: "Not found" }, 404);
  }

  // Directory metadata is advisory, not authoritative game state. Serialize
  // sends so a slow heartbeat cannot resurrect a room after its deletion, or
  // overwrite a newer join/phase. A directory failure must not stop a fight.
  queueDirectoryWrite(operation, body) {
    const next = this.directoryTail.then(async () => {
      const directory = this.env.ROOMS.getByName("__directory__");
      const response = await directory.fetch(new Request("https://internal/_directory/" + operation, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }));
      if (!response.ok) throw new Error("Directory returned HTTP " + response.status);
    }).catch((error) => {
      console.warn("PalmStrike directory update deferred", error instanceof Error ? error.message : "Request failed");
    });
    this.directoryTail = next;
    return next;
  }

  async updateDirectory(heartbeatOnly = false) {
    if (!this.room || this.room.anonymous) return;
    const now = Date.now();
    if (heartbeatOnly && now >= this.lastDirectoryAttemptAt &&
        now - this.lastDirectoryAttemptAt < DIRECTORY_HEARTBEAT_MS) return;
    // Count attempts, not just successes: a failing directory cannot trigger
    // a new periodic request every second. Event updates still bypass the cap.
    this.lastDirectoryAttemptAt = now;
    return this.queueDirectoryWrite("upsert", JSON.stringify(roomSummary(this.room)));
  }

  async removeFromDirectory(code) {
    return this.queueDirectoryWrite("delete", JSON.stringify({ code }));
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
    const pending=this.voiceJoinPromises.get(conn.id);if(pending)pending.cancelled=true;
    const voice = conn.voice;
    if (!voice) return;
    conn.voice = null;
    try { conn.ws.serializeAttachment(serializeRoomClient(conn)); } catch { /* disconnected */ }
    // Withdraw discovery before touching the network. For live media close
    // known mids; unpublished allocations have no media to close.
    const results=await Promise.allSettled([
      closeRealtimeTracks(this.env,voice.publisherSessionId,[voice.publisherMid]),
      closeRealtimeTracks(this.env,voice.subscriberSessionId,(voice.subscriptions||[]).map(t=>t.mid)),
    ]);
    for (const result of results) {
      if (result.status === "rejected") {
        console.warn("PalmStrike voice session cleanup deferred", result.reason);
      }
    }
  }

  closeRoomVoice(room){
    return Promise.allSettled(Array.from(room.clients.values(),conn=>this.discardVoiceSessions(conn)));
  }

  async detachClient(conn) {
    const room = this.room;
    if (!room || !room.clients.has(conn.id)) return;
    // Revoke membership and stop combat synchronously before slow voice I/O.
    room.clients.delete(conn.id);
    const fighterLeft=room.fighters.delete(conn.id);
    if(room.clients.size===0){
      this.room=null;
      if(this.tickTimer!==null)clearInterval(this.tickTimer);
      this.tickTimer=null;
      await this.persistRoom();
      await Promise.all([room.anonymous?Promise.resolve():this.removeFromDirectory(room.code),this.discardVoiceSessions(conn)]);
      return;
    }
    if(room.hostId===conn.id){
      room.hostId=(Array.from(room.clients.values()).find(c=>!c.spectator) || room.clients.values().next().value)?.id || "";
    }
    let voiceCleanup=null;
    if(fighterLeft&&room.phase==="fighting"){
      returnRoomToLobby(room,"Match cancelled because a fighter left. Invite a fighter and start again.");
      if(this.tickTimer!==null)clearInterval(this.tickTimer);
      this.tickTimer=null;
      voiceCleanup=this.closeRoomVoice(room);
    }
    broadcastRoom(room);
    await this.persistRoom();
    await Promise.all([this.room===room?this.updateDirectory():Promise.resolve(),this.discardVoiceSessions(conn),voiceCleanup]);
  }

  async handleMessage(conn, raw, automatic=false) {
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
    if (msg.type === "ping") {
      conn.ws.send(JSON.stringify({ type: "pong", ts: msg.ts }));
      return;
    }
    const room = this.room;
    if (!room || !room.clients.has(conn.id)) return;

    if (msg.type === "room_config" && !room.anonymous && conn.id === room.hostId && room.phase === "lobby") {
      if (validMode(msg.mode)) {
        if(msg.mode==="1v1"&&room.fighters.size>2){
          conn.ws.send(JSON.stringify({type:"error",message:"A duel supports two fighters. Ask extra fighters to leave first."}));return;
        }
        if(msg.mode!==room.mode){
          room.mode=msg.mode;
          let index=0;for(const fighter of room.fighters.values())fighter.team=room.mode==="royale"?"ffa":index++%2===0?"red":"blue";
          assignSpawns(room);
        }
      }
      if (validPack(msg.gamePack)) room.gamePack = msg.gamePack;
      broadcastRoom(room);
      await this.persistRoom();
      await this.updateDirectory();
      return;
    }
    if (msg.type === "switch_team" && !conn.spectator && room.phase === "lobby" && room.mode === "4v4") {
      const fighter = room.fighters.get(conn.id);
      if (fighter && (msg.team === "red" || msg.team === "blue")) {
        fighter.team = msg.team;
        assignSpawns(room);
        broadcastRoom(room);
        await this.persistRoom();
      }
      return;
    }
    if(msg.type==="reopen_lobby"&&!room.anonymous&&conn.id===room.hostId&&room.phase==="ended"&&
        (msg.matchId===undefined||msg.matchId===room.matchId)){
      if(this.finishingMatch===room){
        conn.ws.send(JSON.stringify({type:"error",message:"Finishing previous match. Please retry in a moment."}));
        return;
      }
      returnRoomToLobby(room,"Room reopened. Invite new fighters before starting.");
      broadcastRoom(room);
      await this.persistRoom();
      await this.updateDirectory();
      return;
    }
    if (msg.type === "start_match" && (!room.anonymous||automatic) && conn.id === room.hostId && (room.phase === "lobby" || room.phase === "ended") &&
        (msg.matchId === undefined || msg.matchId === room.matchId)) {
      if (this.finishingMatch === room) {
        conn.ws.send(JSON.stringify({type:"error",message:"Finishing previous match. Please retry in a moment."}));
        return;
      }
      if (room.fighters.size < 2) {
        conn.ws.send(JSON.stringify({ type: "error", message: "At least two fighters must join before the match can start." }));
        return;
      }
      if (room.mode !== "royale" && (!Array.from(room.fighters.values()).some(f => f.team === "red") ||
          !Array.from(room.fighters.values()).some(f => f.team === "blue"))) {
        conn.ws.send(JSON.stringify({ type: "error", message: "Both teams need a fighter." }));
        return;
      }
      room.phase = "fighting";
      room.redScore = 0;
      room.blueScore = 0;
      room.roundNumber = 1;
      room.roundTransitionTimer = 0;
      room.roundCountdown = 3;
      room.winnerText = "";
      room.notice = "";
      room.roundTimer = room.mode === "1v1" ? 99 : 120;
      room.events = [];
      room.spells = [];
      room.matchId = crypto.randomUUID();
      room.matchStartedAt = Date.now();
      room.matchRecorded = false;
      for (const fighter of room.fighters.values()) resetFighter(fighter);
      assignSpawns(room);
      this.startSimulation();
      broadcastRoom(room);
      await this.persistRoom();
      await this.updateDirectory();
      return;
    }
    if (msg.type === "input" && !conn.spectator && room.phase === "fighting" &&
      room.roundCountdown <= 0 && room.roundTransitionTimer <= 0 &&
        (msg.matchId === undefined || msg.matchId === room.matchId) &&
        (msg.roundNumber === undefined || msg.roundNumber === room.roundNumber)) {
      const fighter = room.fighters.get(conn.id);
      if (!fighter || fighter.ko) return;
      const receivedAt = Date.now();
      expireHeldInput(fighter, receivedAt);
      fighter.lastInputAt = receivedAt;
      const moveX = typeof msg.moveX === "number" && Number.isFinite(msg.moveX) ? msg.moveX : 0;
      const moveZ = typeof msg.moveZ === "number" && Number.isFinite(msg.moveZ) ? msg.moveZ : 0;
      fighter.inputX = Math.max(-1, Math.min(1, moveX));
      fighter.inputZ = Math.max(-1, Math.min(1, moveZ));
      const nextBlock = msg.blocking === true;
      const nextGuard = msg.strongGuard === true;
      if ((nextBlock && !fighter.blocking) || (nextGuard && !fighter.strongGuard)) fighter.parryTimer = 0.24;
      fighter.blocking = nextBlock;
      fighter.strongGuard = nextGuard;
      const action = typeof msg.action === "string" ? msg.action : "none";
      if(msg.pressed===true&&action==="special"){requestFighterChi(room,fighter,receivedAt);}
      else if (msg.pressed === true && action !== "none" && action !== "block" &&
        action !== "strong_guard" && fighter.move === "none" && fighter.hitstunTimer <= 0) {
        const spec = Object.hasOwn(MOVE_SPECS, action) ? MOVE_SPECS[action] : undefined;
        if (!spec) return;
        const pack = PACK_TUNING[room.gamePack] || PACK_TUNING.hand_combat;
        fighter.move = action;
        fighter.moveTimer = 0;
        fighter.moveDur = spec.dur / pack.speed;
        fighter.hitDone = false;
        if (action === "dodge_left" || action === "dodge_right") fighter.dodgeTimer = 0.34;
      }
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
    if(room.anonymous)return true; // no persistent leaderboard identity
    const fighters = Array.from(room.fighters.values());
    if (fighters.length < 2) return false;
    let winnerTeam = "draw";
    let winnerPlayerId = "";
    if (room.mode === "royale") {
      const ranking = [...fighters].sort((a, b) => b.kills - a.kills || b.hp - a.hp);
      winnerPlayerId = ranking[0]?.playerId || "";
      winnerTeam = winnerPlayerId ? "ffa" : "draw";
    } else if (room.redScore > room.blueScore) {
      winnerTeam = "red";
    } else if (room.blueScore > room.redScore) {
      winnerTeam = "blue";
    }
    const durationSeconds = Math.max(0, Math.floor((Date.now() - (room.matchStartedAt || Date.now())) / 1000));
    const players = fighters.map((fighter) => {
      const won = room.mode === "royale"
        ? fighter.playerId === winnerPlayerId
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
    const body = JSON.stringify({matchId:room.matchId || crypto.randomUUID(),roomCode:room.code,mode:room.mode,gamePack:room.gamePack,winnerTeam,durationSeconds,players});
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await directory.fetch(new Request("https://internal/_directory/record-match", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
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
    if (room.phase !== "fighting") {
      // Stop this generation synchronously. No old tick may clear a new timer,
      // or overwrite its matchRecorded flag after an awaited directory write.
      if (this.tickTimer !== null) clearInterval(this.tickTimer);
      this.tickTimer = null;
      this.finishingMatch = room;
      const voiceCleanup=this.closeRoomVoice(room);
      try {
        if (room.phase === "ended" && !room.matchRecorded) {
          try { room.matchRecorded = await this.recordMatch(room); }
          catch (error) { console.warn("PalmStrike match history recording failed", error); }
        }
        if (this.room === room) {
          await this.persistRoom();
          if (this.room === room) await this.updateDirectory();
        }
      } finally {
        if (this.finishingMatch === room) this.finishingMatch = null;
        if (this.room === room) broadcastRoom(room);
        await voiceCleanup; // only captured old track IDs; no new match state mutation
      }
      return;
    }
    broadcastRoom(room);
    if (now - this.lastPersistAt >= 1000) {
      this.lastPersistAt = now;
      await this.persistRoom();
      // Joins/leaves/config/start/end still publish immediately. Only this
      // unchanged periodic listing refresh is throttled; recovery is not.
      await this.updateDirectory(true);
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Isolated public anonymous beta: only the required arena endpoint is exposed.
    if(env.ANONYMOUS_ONLY==='1'&&url.pathname!=='/ws/arena'){
      if(url.pathname==='/api/health')return json({ok:true,anonymous:true});
      if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/ws/'))return json({error:'Not found'},404);
      return env.ASSETS?env.ASSETS.fetch(request):json({error:'Not found'},404);
    }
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
      let action = url.searchParams.get("action");
      if(env.ANONYMOUS_ONLY==='1'&&action!=='random')return json({error:'Only random matchmaking is available.'},404);
      let code = "";
      if(action==='random'){
        if(request.headers.get('Origin')!==url.origin)return json({error:'Same-origin match request required.'},403);
        const directory=env.ROOMS.getByName('__anonymous_queue__');
        const result=await directory.fetch(new Request('https://internal/_directory/anonymous-claim',{method:'POST'}));
        if(!result.ok)return json({error:'Queue unavailable. Try again.'},503);
        code=(await result.json()).code;
        if(!/^[A-Z0-9]{6}$/.test(code))return json({error:'Queue unavailable.'},503);
        url.searchParams.set('action','anonymous');
        url.searchParams.delete('name');url.searchParams.delete('playerId');url.searchParams.delete('spectate');
      } else if (action === "create") {
        code = makeCode();
      } else if (action === "join") {
        code = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      } else {
        return json({ error: "Invalid room action." }, 400);
      }
      if (action === "join" && !/^[A-Z0-9]{6}$/.test(code)) return json({ error: "Enter a valid six-character room code." }, 400);
      url.searchParams.set("room", code);
      const target = new Request(url.toString(), request);
      return env.ROOMS.getByName(code).fetch(target);
    }
    return addCors(request, json({ error: "Not found" }, 404));
  },
};
