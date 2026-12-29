// Full game integration using deterministic local camera/worker fixtures.
// Real gesture classification, input hub, combat/animation, HP, Chi and rig
// visual effects are used; this is not a live physical camera accuracy test.
const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
const args=[...(process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader']),'--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'];
async function run(){
 const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:480,height:270},deviceScaleFactor:1,isMobile:true,hasTouch:true});page.setDefaultTimeout(90000);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort('blockedbyclient'));
  await page.addInitScript(({skipRaster,duelOnly})=>{
   localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true}));
   const f=window.combatFixture={mode:duelOnly?'empty':'idle',poses:[],count:0,glow:false,glowCount:0,glowSamples:0,skipRaster};
   // Optional software-GL test mode only: preserve model animation, combat, and DOM,
   // but bypass expensive software raster draws; asset loading still runs.
   for(const proto of [window.WebGLRenderingContext?.prototype,window.WebGL2RenderingContext?.prototype]){
     if(!proto)continue;
     for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
       const draw=proto[name];if(typeof draw==='function')proto[name]=function(...args){if(f.skipRaster)return;return draw.apply(this,args);};
     }
   }
   const NativeWorker=window.Worker;
   const nativeBitmap=window.createImageBitmap.bind(window);
   window.createImageBitmap=(video,...args)=>video instanceof HTMLVideoElement&&video.srcObject instanceof MediaStream
     ? Promise.resolve({width:320,height:240,close:()=>{}}):nativeBitmap(video,...args);
   const hand=(x,label,pose='fist',height=0,z=0)=>{
    const lm=Array.from({length:21},()=>({x:1-x,y:.65+height,z,visibility:1}));
    lm[0].y=.75+height;
    for(const i of [6,10,14,18])lm[i].y=(pose==='neutral'?.58:.61)+height;
    for(const i of [8,12,16,20])lm[i].y=(pose==='neutral'?.56:pose==='open'||pose==='v'&&[8,12].includes(i)?.46:.67)+height;
    return {lm,cat:[{categoryName:label,displayName:label,score:.95,index:0}]};
   };
   window.Worker=class{
    constructor(url,options){if(!String(url).includes('handTracking.worker'))return new NativeWorker(url,options);this.closed=false;}
    postMessage(data){
     if(data.kind==='init'){queueMicrotask(()=>this.onmessage?.({data:{kind:'ready'}}));return;}
     if(data.kind!=='frame')throw Error('unexpected worker message');
     data.bitmap.close();f.count++;
     let hands=[hand(.30,'Right','neutral')];
     const step=f.count%10;
     if(f.mode==='empty')hands=[];
     if(f.mode==='jab')hands=[hand(step<5?.22:.46,'Right')];
     if(f.mode==='cross')hands=[hand(step<5?.78:.54,'Left')];
     if(f.mode==='kick')hands=[hand(.30,'Right','v')];
     if(f.mode==='prepareCast')hands=[hand(.32,'Right','open',-.25),hand(.68,'Left','open',-.25)];
     if(f.mode==='cast')hands=[hand(.32,'Right','fist',-.25),hand(.68,'Left','fist',-.25)];
     queueMicrotask(()=>{if(!this.closed)this.onmessage?.({data:{kind:'result',id:data.id,landmarks:hands.map(h=>h.lm),handedness:hands.map(h=>h.cat)}});});
    }
    terminate(){this.closed=true;}
   };
  },{skipRaster:process.env.PALMSTRIKE_TEST_SKIP_RASTER==='1',duelOnly:process.env.PALMSTRIKE_TEST_DUEL_ENTRY_ONLY==='1'});
  await page.goto((()=>{const url=new URL(base);url.searchParams.set('tracking','worker');return url.href;})(),{waitUntil:'domcontentloaded'});
  await page.locator('#ps-boot').waitFor({state:'detached'});
  const chunk=fs.readdirSync('dist-static-beta/assets').find(n=>/^vrmAvatar-.*\.js$/.test(n));
  await page.evaluate(async chunk=>{
   const {VrmAvatarController}=await import('/assets/'+chunk);
   const original=VrmAvatarController.prototype.update;
   VrmAvatarController.prototype.update=function(dt,pose,...args){
    const result=original.call(this,dt,pose,...args);
    if(this.info.name.toLowerCase().includes('dress style')){
     const f=window.combatFixture;
     if(f.poses.at(-1)!==pose)f.poses.push(pose);
     const glow=this.group.parent?.getObjectByName('ChargedFingertips');
     if(glow){f.glow=glow.visible;f.glowCount=glow.geometry.drawRange.count;f.glowSamples++;}
     let root=this.group;while(root.parent)root=root.parent;
     const orbs=[];root.traverse(o=>{if(o.name==='Chi projectile'&&o.visible)orbs.push(o)});
     if(orbs.length===2&&orbs[0].position.distanceTo(orbs[1].position)>.06&&orbs.every(o=>o.scale.x>2))f.twinOrbsSeen=(f.twinOrbsSeen||0)+1;
    }
    return result;
   };
  },chunk);
  const gchunk=fs.readdirSync('dist-static-beta/assets').find(n=>/^gestureEngine-.*\.js$/.test(n));
  await page.evaluate(async name=>{const {GestureEngine}=await import('/assets/'+name);const original=GestureEngine.prototype.applyReading;if(typeof original==='function')GestureEngine.prototype.applyReading=function(...args){const r=original.apply(this,args);const s=this.getSnapshot();const f=window.combatFixture;f.latest={move:s.move,label:s.label,left:s.leftPose,right:s.rightPose,lp:s.leftPower,rp:s.rightPower,detected:s.handsDetected};if(s.move!=='none'){f.edges??=[];if(f.edges.length>40)f.edges.shift();f.edges.push(s.move);}return r;};},gchunk);
  if(process.env.PALMSTRIKE_TEST_DUEL_ENTRY_ONLY==='1'){
    await page.locator('#ps-start-duel').tap();
    await page.locator('.ps-simple-title').waitFor({state:'hidden'});
    await page.locator('.ps-hud-top').waitFor();
    assert.equal(await page.evaluate(()=>window.combatFixture.latest?.detected),0);
    assert.deepEqual(errors,[]);
    console.log('PASS: actual Enter Arena accepted fresh empty camera frames without showing hands.');
    return;
  }
  await page.locator('#ps-camera-practice').tap();
  await page.locator('.ps-simple-title').waitFor({state:'hidden'});
  await page.waitForFunction(()=>window.combatFixture.glowSamples>0);
  const hp=()=>page.locator('#ps-e-hp').textContent().then(Number);
  const chi=()=>page.locator('#ps-compact-chi-label').textContent().then(s=>Number(s.match(/\d+/)?.[0]));
  const mode=async name=>page.evaluate(n=>{window.combatFixture.mode=n;window.combatFixture.count=0;},name);
  const settle=async()=>{await mode('idle');await page.waitForFunction(()=>!['left_punch','right_punch','heavy_kick','special','finisher','finisher_tempest','finisher_solar','finisher_seismic'].includes(window.combatFixture.poses.at(-1)));await page.waitForTimeout(450);};
  const move=async(name,pose)=>{
   if(name==='cast'){await mode('prepareCast');await page.waitForTimeout(550);}
   const before=await hp();
   console.log('attempt',name,'hp',before,'chi',await chi());
   const prior=await page.evaluate(p=>window.combatFixture.poses.filter(x=>x===p).length,pose);
   await mode(name);
   const check=page.waitForFunction(({pose,prior})=>window.combatFixture.poses.filter(x=>x===pose).length>prior,{pose,prior},{timeout:45000});
   const timer=setInterval(async()=>{try{console.log('diagnostics',name,await page.evaluate(()=>({f:window.combatFixture.latest,count:window.combatFixture.count,poses:window.combatFixture.poses.slice(-8),edges:window.combatFixture.edges?.slice(-8),pip:document.querySelector('#ps-pip-status')?.textContent})));}catch{}},5000);
   try{await check;}finally{clearInterval(timer);}
   await page.waitForFunction(hp=>Number(document.querySelector('#ps-e-hp')?.textContent)!==hp,before);
   await mode('idle');
   const after=await hp();console.log(name,{before,after,chi:await chi()});
   await settle();
   return {before,after};
  };
  assert.equal(await chi(),65);
  if(process.env.PALMSTRIKE_TEST_SKIP_RASTER==='1')await page.evaluate(()=>{window.combatFixture.skipRaster=true;});
  const startingChi=await chi();
  await move('jab','left_punch');assert.ok(await chi()>startingChi);
  await move('cross','right_punch');
  for(let i=0;i<6&&await chi()<100;i++)await move('jab','left_punch');
  assert.equal(await chi(),100);
  await page.waitForFunction(()=>window.combatFixture.glow&&window.combatFixture.glowCount===10);
  const firstCast=await move('cast','special');
  if(firstCast.before>55)assert.equal(firstCast.before-await hp(),30,'two orbs must deal one special hit (30 HP)');
  assert.ok(await page.evaluate(()=>window.combatFixture.twinOrbsSeen>0),'visible twin-orb scene nodes must appear in ordinary Practice');
  assert.equal(await chi(),50);
  await page.waitForFunction(()=>window.combatFixture.glow&&window.combatFixture.glowCount===10);
  const secondCast=await move('cast','special');
  if(secondCast.before>40)assert.equal(secondCast.before-await hp(),15,'second charge deals exactly 15 HP once');
  assert.equal(await chi(),0);
  await page.waitForFunction(()=>!window.combatFixture.glow&&window.combatFixture.glowCount===0);
  await move('jab','left_punch');assert.ok(await chi()>0);
  await move('cross','right_punch');
  const beforeKick=await chi();await move('kick','heavy_kick');assert.ok(await chi()>beforeKick);
  for(let i=0;i<12&&await chi()<100;i++){await move(i%2?'cross':'jab',i%2?'right_punch':'left_punch');}
  assert.equal(await chi(),100);
  await page.waitForFunction(()=>window.combatFixture.glow&&window.combatFixture.glowCount===10);
  await page.evaluate(()=>{window.combatFixture.twinOrbsSeen=0;});
  await move('cast','special');assert.equal(await chi(),50);
  await move('cast','special');assert.equal(await chi(),0);
  assert.ok(await page.evaluate(()=>window.combatFixture.twinOrbsSeen>0),'recharged cast renders the twin orbs again');
  await page.waitForFunction(()=>!window.combatFixture.glow&&window.combatFixture.glowCount===0);
  assert.deepEqual(errors,[]);
  console.log('PASS: actual HP changed for punches, kick, 30/15 casts; Chi reached 50/0, recharged, and fingertip lights cleared after the second cast.');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
