// Two separate browsers, each running the real app, its own camera track and
// pinned MediaPipe detector. Synthetic camera images only; no injected game
// controls, fake landmark results, protocol-only opponent or remote services.
const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,label,timeout=40000){
 const until=Date.now()+timeout;while(Date.now()<until){const v=await fn();if(v)return v;await sleep(80);}
 throw Error('Timed out: '+label);
}
const attack=m=>m.pressed&&['left_punch','right_punch','heavy_strike'].includes(m.action);
async function run(){
 const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
 const origin=new URL(base).origin;
 assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname),'Local-only test');
 const fixture=process.env.PALMSTRIKE_HAND_FIXTURE;
 assert.ok(fixture,'Set PALMSTRIKE_HAND_FIXTURE');
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),
   '5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291');
 const args=process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
 const clients=[];
 async function create(label){
   const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args,headless:true});
   const c={label,browser,inputs:[],events:[],state:null,selfId:null,errors:[],requests:[],external:[]};clients.push(c);
   const page=c.page=await browser.newPage({viewport:{width:740,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
   page.setDefaultTimeout(75000);
   page.on('pageerror',e=>c.errors.push(e.message));
   page.on('websocket',socket=>{
     if(!socket.url().includes('/ws/arena'))return;
     socket.on('framesent',frame=>{try{const m=JSON.parse(frame.payload);if(m.type==='input')c.inputs.push({time:Date.now(),...m});}catch{}});
     socket.on('framereceived',frame=>{try{const m=JSON.parse(frame.payload);
       if(m.type==='joined')c.selfId=m.selfId;
       if(m.type==='room_state'){c.state=m;c.events.push(...(m.events||[]));}
     }catch{}});
   });
   await page.route('**/*',route=>{
     const url=new URL(route.request().url());
     if(url.href===origin+'/__hand-fixture.jpg')return route.fulfill({path:fixture,contentType:'image/jpeg'});
     if(url.pathname.startsWith('/vrm/'))c.requests.push(url.pathname);
     if(url.protocol.startsWith('http')&&url.origin!==origin){c.external.push(url.href);return route.abort('blockedbyclient');}
     return route.continue();
   });
   await page.addInitScript(label=>{
     localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true,selectedArena:'training_village'}));
     window.cameraFixture={mode:'blank',requests:0,tracks:[],positive:0,maxHands:0,ages:[],cspViolations:[]};
     document.addEventListener('securitypolicyviolation',ev=>window.cameraFixture.cspViolations.push({blocked:ev.blockedURI,directive:ev.violatedDirective}));
     const OriginalWorker=window.Worker;
     window.Worker=class extends OriginalWorker{
       constructor(url,opts){super(url,opts);if(String(url).includes('handTracking.worker')){
         this.frames=new Map();this.addEventListener('message',e=>{if(e.data?.kind==='result'){
           const when=this.frames.get(e.data.id);this.frames.delete(e.data.id);
           const n=e.data.landmarks?.length||0;
           if(n){window.cameraFixture.positive++;window.cameraFixture.maxHands=Math.max(window.cameraFixture.maxHands,n);window.cameraFixture.ages.push(performance.now()-when);}
         }});
       }}
       postMessage(data,...args){if(this.frames&&data?.kind==='frame')this.frames.set(data.id,data.timestamp);return super.postMessage(data,...args);}
     };
     navigator.mediaDevices.getUserMedia=async opts=>{
       if(opts.audio!==false)throw Error('unexpected microphone request');
       window.cameraFixture.requests++;
       const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
       const ctx=canvas.getContext('2d'),img=new Image();img.src='/__hand-fixture.jpg';await img.decode();
       let frame=0,prior='',start=performance.now();
       const draw=()=>{
         const mode=window.cameraFixture.mode;
         if(mode!==prior){prior=mode;start=performance.now();}
         const t=(performance.now()-start)/1000, phase=label==='guest'?.33:0;
         ctx.fillStyle='#777';ctx.fillRect(0,0,320,240);
         if(mode==='single'||mode==='punch'){
           const swing=mode==='punch'?Math.sin((t+phase)*2*Math.PI*1.45):0;
           const scale=mode==='punch'?1+.13*Math.sin((t+phase)*2*Math.PI*1.8):1;
           const h=(mode==='single'?240:178)*scale,w=h*img.width/img.height;
           ctx.drawImage(img,160-w/2+swing*55,120-h/2,w,h);
         }else if(mode==='two'){
           const w=125,h=w*img.height/img.height;
           ctx.drawImage(img,8,3,w,h);ctx.save();ctx.translate(320,0);ctx.scale(-1,1);ctx.drawImage(img,8,3,w,h);ctx.restore();
         }
         ctx.fillStyle=frame++%2?'#777':'#888';ctx.fillRect(0,0,2,2);
       };
       draw();const stream=canvas.captureStream(18),track=stream.getVideoTracks()[0];window.cameraFixture.tracks.push(track);
       const tick=setInterval(()=>{if(track.readyState==='ended')clearInterval(tick);else draw();},56);
       return stream;
     };
   },label);
   await page.goto((()=>{const url=new URL(base);url.searchParams.set('tracking','worker');return url.href;})(),{waitUntil:'domcontentloaded'});
   await page.locator('#ps-boot').waitFor({state:'detached',timeout:90000});
   assert.equal(await page.evaluate(()=>document.visibilityState),'visible');
   // Verify the actual avatars loaded, not simply fallback bodies.
   if(process.env.PALMSTRIKE_REHEARSAL==='1'){
     await page.locator('#ps-tab-loadout').tap();await page.locator('#ps-open-vrm').tap();
     await page.waitForFunction(()=>document.querySelector('#ps-vrm-p1-name')?.textContent==='Ronin Zero'&&document.querySelector('#ps-vrm-p2-name')?.textContent==='Arcane Shade',null,{timeout:90000});
     await page.locator('#ps-vrm-close').tap();
   }
   await page.locator('#ps-title-cam').tap();
   await page.waitForFunction(()=>document.querySelector('#ps-title-cam')?.getAttribute('aria-pressed')==='true',null,{timeout:90000});
   await page.locator('#ps-tab-online').tap();await page.locator('#ps-open-online').tap();
   console.log(label,'independent blank camera initialized');
   return c;
 }
 const mode=(c,m)=>c.page.evaluate(m=>window.cameraFixture.mode=m,m);
 const ready=c=>c.page.waitForFunction(()=>document.querySelector('#ps-lobby-camera-ready')?.dataset.ready==='true',null,{timeout:60000});
 try{
   const host=await create('host');
   await host.page.locator('[data-srv-mode="1v1"]').tap();
   await host.page.locator('#ps-srv-pack').selectOption('hand_combat');
   await host.page.locator('#ps-srv-create').tap();
   await host.page.waitForFunction(()=>document.querySelector('#ps-lobby-camera-ready')?.textContent.includes('Show a hand'),null,{timeout:60000});
   assert.equal((await (await fetch(origin+'/api/rooms')).json()).rooms.length,0);
   await mode(host,'single');await ready(host);
   await host.page.locator('#ps-srv-active').waitFor({timeout:45000});
   const code=(await host.page.locator('#ps-srv-code').innerText()).trim();
   assert.match(code,/^[A-Z0-9]{6}$/);
   const guest=await create('guest');
   await guest.page.locator('#ps-srv-join-code').fill(code);
   await guest.page.locator('#ps-srv-join').tap();
   await guest.page.waitForFunction(()=>document.querySelector('#ps-lobby-camera-ready')?.textContent.includes('Show a hand'),null,{timeout:60000});
   assert.equal(host.state.fighters.length,1,'Blank guest must not enter fighter roster');
   assert.equal(guest.selfId,null);
   await mode(guest,'single');await ready(guest);
   await guest.page.locator('#ps-srv-active').waitFor({timeout:45000});
   await waitFor(()=>host.state?.fighters.length===2&&guest.state?.fighters.length===2&&host.selfId&&guest.selfId,'both camera clients join');
   assert.notEqual(host.selfId,guest.selfId);
   assert.equal(host.state.matchId,guest.state.matchId);
   console.log('Both actual camera clients passed independent readiness and joined',code);
   await ready(host);
   await host.page.locator('#ps-srv-start').tap();
   await waitFor(()=>host.state?.phase==='fighting'&&guest.state?.phase==='fighting'&&host.state.roundCountdown>0&&guest.state.roundCountdown>0,'both countdown');
   const start=Date.now();
   await Promise.all(clients.map(c=>c.page.setViewportSize({width:480,height:270})));
   await Promise.all(clients.map(c=>mode(c,'punch')));
   await waitFor(()=>host.state.roundCountdown===0&&guest.state.roundCountdown===0,'both countdown complete',30000);
   assert.ok(Date.now()-start>=2300);
   for(const c of clients){
     assert.ok(c.state.fighters.every(f=>f.hp===100),'No early damage');
     assert.ok(!c.inputs.some(m=>attack(m)&&m.time<start+2100),'No early attack');
   }
   console.log('Both clients observed three-second countdown without early damage');
   await Promise.all(clients.map(c=>mode(c,'single')));
   const fighter=id=>host.state.fighters.find(f=>f.id===id);
   const distance=()=>Math.hypot(fighter(host.selfId).x-fighter(guest.selfId).x,fighter(host.selfId).z-fighter(guest.selfId).z);
   // Close the gap via the actual two-hand detector, one player at a time
   // until both clients have emitted camera movement and both server positions change.
   for(const c of clients){
     const before={...fighter(c.selfId)},offset=c.inputs.length;
     await mode(c,'two');
     await waitFor(()=>c.inputs.slice(offset).some(m=>m.moveZ>.12),'camera movement '+c.label,50000);
     await waitFor(()=>Math.hypot(fighter(c.selfId).x-before.x,fighter(c.selfId).z-before.z)>.025,'server movement '+c.label,20000);
     await mode(c,'single');
     console.log(c.label,'camera movement confirmed',distance().toFixed(2));
   }
   async function closeGap(c){
     // Reposition by genuine hand movement only if knockback pushed us apart.
     if(distance()<1.02)return;
     await mode(c,'two');
     await waitFor(()=>distance()<1.02,'close camera movement '+c.label,45000);
     await mode(c,'single');
   }
   async function score(attacker,target){
     await closeGap(attacker);
     const offset=attacker.inputs.length, startHp=fighter(target.selfId).hp, eventOffset=host.events.length;
     await mode(attacker,'punch');
     await waitFor(()=>attacker.inputs.slice(offset).some(attack),attacker.label+' genuine punch packet',50000);
     await waitFor(()=>host.events.slice(eventOffset).some(e=>e.kind==='hit'&&e.attackerId===attacker.selfId&&e.targetId===target.selfId),attacker.label+' server-confirmed hit',45000);
     await mode(attacker,'single');
     await waitFor(()=>fighter(target.selfId).hp<startHp&&guest.state.fighters.find(f=>f.id===target.selfId).hp<startHp,'both client views confirm hit');
     console.log(attacker.label,'server hit, opponent HP',fighter(target.selfId).hp);
   }
   await score(host,guest);
   await score(guest,host);
   // Losing both hands must neutralize movement independently on both clients.
   const offsets=clients.map(c=>c.inputs.length);
   await Promise.all(clients.map(c=>mode(c,'blank')));
   for(const [i,c] of clients.entries()){
     await c.page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='0 HANDS',null,{timeout:30000});
     await waitFor(()=>c.inputs.slice(offsets[i]).some(m=>m.moveX===0&&m.moveZ===0&&!m.blocking&&!m.strongGuard),'neutral '+c.label);
     assert.ok(c.inputs.every(m=>!('video'in m)&&!('landmarks'in m)&&!('audio'in m)));
     assert.equal(await c.page.evaluate(()=>window.cameraFixture.maxHands),2);
     assert.equal(await c.page.evaluate(()=>window.cameraFixture.requests),1);
     assert.deepEqual(c.errors,[]);
     if(process.env.PALMSTRIKE_EXPECT_OFFLINE==='1'){
       assert.deepEqual(c.external,[],'Private rehearsal attempted external HTTP');
       assert.deepEqual(await c.page.evaluate(()=>window.cameraFixture.cspViolations),[],'Private CSP blocked an attempted resource');
     }
     console.log(c.label,'camera blank and neutral; no camera data in input packets');
     if(process.env.PALMSTRIKE_REHEARSAL==='1')assert.deepEqual(c.requests,[]);
   }
   assert.equal(host.state.phase,'fighting');assert.equal(guest.state.phase,'fighting');
   await host.page.keyboard.press('Escape');await host.page.getByRole('button',{name:'Exit to menu',exact:true}).tap();
   await host.page.locator('.ps-title-screen').waitFor();
   await waitFor(()=>guest.state.phase==='lobby'&&guest.state.fighters.length===1,'peer exits without false win');
   assert.equal(guest.state.winnerText,'');
   console.log('Opponent exit returned guest to same lobby with no winner');
   // Each explicit camera shutdown must stop its own native track. Guest is
   // returned to lobby; leave via its own UI then toggle off at title.
   await host.page.locator('#ps-title-cam').tap();
   await host.page.waitForFunction(()=>window.cameraFixture.tracks.every(t=>t.readyState==='ended'));
   await guest.page.locator('#ps-srv-leave').waitFor({state:'visible',timeout:30000});
   await guest.page.locator('#ps-srv-leave').tap();
   await guest.page.keyboard.press('Escape');
   await guest.page.locator('#ps-net-close').waitFor({state:'hidden'});
   await guest.page.locator('.ps-title-screen').waitFor();
   await guest.page.locator('#ps-title-cam').tap();
   await guest.page.waitForFunction(()=>window.cameraFixture.tracks.every(t=>t.readyState==='ended'));
   await waitFor(async()=>{const result=await (await fetch(origin+'/api/rooms')).json();return !result.rooms.some(r=>r.code===code);},'empty room cleanup',20000);
   console.log('Two independent camera clients moved, struck each other, neutralized, stopped their streams and cleaned the empty room without a false result.');
 }catch(e){
   for(const c of clients)try{console.log(c.label,'state',c.state&&{phase:c.state.phase,roundTimer:c.state.roundTimer,roundCountdown:c.state.roundCountdown,fighters:c.state.fighters},'inputs',c.inputs.slice(-4),'camera',await c.page.evaluate(()=>({mode:window.cameraFixture?.mode,positive:window.cameraFixture?.positive,maxHands:window.cameraFixture?.maxHands,ages:window.cameraFixture?.ages.slice(-6),visibility:document.visibilityState})))}catch{}
   throw e;
 }finally{await Promise.all(clients.map(c=>c.browser.close()));}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
