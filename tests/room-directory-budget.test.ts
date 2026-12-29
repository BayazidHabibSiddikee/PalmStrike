import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';

// Execute the actual Worker class against local SQLite, a deterministic clock,
// and an in-memory Durable Object stub. No Cloudflare traffic or deployment.
const source = await Bun.file(new URL('../cloudflare/worker.js', import.meta.url)).text();
const body = source.slice(source.indexOf('const CODE_CHARS'),source.indexOf('function addCors'))
  .replace('export class RoomHub', 'class RoomHub');
function harness() {
  let now = 1_000_000;
  const make = new Function('DurableObject','Date','setInterval','clearInterval', body +
    '; return {RoomHub,makeRoom,makeFighter,assignSpawns,serializeRoom};');
  const {RoomHub,makeRoom,makeFighter,assignSpawns,serializeRoom} =
    make(class {}, {now: () => now}, () => 1, () => {});
  const dbs: Database[] = [];
  const requests: {operation:string; payload:any; at:number}[] = [];
  let transportHook: ((request: Request) => Promise<Response>) | null = null;
  const env = {ROOMS:{getByName: () => ({fetch: async (request: Request) => {
    const payload = await request.clone().json();
    requests.push({operation:new URL(request.url).pathname.split('/').pop()!,payload,at:now});
    return transportHook ? transportHook(request) : directory.directoryFetch(request,new URL(request.url));
  }})}};
  function context() {
    const db = new Database(':memory:'); dbs.push(db);
    let writes=0;
    const ctx = {
      storage: {
        sql: {exec: (query:string,...args:any[]) => {
          if (query.startsWith('INSERT INTO room_state')) writes++;
          // Worker exec is eager; execute the statement once and expose its rows.
          const statement = db.query(query);
          const rows = /^(SELECT|INSERT OR IGNORE.*RETURNING)/i.test(query)
            ? statement.all(...args) : (statement.run(...args), []);
          return {toArray: () => rows};
        }},
        transactionSync: (fn:()=>unknown)=>db.transaction(fn)(),
      },
      blockConcurrencyWhile: (fn:()=>unknown)=>Promise.resolve(fn()),
      getWebSockets: ()=>[],
    };
    return {ctx, db, writes:()=>writes};
  }
  const dirCtx=context(); const directory=new RoomHub(dirCtx.ctx,env);
  function hub(code='LOCAL1') {
    const store=context(), h=new RoomHub(store.ctx,env);
    const messages:string[]=[];
    const p1={id:'p1',playerId:'p1',name:'One',styleId:'boxing',spectator:false,ws:{readyState:1,send:(s:string)=>messages.push(s),serializeAttachment:()=>{}}};
    const p2={id:'p2',playerId:'p2',name:'Two',styleId:'boxing',spectator:false,ws:{readyState:1,send:()=>{},serializeAttachment:()=>{}}};
    h.room=makeRoom(code,'4v4','hand_combat',p1.id);
    h.room.clients.set(p1.id,p1);h.room.clients.set(p2.id,p2);
    h.room.fighters.set(p1.id,makeFighter(p1,'red'));h.room.fighters.set(p2.id,makeFighter(p2,'blue'));
    assignSpawns(h.room);
    return {h,store,messages,p1,p2};
  }
  return {hub, directory, dirCtx, serializeRoom, requests,
    advance:(ms:number)=>{now+=ms;}, now:()=>now,
    setHook:(fn:typeof transportHook)=>{transportHook=fn;},
    close:()=>dbs.forEach(db=>db.close()),
  };
}

test('120 seconds: actual Worker ticks, recovery writes and snapshots are unchanged; 120 periodic upserts become 4',async()=>{
  const x=harness();
  try {
    const a=x.hub('LOCAL1'), b=x.hub('LOCAL1');
    const normal=b.h.updateDirectory.bind(b.h);
    // The previous periodic path called updateDirectory without throttling.
    b.h.updateDirectory=()=>normal(false);
    for (const {h} of [a,b]) {
      h.room.phase='fighting';h.room.roundTimer=150;
      h.startSimulation();await h.updateDirectory();
    }
    let optimized=0, baseline=0;
    for(let i=0;i<2400;i++){
      x.advance(50);
      // Same virtual combat input in both rooms, plus motion and guard.
      const input = i===20 ? {type:'input',action:'left_punch',pressed:true}
        : i===40 ? {type:'input',action:'right_punch',pressed:true}
          : i===80 ? {type:'input',moveX:.3,blocking:true}
            : i===140 ? {type:'input',moveX:0,blocking:false} : null;
      if(input) for(const item of [a,b]) await item.h.handleMessage(item.p1,JSON.stringify(input));
      const before=x.requests.length;
      await a.h.simulationTick();optimized+=x.requests.length-before;
      const middle=x.requests.length;
      await b.h.simulationTick();baseline+=x.requests.length-middle;
    }
    expect(optimized).toBe(4);expect(baseline).toBe(120);
    expect(a.store.writes()).toBe(120);expect(b.store.writes()).toBe(120);
    expect(a.messages.length).toBe(2400);expect(a.messages).toEqual(b.messages);
    expect(a.h.room.fighters.get('p2').hp).toBeLessThan(100);
    expect(x.serializeRoom(a.h.room)).toEqual(x.serializeRoom(b.h.room));
    const saved=a.store.db.query("SELECT data FROM room_state WHERE id='room'").get() as {data:string};
    expect(JSON.parse(saved.data)).toEqual(x.serializeRoom(a.h.room));
  } finally{x.close();}
});

test('event changes publish immediately; heartbeat refreshes list, preserves ordering and expiry', async()=>{
  const x=harness();
  try {
    const a=x.hub('LOCAL1'), b=x.hub('LOCAL2');
    const list=async()=> (await (await x.directory.directoryFetch(new Request('https://internal/_directory/list'),
      new URL('https://internal/_directory/list'))).json() as any).rooms;
    await a.h.updateDirectory();x.advance(1);await b.h.updateDirectory();
    expect((await list()).map((r:any)=>r.code)).toEqual(['LOCAL2','LOCAL1']);
    x.advance(1000);
    await a.h.handleMessage(a.p1,JSON.stringify({type:'room_config',mode:'1v1',gamePack:'sorcery_clash'}));
    expect((await list())[0]).toMatchObject({code:'LOCAL1',mode:'1v1',gamePack:'sorcery_clash',phase:'lobby'});
    await a.h.handleMessage(a.p1,JSON.stringify({type:'switch_team',team:'red'}));
    await a.h.handleMessage(a.p2,JSON.stringify({type:'switch_team',team:'blue'}));
    await a.h.handleMessage(a.p1,JSON.stringify({type:'start_match'}));
    expect((await list())[0]).toMatchObject({code:'LOCAL1',phase:'fighting'});
    const before=x.requests.length;
    x.advance(29_999);await a.h.updateDirectory(true);expect(x.requests.length).toBe(before);
    x.advance(1);await a.h.updateDirectory(true);expect(x.requests.length).toBe(before+1);
    // Join path uses the same immediate publication; verify the real spectator count.
    const spectator={id:'s',spectator:true,ws:{readyState:1,send:()=>{},serializeAttachment:()=>{}}};
    a.h.room.clients.set('s',spectator);await a.h.updateDirectory();
    expect((await list())[0].spectators).toBe(1);
    await a.h.detachClient(spectator);expect((await list())[0].spectators).toBe(0);
    // Terminal listener matches how a real round ends; use a controlled score.
    a.h.room.roundCountdown=0;a.h.room.roundTransitionTimer=.05;a.h.room.redScore=2;a.h.room.blueScore=0;
    a.h.recordMatch=async()=>true;
    x.advance(50);await a.h.simulationTick();
    expect((await list())[0].phase).toBe('ended');
    // A last disconnect stops the timer and removes the listing immediately.
    await a.h.detachClient(a.p1);
    expect((await list()).find((r:any)=>r.code==='LOCAL1').players).toBe(1);
    await a.h.detachClient(a.p2);
    expect(a.h.room).toBeNull();expect(a.h.tickTimer).toBeNull();
    expect((await list()).map((r:any)=>r.code)).toEqual(['LOCAL2']);
    // Stale room entries age out at two hours with the original policy.
    x.advance(2*60*60*1000+1);expect(await list()).toEqual([]);
  }finally{x.close();}
});

test('directory writes remain ordered under delay, failure is contained, deletion cannot resurrect room', async()=>{
  const x=harness();
  try {
    const a=x.hub();
    const apply=(r:Request)=>x.directory.directoryFetch(r,new URL(r.url));
    let unblock!:()=>void;
    let started!:()=>void;
    const gate=new Promise<void>(resolve=>{unblock=resolve;});
    const first=new Promise<void>(resolve=>{started=resolve;});
    let calls=0;
    x.setHook(async r=>{if(++calls===1){started();await gate;}return apply(r);});
    const initial=a.h.updateDirectory();
    await first;
    a.h.room.phase='fighting';const changed=a.h.updateDirectory();
    const removed=a.h.removeFromDirectory('LOCAL1');
    expect(x.requests.length).toBe(1);
    unblock();await Promise.all([initial,changed,removed]);
    expect(x.requests.map(r=>r.operation)).toEqual(['upsert','upsert','delete']);
    expect(x.dirCtx.db.query('SELECT code FROM room_directory').all()).toEqual([]);
    x.setHook(async()=>new Response('outage',{status:503}));
    await a.h.updateDirectory();const failures=x.requests.length;
    for(let i=0;i<29;i++){x.advance(1000);await a.h.updateDirectory(true);}
    expect(x.requests.length).toBe(failures);
    x.setHook(apply);x.advance(1000);await a.h.updateDirectory(true);
    expect(x.requests.length).toBe(failures+1);
    expect(x.dirCtx.db.query('SELECT phase FROM room_directory').get()).toEqual({phase:'fighting'});
  }finally{x.close();}
});

test('same-room Worker rematch preserves IDs and refuses stale packets while recording previous match', async()=>{
  const x=harness();
  try {
    const {h,p1,p2,messages}=x.hub();
    // Valid stable player identities for real local SQLite history assertions.
    for(const p of [p1,p2]){
      p.playerId=crypto.randomUUID();h.room.fighters.get(p.id).playerId=p.playerId;
    }
    h.room.mode='1v1';h.room.gamePack='sorcery_clash';
    const send=(p:any,m:any)=>h.handleMessage(p,JSON.stringify(m));
    await send(p1,{type:'start_match',matchId:''});
    const old=h.room.matchId;expect(old).toBeTruthy();
    const a=h.room.fighters.get(p1.id),b=h.room.fighters.get(p2.id);
    h.room.nextEventId=19;h.room.nextSpellId=7;
    Object.assign(a,{hp:38,chi:99,guard:45,move:'heavy_strike',inputX:1,inputZ:1,vx:2,vz:1,kills:2});
    Object.assign(b,{hp:0,ko:true,deaths:2});
    Object.assign(h.room,{roundCountdown:0,roundTransitionTimer:.05,redScore:2,blueScore:0,roundNumber:2});
    h.room.events=[{id:18,kind:'ko',ttl:1.5}];
    let release!:()=>void, entered!:()=>void;
    const waiting=new Promise<void>(resolve=>{entered=resolve;});
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const apply=(r:Request)=>x.directory.directoryFetch(r,new URL(r.url));
    x.setHook(async r=>{if(new URL(r.url).pathname.endsWith('record-match')){entered();await gate;}return apply(r);});
    x.advance(50);
    const finishing=h.simulationTick();await waiting;
    expect(h.room.phase).toBe('ended');expect(h.tickTimer).toBeNull();
    await send(p1,{type:'start_match',matchId:old});
    expect(h.room.matchId).toBe(old);expect(h.room.phase).toBe('ended');
    expect(JSON.parse(messages.at(-1)!).message).toContain('Finishing previous match');
    // A late timer invocation must not report or clear any future match.
    await h.simulationTick();release();await finishing;
    expect(h.room.matchRecorded).toBe(true);
    expect(x.dirCtx.db.query('SELECT match_id FROM ps_match_history').all()).toEqual([{match_id:old}]);
    await send(p2,{type:'start_match',matchId:old});expect(h.room.phase).toBe('ended');
    await send(p1,{type:'start_match',matchId:old});
    const fresh=h.room.matchId;
    expect(fresh).not.toBe(old);expect(h.room.phase).toBe('fighting');expect(h.tickTimer).not.toBeNull();
    expect(h.room).toMatchObject({roundNumber:1,redScore:0,blueScore:0,roundTimer:99,roundCountdown:3,winnerText:'',matchRecorded:false,nextEventId:19,nextSpellId:7,events:[],spells:[]});
    for(const f of [a,b])expect(f).toMatchObject({hp:100,chi:30,guard:0,move:'none',inputX:0,inputZ:0,vx:0,vz:0,kills:0,deaths:0,ko:false});
    await send(p1,{type:'start_match',matchId:old});expect(h.room.matchId).toBe(fresh);
    h.room.roundCountdown=0;
    const action={type:'input',action:'heavy_strike',pressed:true,moveX:1,moveZ:1,blocking:true};
    await send(p1,{...action,matchId:old,roundNumber:1});
    await send(p1,{...action,matchId:fresh,roundNumber:2});
    expect(a).toMatchObject({move:'none',inputX:0,inputZ:0,blocking:false});
    await send(p1,{...action,matchId:fresh,roundNumber:1});expect(a.move).toBe('heavy_strike');
    // Complete a second match and ensure the previous result was not attributed to it.
    x.setHook(apply);Object.assign(h.room,{roundTransitionTimer:.05,redScore:0,blueScore:2,roundNumber:2});
    x.advance(50);await h.simulationTick();
    expect(x.dirCtx.db.query('SELECT match_id,winner_team FROM ps_match_history ORDER BY ended_at').all()).toEqual([{match_id:old,winner_team:'red'},{match_id:fresh,winner_team:'blue'}]);
    expect(x.dirCtx.db.query('SELECT matches,wins,losses FROM ps_player_stats').all()).toEqual([{matches:2,wins:1,losses:1},{matches:2,wins:1,losses:1}]);
    // An old host command cannot restart the newly ended match.
    await send(p1,{type:'start_match',matchId:old});expect(h.room.phase).toBe('ended');
    await send(p2,{type:'reopen_lobby',matchId:fresh});expect(h.room.phase).toBe('ended');
    await send(p1,{type:'reopen_lobby',matchId:fresh});
    expect(h.room.phase).toBe('lobby');expect(h.room.notice).toContain('Room reopened');
    expect(h.room.matchId).not.toBe(fresh);
    expect(h.room).toMatchObject({redScore:0,blueScore:0,nextEventId:19,nextSpellId:7});
    expect(x.dirCtx.db.query('SELECT COUNT(*) as n FROM ps_match_history').get()).toEqual({n:2});
  } finally{x.close();}
});

test('actual Worker departure cancels before slow voice cleanup and never awards a result',async()=>{
  const x=harness();
  try {
    const {h,p1,p2,messages}=x.hub();
    const watcher={id:'s',spectator:true,ws:{readyState:1,send:()=>{},serializeAttachment:()=>{}}};
    h.room.clients.set('s',watcher);
    await h.handleMessage(p1,JSON.stringify({type:'start_match',matchId:''}));
    const old=h.room.matchId;
    await h.detachClient(watcher);expect(h.room.phase).toBe('fighting');expect(h.room.matchId).toBe(old);
    // Put an earlier spectator before the surviving fighter in insertion order.
    h.room.clients=new Map([[p1.id,p1],[watcher.id,watcher],[p2.id,p2]]);
    h.room.fighters.get(p2.id).hp=30;h.room.roundCountdown=0;h.room.redScore=1;
    h.room.spells=[{id:5,ownerId:p1.id,targetId:p2.id}];
    let release!:()=>void,started!:()=>void;
    const entered=new Promise<void>(r=>{started=r;});
    const gate=new Promise<void>(r=>{release=r;});
    h.discardVoiceSessions=async()=>{started();await gate;};
    const leaving=h.detachClient(p1);await entered;
    expect(h.room).toMatchObject({phase:'lobby',hostId:p2.id,roundCountdown:0,redScore:0,blueScore:0,winnerText:'',spells:[],events:[]});
    expect(h.room.notice).toContain('cancelled');expect(h.room.matchId).not.toBe(old);expect(h.tickTimer).toBeNull();
    expect(h.room.fighters.get(p2.id)).toMatchObject({hp:100,chi:30,ko:false,move:'none'});
    await h.simulationTick();expect(x.dirCtx.db.query('SELECT COUNT(*) as n FROM ps_match_history').get()).toEqual({n:0});
    release();await leaving;
    expect(x.dirCtx.db.query('SELECT phase,players,spectators FROM room_directory').get()).toEqual({phase:'lobby',players:1,spectators:1});
  }finally{x.close();}
});

test('Worker restore prunes missing persisted fighters and does not write on unchanged wake',async()=>{
  const x=harness();
  try {
    const {h,p1,p2,store}=x.hub();
    h.room.phase='fighting';h.room.matchId='old';h.room.roundCountdown=0;
    h.room.fighters.get(p2.id).hp=1;
    // Simulated eviction lost the in-memory connection map, but persisted fighters still exist.
    h.room.clients=new Map();
    const ws={readyState:1,deserializeAttachment:()=>({...p2,ws:undefined}),send:()=>{},serializeAttachment:()=>{}};
    h.ctx.getWebSockets=()=>[ws];
    await h.restoreLiveConnections();
    expect(h.room.phase).toBe('lobby');expect(h.room.fighters.size).toBe(1);expect(h.room.hostId).toBe(p2.id);
    expect(h.room.fighters.get(p2.id).hp).toBe(100);expect(h.room.notice).toContain('cancelled');
    const writes=store.writes(),requests=x.requests.length;
    h.room.clients=new Map(); // same live fighter after a normal lobby hibernation
    await h.restoreLiveConnections();
    expect(store.writes()).toBe(writes);expect(x.requests.length).toBe(requests);
    expect(x.dirCtx.db.query('SELECT COUNT(*) as n FROM ps_match_history').get()).toEqual({n:0});
  }finally{x.close();}
});

test('actual RoomHub input lease expires on wall clock even when simulation ticks are delayed; no extra storage writes',async()=>{
 const x=harness();
 try{
  const {h,p1,messages,store}=x.hub();
  h.room.phase='fighting';h.room.roundCountdown=0;h.room.roundTimer=120;h.startSimulation();
  const a=h.room.fighters.get(p1.id);
  const send=(data:any)=>h.handleMessage(p1,JSON.stringify({type:'input',matchId:h.room.matchId,roundNumber:h.room.roundNumber,...data}));
  await send({moveX:1,moveZ:0,blocking:true,strongGuard:true});
  expect(a.lastInputAt).toBe(x.now());
  const writes=store.writes();
  x.advance(450);await h.simulationTick();
  expect(a.blocking).toBe(true);expect(a.strongGuard).toBe(true);
  const pos=[a.x,a.z],clock=h.room.roundTimer;
  x.advance(50);await h.simulationTick();
  expect([a.x,a.z]).toEqual(pos);
  expect([a.inputX,a.inputZ,a.blocking,a.strongGuard,a.lastInputAt]).toEqual([0,0,false,false,0]);
  expect(h.room.roundTimer).toBeLessThan(clock);
  expect(JSON.parse(messages.at(-1)!).fighters.find((f:any)=>f.id===p1.id).blocking).toBe(false);
  expect(store.writes()).toBe(writes);
  await send({moveX:-1,blocking:true});
  x.advance(50);await h.simulationTick();
  expect(a.blocking).toBe(true);expect(a.inputX).toBe(-1);expect(a.x).not.toBe(pos[0]);
 }finally{x.close();}
});

test('anonymous queue atomically pairs two reservations, expires stale rooms, never publishes identities',async()=>{
  const x=harness();
  try{
    const claim=async()=>{const q=new Request('https://internal/_directory/anonymous-claim',{method:'POST'});const r=await x.directory.directoryFetch(q,new URL(q.url));return (await r.json()).code;};
    const results=await Promise.all([claim(),claim(),claim(),claim()]);
    expect(results[0]).toBe(results[1]);expect(results[2]).toBe(results[3]);expect(results[0]).not.toBe(results[2]);
    const stale=await claim();x.advance(41000);expect(await claim()).not.toBe(stale);
    const a=x.hub('ANON01');a.h.room.anonymous=true;a.h.room.mode='1v1';
    await a.h.updateDirectory();expect(x.requests.length).toBe(0);
    await a.h.recordMatch(a.h.room);expect(x.requests.length).toBe(0);
    expect(x.serializeRoom(a.h.room).anonymous).toBe(true);
    await a.h.handleMessage(a.p1,JSON.stringify({type:'start_match'}));expect(a.h.room.phase).toBe('lobby');
    await a.h.handleMessage(a.p1,JSON.stringify({type:'start_match'}),true);expect(a.h.room.phase).toBe('fighting');
    const snapshot=JSON.parse(a.messages.at(-1)!);expect(snapshot.anonymous).toBe(true);expect(snapshot.voiceLifecycleVersion).toBe(0);expect(snapshot.roundCountdown).toBe(3);
  }finally{x.close();}
});
