const {Miniflare}=require(process.env.MINIFLARE_MODULE||'miniflare');
const WebSocket=require(process.env.WS_MODULE||'ws');
const assert=require('node:assert/strict'),fs=require('node:fs/promises');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const mf=new Miniflare({modules:true,scriptPath:process.env.WORKER_PATH||'source/cloudflare/worker.js',compatibilityDate:'2026-07-30',durableObjects:{ROOMS:{className:'RoomHub',useSQLite:true}},bindings:{ANONYMOUS_ONLY:'1'},serviceBindings:{ASSETS:async()=>new Response('not needed')},port:4194,host:'127.0.0.1'});
 let a,b;try{
 await mf.ready;
 const {compactChi}=await import('../../web/anonymous-room.mjs');
 const open=()=>{const ws=new WebSocket('ws://127.0.0.1:4194/ws/arena?action=random&mode=1v1&gamePack=hand_combat&styleId=boxing',{origin:'http://127.0.0.1:4194'});const p={ws,seq:0,history:[]};ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.type==='joined')p.id=m.selfId;if(m.type==='room_state'){p.last=m;p.history.push(m)}});return p};
 const wait=async(fn,ms=12000)=>{const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await sleep(20)}throw Error('timeout')};
 a=open();await wait(()=>a.id&&a.last);b=open();await wait(()=>a.last?.phase==='fighting'&&a.last.roundCountdown===0&&b.last?.phase==='fighting'&&b.last.roundCountdown===0);
 const fighter=(p,id=p.id)=>p.last.fighters.find(f=>f.id===id);
 const send=(p,action='none',blocking=false,pressed=action!=='none')=>p.ws.send(JSON.stringify({type:'input',seq:++p.seq,matchId:p.last.matchId,roundNumber:p.last.roundNumber,moveX:0,moveZ:0,action,pressed,blocking,strongGuard:false}));
 assert.equal(fighter(a).chi,30);
 // Real parries earn Chi without killing the target. No state or HP injection.
 for(let n=0;n<7&&fighter(a).chi<100;n++){
  send(a,'block',true);send(b,'right_punch');
  await sleep(120);send(a,'none',true,false);await sleep(150);send(a,'none',false,false);
  await sleep(650);console.log('parry attempt',n+1,fighter(a).chi,fighter(a).hp);
 }
 assert.equal(fighter(a).chi,100);assert.equal(fighter(b).hp,100);
 send(a,'special');await wait(()=>fighter(b).hp===70&&fighter(a).chi===50);
 assert.equal(fighter(a).chiReserve,true);
 await sleep(900);send(a,'special');await wait(()=>fighter(b).hp===55&&fighter(a).chi===0);
 assert.equal(fighter(a).chiReserve,false);
 await sleep(850);send(a,'special');await sleep(700);assert.equal(fighter(b).hp,55);
 const result={castDamage:[30,15],thirdRejected:true,serverHP:fighter(b).hp,serverChi:fighter(a).chi,views:[]};
 for(const p of [a,b]){
  const other=p===a?b:a;
  const packed=p.history.map(m=>compactChi(m,{id:p.id},{id:other.id}));
  const casts=new Set(packed.flatMap(m=>m.spells.map(s=>s[0])));
  const impacts=new Map(packed.flatMap(m=>m.events.map(e=>[e[0],e[5]])));
  assert.equal(casts.size,2);assert.deepEqual([...impacts.values()],[30,15]);result.views.push({casts:[...casts],impacts:[...impacts.values()]});
 }
 // Export only the bounded presentation packets from genuine server state;
 // no raw player IDs or webcam data are retained.
 const pack=f=>[f.x,f.z,f.yaw,f.hp,f.chi,f.chiReserve===true,f.move,f.moveProgress,f.blocking===true||f.strongGuard===true,f.hitstun===true,f.ko===true];
 const snapshots=a.history.filter(m=>m.phase==='fighting'&&m.roundCountdown===0&&m.fighters.length===2).map(m=>({v:1,kind:'state',match:'recorded-test',phase:m.phase,arena:m.arenaId,round:m.roundNumber,countdown:m.roundCountdown,transition:m.roundTransitionTimer,a:pack(m.fighters.find(f=>f.id===a.id)),b:pack(m.fighters.find(f=>f.id===b.id)),...compactChi(m,{id:a.id},{id:b.id})}));
 const candidate=[snapshots[0],snapshots.find(m=>m.a[4]===100),snapshots.find(m=>m.spells.some(s=>s[0]===1)),snapshots.find(m=>m.b[3]===70),snapshots.find(m=>m.spells.some(s=>s[0]===2)),snapshots.find(m=>m.b[3]===55)];
 assert(candidate.every(Boolean));await fs.writeFile(process.env.RESULT.replace(/\.json$/, '-replay.json'),JSON.stringify(candidate,null,2));
 console.log('ACTUAL WORKER CHI PASS' ,JSON.stringify(result));await fs.writeFile(process.env.RESULT,JSON.stringify(result,null,2));
 }finally{a?.ws.close();b?.ws.close();await mf.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
