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
