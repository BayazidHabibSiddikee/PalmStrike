import { test, expect } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { avatarDigest, BUNDLED_REPLAY_CAST, intersectCast, resolveReplayAvatar, validDigest } from '../src/game/replayCast.ts';
import { ReplayRecorder } from '../src/replay.ts';
import { ArenaId } from '../src/types.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
function avatar(digest?: string) {
  return { info: { digest }, disposed: 0, dispose() { this.disposed++; } };
}

test('actual bundled assets match pinned SHA-256 identities', async () => {
  for (const [digest, path] of Object.entries(BUNDLED_REPLAY_CAST)) {
    const bytes = await readFile(new URL('../public' + path, import.meta.url));
    expect(await avatarDigest(Uint8Array.from(bytes).buffer)).toBe(digest);
  }
}, 30000);
test('a procedural rig is exact without loading, while absent, malformed and URL identities are not', async () => {
  const original = avatar(A);
  const load = async () => { throw new Error('must not load'); };
  expect(await resolveReplayAvatar(null, original, load, () => true)).toEqual({avatar:null,exact:true});
  for (const wanted of [undefined,'https://example.com/avatar.vrm','__proto__','a'.repeat(63)]) {
    expect(validDigest(wanted)).toBe(false);
    expect(await resolveReplayAvatar(wanted, original, load, () => true)).toEqual({avatar:null,exact:false});
  }
  expect(original.disposed).toBe(0);
});
test('matching originals are reused, and verified different models are accepted', async () => {
  const original = avatar(A), restored = avatar(B);
  expect(await resolveReplayAvatar(A, original, async () => null, () => true)).toEqual({avatar:original,exact:true});
  expect(await resolveReplayAvatar(B, original, async () => restored, () => true)).toEqual({avatar:restored,exact:true});
  expect(original.disposed).toBe(0);
});
test('wrong bytes, missing model and failures are visible fallbacks', async () => {
  const original = avatar(A), wrong = avatar(A);
  expect(await resolveReplayAvatar(B, original, async () => wrong, () => true)).toEqual({avatar:null,exact:false});
  expect(wrong.disposed).toBe(1);
  expect(await resolveReplayAvatar(B, original, async () => null, () => true)).toEqual({avatar:null,exact:false});
  expect(await resolveReplayAvatar(B, original, async () => {throw Error('offline')}, () => true)).toEqual({avatar:null,exact:false});
  expect(original.disposed).toBe(0);
});
test('exit during loading disposes late result without touching studio original', async () => {
  const original = avatar(A), late = avatar(B);
  let active = true;
  let finish!: (value: typeof late) => void;
  const pending = resolveReplayAvatar(B, original, () => new Promise(resolve => finish=resolve), () => active);
  active = false;
  finish(late);
  expect(await pending).toEqual({avatar:null,exact:false});
  expect(late.disposed).toBe(1);
  expect(original.disposed).toBe(0);
});
test('a mid-match change permanently invalidates only that slot; no later false exact match', () => {
  let cast = intersectCast({p1:A,p2:null},{p1:B,p2:null});
  expect(cast).toEqual({p1:undefined,p2:null});
  cast = intersectCast(cast,{p1:A,p2:null});
  expect(cast).toEqual({p1:undefined,p2:null});
});
test('the real recorder snapshots identity and survives JSON reload; changed cast degrades only that slot', () => {
  const recorder = new ReplayRecorder();
  const cast = {p1:A,p2:B};
  recorder.start({arenaId:ArenaId.TRAINING_VILLAGE,mode:'solo',difficulty:'normal',styleId:'balanced' as any,gamePack:'hand_combat',playerName:'P1',playerGi:0,playerWrap:0,opponentName:'P2',cast});
  cast.p1=B; // caller must not mutate the recorded snapshot
  recorder.observeCast({p1:A,p2:B});
  recorder.observeCast({p1:A,p2:null});
  const f = {x:0,z:0,yaw:0,hp:100,maxHp:100,chi:0,guard:100,anim:'idle' as const,animP:0,speed:0,rounds:0};
  for(let i=0;i<12;i++) recorder.recordStep(.05,{round:1,roundTimer:30,banner:'',combo:0,enemyCombo:0,camZoom:0,shake:0,p1:f,p2:f},true);
  const replay = recorder.finalize({victory:true,playerRounds:2,enemyRounds:0,score:100,hitsLanded:1,hitsBlocked:0,finalP1HpPct:1})!;
  expect(replay.cast).toEqual({p1:A,p2:undefined});
  expect(JSON.parse(JSON.stringify(replay)).cast).toEqual({p1:A});
});
