// End-to-end protocol/browser regression: actual model and game UI, a native
// synthetic camera stream, and a separate virtual opponent on a local server.
// No user's camera, model mocks, host input injection or remote service.
const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const WebSocket=require('ws');
const assert=require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(fn,label,timeout=30000){
 const end=Date.now()+timeout;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(60);}
 throw Error('Timed out: '+label);
}
async function check(){
 const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
 const origin=new URL(base).origin;
 assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname),'Local server only');
 const fixture=process.env.PALMSTRIKE_HAND_FIXTURE;
 assert.ok(fixture,'Set PALMSTRIKE_HAND_FIXTURE');
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),
   '5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291');
 const args=process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
 const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args,headless:true});
 let guest,guestState,guestError,guestJoined,page;
 const guestEvents=[],hostInput=[],hostStates=[],errors=[],blocked=[],modelRequests=[];
 const rehearsal=process.env.PALMSTRIKE_REHEARSAL==='1';
 try{
  page=await browser.newPage({viewport:{width:740,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  page.setDefaultTimeout(60000);
  page.on('pageerror',e=>{errors.push(e.message);console.error('page error',e.message);});
  page.on('console',m=>{if(m.text().includes('Hand worker recovering'))console.log(m.text());});
  page.on('websocket',socket=>{
   if(!socket.url().includes('/ws/arena'))return;
   socket.on('framesent',frame=>{try{const m=JSON.parse(frame.payload);if(m.type==='input')hostInput.push({time:Date.now(),...m});}catch{}});
   socket.on('framereceived',frame=>{try{const m=JSON.parse(frame.payload);if(m.type==='room_state')hostStates.push(m);}catch{}});
  });
  await page.route('**/*',route=>{
   const url=route.request().url();
   if(new URL(url).pathname.startsWith('/vrm/'))modelRequests.push(url);
   if(url===origin+'/__hand-fixture.jpg')return route.fulfill({path:fixture,contentType:'image/jpeg'});
   if(url.startsWith('http')&&new URL(url).origin!==origin){blocked.push(url);return route.abort('blockedbyclient');}
   return route.continue();
  });
  await page.addInitScript(()=>{
   localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true,selectedArena:'training_village'}));
   window.cameraFixture={mode:'blank',requests:0,tracks:[],positive:0,ages:[],maxHands:0};
   const NativeWorker=window.Worker;
   window.Worker=class extends NativeWorker{
    constructor(url,opts){super(url,opts);if(String(url).includes('handTracking.worker')){
     this.times=new Map();
     this.addEventListener('message',e=>{if(e.data?.kind==='result'){
      const t=this.times.get(e.data.id);this.times.delete(e.data.id);
      const n=e.data.landmarks?.length||0;
      if(n){window.cameraFixture.positive++;window.cameraFixture.maxHands=Math.max(window.cameraFixture.maxHands,n);window.cameraFixture.ages.push(performance.now()-t);}
     }});
    }}
    postMessage(data,...args){if(this.times&&data?.kind==='frame')this.times.set(data.id,data.timestamp);return super.postMessage(data,...args);}
   };
   navigator.mediaDevices.getUserMedia=async opts=>{
    if(opts.audio!==false)throw Error('unexpected audio request');
    window.cameraFixture.requests++;
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
    const ctx=canvas.getContext('2d'),img=new Image();img.src='/__hand-fixture.jpg';await img.decode();
    let frame=0,priorMode='',modeStart=performance.now();
    const draw=()=>{
     const mode=window.cameraFixture.mode;
     if(mode!==priorMode){priorMode=mode;modeStart=performance.now();}
     const t=(performance.now()-modeStart)/1000;
     ctx.fillStyle='#777';ctx.fillRect(0,0,320,240);
     if(mode==='single'||mode==='punch'){
      const swing=mode==='punch'?Math.sin(t*2*Math.PI*1.45):0;
      const scale=mode==='punch'?1+.13*Math.sin(t*2*Math.PI*1.8):1;
      const h=(mode==='single'?240:178)*scale,w=h*img.width/img.height;
      ctx.drawImage(img,160-w/2+swing*55,120-h/2,w,h);
     } else if(mode==='two'){
      const w=125,h=w*img.height/img.width;
      ctx.drawImage(img,8,3,w,h);
      ctx.save();ctx.translate(320,0);ctx.scale(-1,1);ctx.drawImage(img,8,3,w,h);ctx.restore();
     }
     ctx.fillStyle=frame++%2?'#777':'#888';ctx.fillRect(0,0,2,2);
    };
    draw();const stream=canvas.captureStream(18),track=stream.getVideoTracks()[0];window.cameraFixture.tracks.push(track);
    const interval=setInterval(()=>{if(track.readyState==='ended')clearInterval(interval);else draw();},56);
    return stream;
   };
  });
  await page.goto((()=>{const url=new URL(base);url.searchParams.set('tracking','worker');return url.href;})(),{waitUntil:'domcontentloaded'});await page.locator('#ps-boot').waitFor({state:'detached'});console.log('Title ready');
  if(rehearsal){
   assert.equal(await page.locator('.ps-vrm-preset-btn').count(),4);
   await page.locator('#ps-tab-loadout').tap();
   await page.locator('#ps-open-vrm').tap();
   await page.waitForFunction(()=>document.querySelector('#ps-vrm-p1-name')?.textContent==='Ronin Zero'&&document.querySelector('#ps-vrm-p2-name')?.textContent==='Arcane Shade',null,{timeout:90000});
   console.log('Both original armored VRM fighters loaded with real models.');
   await page.locator('#ps-vrm-close').tap();
   const response=await page.request.get(origin+'/vrm/dress-style.vrm');
   assert.equal(response.status(),404);
   const credits=await (await page.request.get(origin+'/asset-credits.html')).text();
   assert.ok(!credits.includes('Dress Style')&&!credits.includes('Space Suit'));
   console.log('Rehearsal excludes held model catalog, bytes and credits.');
  }
  await page.locator('#ps-title-cam').tap();
  await page.waitForFunction(()=>document.querySelector('#ps-title-cam')?.getAttribute('aria-pressed')==='true',null,{timeout:90000});
  console.log('Blank camera initialized, low-cost title active');
  await page.locator('#ps-tab-online').tap();await page.locator('#ps-open-online').tap();console.log('Room modal opened');
  await page.locator('[data-srv-mode="1v1"]').tap();
  await page.locator('#ps-srv-pack').selectOption('hand_combat');
  await page.locator('#ps-srv-create').tap();console.log('Create-room requested');
  await page.waitForFunction(()=>document.querySelector('#ps-lobby-camera-ready')?.textContent.includes('Show a hand'),null,{timeout:90000});
  const count=await (await fetch(origin+'/api/rooms')).json();
  assert.equal(count.rooms.length,0,'Blank camera must not create a fighter room');
  console.log('Create-room camera gate passed: no room exists before the real detector sees hands.');
  await page.evaluate(()=>window.cameraFixture.mode='single');
  await page.waitForFunction(()=>window.cameraFixture.positive>0,null,{timeout:25000});
  console.log('Real positive hand results in lobby:',await page.evaluate(()=>({positive:window.cameraFixture.positive,ages:window.cameraFixture.ages.slice(-5),lobby:document.querySelector('#ps-lobby-camera-ready')?.textContent,tracks:window.cameraFixture.tracks.map(t=>t.readyState)})));
  await page.waitForFunction(()=>document.querySelector('#ps-lobby-camera-ready')?.getAttribute('data-ready')==='true',null,{timeout:25000});
  console.log('Three fresh lobby observations ready');
  await page.locator('#ps-srv-active').waitFor({timeout:15000});
  const code=(await page.locator('#ps-srv-code').innerText()).trim();
  assert.match(code,/^[A-Z0-9]{6}$/);
  const url=new URL(origin.replace('http:','ws:').replace('https:','wss:')+'/ws/arena');
  for(const [k,v] of Object.entries({action:'join',room:code,mode:'1v1',gamePack:'hand_combat',name:'FixtureOpponent',styleId:'boxing',playerId:crypto.randomUUID()}))url.searchParams.set(k,v);
  guest=new WebSocket(url);
  guest.on('error',e=>guestError=e);guest.on('message',data=>{try{const m=JSON.parse(data);if(m.type==='joined')guestJoined=m;if(m.type==='room_state'){guestState=m;guestEvents.push(...(m.events||[]));}}catch{}});
  await waitFor(()=>guestJoined&&guestState?.fighters?.length===2,'virtual opponent joined');
  const guestId=guestJoined.selfId, hostId=guestState.hostId;
  assert.notEqual(guestId,hostId);
  await page.locator('#ps-srv-start').tap();
  await waitFor(()=>guestState?.phase==='fighting'&&guestState.roundCountdown>0,'host camera-ready start');
  const first=guestState;const startTime=Date.now();
  await page.setViewportSize({width:480,height:270});
  const fighter=id=>guestState.fighters.find(f=>f.id===id);
  await page.evaluate(()=>window.cameraFixture.mode='punch');
  await waitFor(()=>guestState.roundCountdown===0,'three-second countdown');
  assert.ok(Date.now()-startTime>=2400,'Countdown too short');
  assert.equal(fighter(guestId).hp,100);
  assert.equal(fighter(hostId).hp,100);
  assert.ok(!hostInput.some(m=>m.pressed&&m.time<startTime+2400),'camera attacks must not be sent during countdown');
  console.log('Countdown completed without camera-driven damage.');
  // Virtual opponent walks a small distance toward the camera player so real
  // camera punches are in range; the browser is never fed artificial inputs.
  let guestSeq=1;
  function guestInput(moveZ,action='none',pressed=false){
   guest.send(JSON.stringify({type:'input',seq:guestSeq++,matchId:guestState.matchId,roundNumber:guestState.roundNumber,moveX:0,moveZ,action,pressed,blocking:false,strongGuard:false}));
  }
  guestInput(1);await sleep(150);guestInput(1);await sleep(180);guestInput(0);
  await page.evaluate(()=>window.cameraFixture.mode='punch');
  console.log('Awaiting actual camera-derived punch; host/guest positions:',fighter(hostId).z,fighter(guestId).z);
  await waitFor(()=>hostInput.some(i=>i.pressed&&['left_punch','right_punch','heavy_strike'].includes(i.action)),'real camera punch packet',45000);
  await waitFor(()=>fighter(guestId).hp<100,'server-confirmed damage from camera client',30000);
  const hit=guestEvents.find(e=>e.kind==='hit'&&e.attackerId===hostId&&e.targetId===guestId);
  assert.ok(hit,'opponent damage must be attributed to the actual camera fighter');
  assert.ok(hostInput.every(m=>!('video'in m)&&!('landmarks'in m)&&!('audio'in m)));
  console.log('Real camera-derived attack confirmed by server:',hit.kind,'opponent HP',fighter(guestId).hp);
  // Two separated mirrored test hands are moved as a pair. Actual MediaPipe
  // must detect both and the genuine game must emit a movement input.
  // Give the camera player room to walk; only the virtual opponent retreats.
  await page.evaluate(()=>window.cameraFixture.mode='blank');
  guestInput(-1);await sleep(200);guestInput(-1);await sleep(200);guestInput(-1);await sleep(200);guestInput(0);
  const prior=hostInput.length;
  const beforeMove={x:fighter(hostId).x,z:fighter(hostId).z};
  await page.evaluate(()=>window.cameraFixture.mode='two');
  await waitFor(()=>hostInput.slice(prior).some(m=>Math.abs(m.moveZ)>.12||Math.abs(m.moveX)>.12),'actual two-hand movement packet',45000);
  const moving=hostInput.slice(prior).find(m=>Math.abs(m.moveZ)>.12||Math.abs(m.moveX)>.12);
  await waitFor(()=>Math.hypot(fighter(hostId).x-beforeMove.x,fighter(hostId).z-beforeMove.z)>.015,'server-confirmed camera movement',15000);
  console.log('Real two-hand movement confirmed by server:',moving.moveX,moving.moveZ);
  const beforeBlank=hostInput.length;
  await page.evaluate(()=>window.cameraFixture.mode='blank');
  await waitFor(()=>hostInput.slice(beforeBlank).some(m=>m.moveX===0&&m.moveZ===0&&!m.blocking&&!m.strongGuard),'neutral after removal',15000);
  await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='0 HANDS',null,{timeout:15000});
  const stats=await page.evaluate(()=>({maxHands:window.cameraFixture.maxHands,positive:window.cameraFixture.positive,ages:window.cameraFixture.ages.slice(-10)}));
  assert.equal(stats.maxHands,2);
  console.log('Camera removal neutralizes input; match stays connected.',stats);
  assert.equal(guestState.phase,'fighting');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Exit to menu',exact:true}).tap();
  await page.locator('.ps-title-screen').waitFor();
  await waitFor(()=>guestState.phase==='lobby'&&guestState.fighters.length===1,'camera player leaves match without false victory',15000);
  assert.equal(guestState.winnerText,'');
  await page.locator('#ps-title-cam').tap();
  await page.waitForFunction(()=>window.cameraFixture.tracks.every(t=>t.readyState==='ended'));
  console.log('Explicit exit leaves the opponent in lobby, no false win; native camera track stopped.');
  assert.deepEqual(errors,[]);
  if(rehearsal)assert.deepEqual(modelRequests,[],'No held avatar request during camera match');
 }catch(error){
  if(page)try{console.log('Failure UI:',await page.locator('body').innerText({timeout:3000}));console.log('Camera fixture:',await page.evaluate(()=>({mode:window.cameraFixture?.mode,positive:window.cameraFixture?.positive,ages:window.cameraFixture?.ages?.slice(-10),maxHands:window.cameraFixture?.maxHands})));}catch{}
  throw error;
 }finally{
  guest?.terminate();
  await browser.close();
 }
 if(guestError)console.log('Guest socket closed:',guestError.message);
}
check().catch(e=>{console.error(e);process.exitCode=1;});
