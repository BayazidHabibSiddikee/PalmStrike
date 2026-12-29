const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');

async function check(){
 const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
 const origin=new URL(base).origin;
 const diagnostics=process.env.PALMSTRIKE_CHECK_STARTUP_STAGES==='1';
 const fixture=process.env.PALMSTRIKE_HAND_FIXTURE;
 if(!fixture)throw Error('Set PALMSTRIKE_HAND_FIXTURE to the official MediaPipe thumb_up.jpg test photo.');
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),
   '5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291');
 const args=process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
 const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:740},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  page.setDefaultTimeout(90000);
  const errors=[],assets=[],blocked=[],workers=[],fighters=[],arenaModels=[];
  page.on('worker',w=>{if(w.url().includes('handTracking.worker')){const record={url:w.url(),closed:false};record.closedSignal=new Promise(resolve=>w.on('close',()=>{record.closed=true;resolve();}));workers.push(record);}});
  page.on('pageerror',e=>{errors.push(e.message);console.error('page error',e.message);});
  page.on('console',m=>{if(m.text().includes('Hand worker recovering'))console.log(m.text());if(m.type()==='error'&&!/ERR_BLOCKED_BY_CLIENT/.test(m.text()))console.log('browser error:',m.text().slice(0,300));});
  page.context().on('response',r=>{if(r.url().includes('/hand-ai/'))assets.push({url:r.url(),status:r.status(),mime:r.headers()['content-type']});if(new URL(r.url()).pathname.startsWith('/models/'))arenaModels.push(r.url());if(r.url().endsWith('.vrm'))fighters.push({url:r.url(),status:r.status()});});
  let releaseImport;
  const componentGate=new Promise(resolve=>{releaseImport=resolve;});
  await page.route('**/*',async r=>{
    const url=r.request().url();
    if(url===origin+'/__hand-fixture.jpg')return r.fulfill({path:fixture,contentType:'image/jpeg'});
    if(url.startsWith('http')&&new URL(url).origin!==origin){blocked.push(url);return r.abort('blockedbyclient');}
    if(diagnostics&&/\/assets\/gestureEngine-[^/]+\.js$/.test(new URL(url).pathname))await componentGate;
    return r.continue();
  });
  await page.addInitScript(({defaultGraphics,diagnostics})=>{
   localStorage.setItem('palmstrike_save_v1',JSON.stringify({...(defaultGraphics?{}:{graphicsProfile:'smooth'}),muted:true,selectedArena:'training_village'}));
   window.cameraFixture={requests:0,tracks:[],deny:true,show:false,draws:0,positiveResults:0,framesSent:0,ages:[],holdPermission:diagnostics,holdVideo:diagnostics};
   const NativeWorker=window.Worker;
   window.Worker=class extends NativeWorker{
     constructor(url,opts){super(url,opts);if(String(url).includes('handTracking.worker')){
       this.handTimes=new Map();
       this.addEventListener('message',e=>{
         if(e.data?.kind==='result'){
           const t=this.handTimes.get(e.data.id);this.handTimes.delete(e.data.id);
           if(e.data.landmarks?.length){window.cameraFixture.positiveResults++;window.cameraFixture.ages.push(performance.now()-t);}
         }
       });
     }}
     postMessage(data,...args){if(this.handTimes&&data?.kind==='frame'){this.handTimes.set(data.id,data.timestamp);window.cameraFixture.framesSent++;}return super.postMessage(data,...args);}
   };
   for(const proto of [window.WebGLRenderingContext?.prototype,window.WebGL2RenderingContext?.prototype]){
     if(!proto)continue;
     for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
       const original=proto[name];if(typeof original!=='function')continue;
       proto[name]=function(...args){
         if(this.canvas===window.cameraFixture.sceneCanvas) window.cameraFixture.draws++;
         return original.apply(this,args);
       };
     }
   }
   navigator.mediaDevices.getUserMedia=async options=>{
    if(options.audio!==false)throw new Error('Unexpected microphone request');
    window.cameraFixture.requests++;
    if(window.cameraFixture.deny)throw new DOMException("Permission denied","NotAllowedError");
    if(window.cameraFixture.holdPermission){window.cameraFixture.holdPermission=false;await new Promise(resolve=>{window.cameraFixture.releasePermission=resolve;});}
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
    if(options.video.width.ideal!==320||options.video.height.ideal!==240)throw Error('Expected full-frame 320×240 capture dimensions');
    const ctx=canvas.getContext('2d'),image=new Image();
    image.src='/__hand-fixture.jpg';await image.decode();
    let frame=0;
    const draw=()=>{
     ctx.fillStyle='#777';ctx.fillRect(0,0,320,240);
     if(window.cameraFixture.show){
       const pair=window.cameraFixture.pair===true;
       const viewWidth=pair?160:320;
       const scale=Math.min(viewWidth/image.width,240/image.height),w=image.width*scale,h=image.height*scale;
       ctx.drawImage(image,(viewWidth-w)/2,(240-h)/2,w,h);
       if(pair){
         ctx.save();ctx.translate(320,0);ctx.scale(-1,1);
         ctx.drawImage(image,(viewWidth-w)/2,(240-h)/2,w,h);ctx.restore();
       }
     }
     ctx.fillStyle=frame++%2?'#777':'#888';ctx.fillRect(0,0,2,2);
    };
    draw();
    const stream=canvas.captureStream(16),track=stream.getVideoTracks()[0];
    window.cameraFixture.tracks.push(track);
    const interval=setInterval(()=>{if(track.readyState==='ended')clearInterval(interval);else draw();},65);
    return stream;
   };
   if(diagnostics){
     const play=HTMLMediaElement.prototype.play;
     HTMLMediaElement.prototype.play=async function(...args){
       if(this instanceof HTMLVideoElement && this.srcObject && window.cameraFixture.holdVideo){window.cameraFixture.holdVideo=false;await new Promise(resolve=>{window.cameraFixture.releaseVideo=resolve;});}
       return play.apply(this,args);
     };
   }
  },{defaultGraphics:process.env.PALMSTRIKE_DEFAULT_GRAPHICS==='1',diagnostics});

  await page.goto((()=>{const url=new URL(base);url.searchParams.set('tracking','worker');return url.href;})(),{waitUntil:'domcontentloaded'});
  await page.locator('#ps-boot').waitFor({state:'detached'});
  const title=page.locator('.ps-simple-title'), enter=page.locator('#ps-start-duel');
  const readiness=page.locator('#ps-camera-ready'), preview=page.locator('#ps-title-preview #ps-pip-card');
  await title.waitFor();
  await page.evaluate(()=>{window.cameraFixture.sceneCanvas=[...document.querySelectorAll('canvas')].find(c=>!c.closest('#ps-ui-root')&&c.width>=300);});
  // The lightweight title has no mesh draw requirement; assert real arena draws after entry.
  const assertSimple=async()=>{
    for(const id of ['#ps-start-duel','#ps-open-tutorial','#ps-open-settings']){
      const item=page.locator(id);assert.ok(await item.isVisible(),id+' not visible');
      assert.ok(await item.evaluate(el=>{const b=el.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}),id+' not reachable');
    }
    assert.equal(await page.locator('[data-hub-pane]:visible').count(),0);
    assert.equal(await readiness.isVisible(),false);
  };
  await assertSimple();
  if(process.env.PALMSTRIKE_CAPTURE_DIR){
    fs.mkdirSync(process.env.PALMSTRIKE_CAPTURE_DIR,{recursive:true});
    await page.screenshot({path:process.env.PALMSTRIKE_CAPTURE_DIR+'/simple-portrait.png'});
  }
  await page.locator('#ps-open-tutorial').tap();
  await page.locator('#ps-tut-close').waitFor();
  await page.locator('#ps-tut-close').tap();
  await page.locator('#ps-open-settings').tap();
  await page.locator('#ps-cal-close').waitFor();
  await page.locator('#ps-cal-close').tap();
  assert.equal(await page.locator('#ps-arena-strip').isVisible(),false);
  assert.equal(await page.locator('#ps-open-vrm').count(),0);
  assert.equal(await page.locator('#ps-open-roster').count(),0);
  await assertSimple();
  assert.equal(await page.evaluate(()=>window.cameraFixture.requests),0);
  assert.equal(assets.length,0);
  assert.equal(fighters.length,0,'Preferred models must not load before Enter');
  assert.equal(arenaModels.length,0,'Public title must not download a discarded arena');
  await enter.tap();
  await page.locator('#ps-landscape-gate').waitFor();
  assert.equal(await page.evaluate(()=>window.cameraFixture.requests),0);
  await page.setViewportSize({width:740,height:390});
  await page.locator('#ps-landscape-continue').tap();
  await page.waitForFunction(()=>document.querySelector('#ps-camera-ready')?.textContent.startsWith('Camera denied'));
  assert.equal(await enter.isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.cameraFixture.requests),1);
  console.log('Denied permission produced an actionable retry after rotation.');
  await page.evaluate(()=>{window.cameraFixture.deny=false;});
  await page.locator('#ps-title-cam').tap();
  if(diagnostics){
    await page.waitForFunction(()=>typeof window.cameraFixture.releasePermission==='function');
    assert.match(await readiness.textContent(),/Allow camera access/);
    await page.evaluate(()=>window.cameraFixture.releasePermission());
    await page.waitForFunction(()=>document.querySelector('#ps-camera-ready')?.textContent.includes('Camera allowed'));
    releaseImport();
    await page.waitForFunction(()=>typeof window.cameraFixture.releaseVideo==='function');
    assert.match(await readiness.textContent(),/first camera frame/);
    await page.evaluate(()=>window.cameraFixture.releaseVideo());
    console.log('Verified permission, granted-component, and first-frame progress states independently.');
  }
  await page.waitForFunction(()=>/(Show a hand|Waiting for fresh camera frames|Camera connected · tracking slow)/.test(document.querySelector('#ps-camera-ready')?.textContent||''),null,{timeout:90000});
  assert.equal(await enter.isDisabled(),true);
  assert.ok(await preview.isVisible());
  assert.equal(await title.isVisible(),true);
  console.log('Retry opened actual hand tracking with a visible local skeleton preview.');
  await page.setViewportSize({width:480,height:270});
  const preflightDraws=await page.evaluate(()=>window.cameraFixture.draws);
  await page.evaluate(()=>{window.cameraFixture.show=true;});
  await title.waitFor({state:'hidden',timeout:90000});
  await page.locator('.ps-hud-top').waitFor({timeout:90000});
  assert.equal(await page.locator('#ps-pip-card').isVisible(),true);
  assert.equal(await page.evaluate(()=>window.cameraFixture.requests),2);
  const arena=await page.locator('#ps-arena-sub').textContent();
  assert.ok(arena&&!arena.includes('TRAINING VILLAGE'),'Training map selected for a fight');
  assert.equal(await page.getByRole('button',{name:'Roster',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'VRM',exact:true}).count(),0);
  assert.deepEqual(fighters.map(h=>[new URL(h.url).pathname,h.status]).sort(),[['/preferred-fighters/dress-style.vrm',200],['/preferred-fighters/space-suit.vrm',200]]);
  assert.match((await page.locator('#ps-p-name').textContent()).trim().toUpperCase(),/^DRESS STYLE(?:\s*·|$)/);
  assert.match((await page.locator('#ps-e-name').textContent()).trim().toUpperCase(),/^SPACE SUIT(?:\s*·|$)/);
  console.log('Enter Arena loaded both pinned preferred fighters into a random combat map:',arena);
  await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='1 HAND',{},{timeout:30000});
  await page.waitForFunction(count=>window.cameraFixture.draws>count+20,preflightDraws,{timeout:60000});
  await page.evaluate(()=>{window.cameraFixture.pair=true;});
  await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='2 HANDS',{},{timeout:60000});
  // A transient count is not enough. Require repeated UI observations over time,
  // with gap detection so renderer stalls do not masquerade as sustained tracking.
  await page.waitForFunction(()=>{
    const sample=window.cameraFixture.sustainedPair??={start:0,last:0,count:0};
    const now=performance.now();
    if(document.querySelector('#ps-pip-hands')?.textContent!=='2 HANDS'){
      sample.start=sample.last=sample.count=0;return false;
    }
    if(!sample.start||now-sample.last>400){sample.start=now;sample.count=0;}
    sample.last=now;sample.count++;
    return now-sample.start>=1500&&sample.count>=10;
  },null,{polling:100,timeout:60000});
  console.log('Actual detector sustained visible two-hand tracking for at least 1.5 seconds.');
  await page.evaluate(()=>{window.cameraFixture.pair=false;});
  await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='1 HAND',{},{timeout:60000});
  console.log('One hand remains tracked after dropping the second.');
  const viewMenu=page.locator('#ps-compact-view-menu summary');
  await viewMenu.tap();
  await page.locator('[data-compact-view=first-person]').tap();
  assert.equal(await page.locator('[data-compact-view=first-person]').getAttribute('aria-pressed'),'true');
  await viewMenu.tap();
  await page.locator('[data-compact-view=adaptive]').tap();
  assert.equal(await page.locator('[data-compact-view=adaptive]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByRole('button',{name:'Explore',exact:true}).isVisible(),false);
  assert.ok(!(await page.locator('#ps-callout-text').textContent()).includes('ENABLE CAMERA TO PLAY'));
  if(process.env.PALMSTRIKE_CAPTURE_DIR)await page.screenshot({path:process.env.PALMSTRIKE_CAPTURE_DIR+'/simple-arena.png'});
  const model=assets.find(a=>a.url.endsWith('/hand_landmarker.task')),wasm=assets.find(a=>a.url.endsWith('.wasm'));
  assert.ok(model&&model.status===200);assert.ok(wasm&&wasm.status===200&&wasm.mime?.includes('application/wasm'));
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  assert.ok(workers.length>=1&&workers.length<=2,'Camera session exceeded its bounded worker restart');
  const firstSessionWorkers=workers.length;
  console.log('Actual detector asset downloads verified; no external requests or JavaScript errors.');
  // The public Exit to menu action must stop the camera without a second tap.
  // Pause alone keeps the stream so resume/restart don't reopen permission.
  const pause=page.getByRole('button',{name:'Pause',exact:true});
  const leave=page.getByRole('button',{name:'Exit to menu',exact:true});
  await pause.tap();
  await leave.waitFor();
  assert.equal(await page.evaluate(()=>window.cameraFixture.tracks.filter(t=>t.readyState==='live').length),1);
  await leave.tap();
  await title.waitFor();
  await page.waitForFunction(()=>window.cameraFixture.tracks.every(t=>t.readyState==='ended'));
  await Promise.race([Promise.all(workers.map(w=>w.closedSignal)),new Promise((_,reject)=>setTimeout(()=>reject(Error('Camera worker did not close')),15000))]);
  await page.setViewportSize({width:740,height:390});
  await assertSimple();
  const framesAfterExit=await page.evaluate(()=>window.cameraFixture.framesSent);
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(()=>window.cameraFixture.framesSent),framesAfterExit);
  console.log('Pause retained the stream; Exit to menu ended tracks and worker inference.');

  // Rotate out while a new permission grant is held; the landscape Cancel
  // setup action uses returnToTitle, and a late native grant must be closed.
  await page.setViewportSize({width:740,height:390});
  await page.evaluate(()=>{
    window.cameraFixture.show=false;
    window.cameraFixture.holdPermission=true;
    delete window.cameraFixture.releasePermission;
  });
  await enter.tap();
  await page.waitForFunction(()=>typeof window.cameraFixture.releasePermission==='function');
  assert.equal(await page.evaluate(()=>window.cameraFixture.requests),3);
  await page.setViewportSize({width:390,height:740});
  await page.locator('#ps-landscape-cancel').waitFor();
  await page.locator('#ps-landscape-cancel').tap();
  await assertSimple();
  await page.evaluate(()=>window.cameraFixture.releasePermission());
  await page.waitForFunction(()=>window.cameraFixture.tracks.length===2&&window.cameraFixture.tracks.every(t=>t.readyState==='ended'));
  assert.equal(workers.length,firstSessionWorkers);
  console.log('Late permission after Cancel setup closed without reopening the detector.');

  await page.setViewportSize({width:740,height:390});
  await enter.tap();
  await page.waitForFunction(()=>/(Show a hand|Waiting for fresh camera frames|Camera connected · tracking slow)/.test(document.querySelector('#ps-camera-ready')?.textContent||''));
  assert.ok(await title.isVisible());
  assert.equal(await page.evaluate(()=>window.cameraFixture.requests),4);
  await page.setViewportSize({width:480,height:270});
  await page.evaluate(()=>{window.cameraFixture.show=true;});
  await title.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='1 HAND');
  assert.notEqual(await page.locator('#ps-arena-sub').textContent(),arena);
  assert.ok(workers.length>=firstSessionWorkers&&workers.length<=firstSessionWorkers+2,'Reopened camera exceeded its bounded worker restart');
  assert.equal(await page.evaluate(()=>window.cameraFixture.tracks.filter(t=>t.readyState==='live').length),1);
  await pause.tap();
  await leave.tap();
  await title.waitFor();
  await page.waitForFunction(()=>window.cameraFixture.tracks.every(t=>t.readyState==='ended'));
  await Promise.race([Promise.all(workers.map(w=>w.closedSignal)),new Promise((_,reject)=>setTimeout(()=>reject(Error('Reopened camera worker did not close')),15000))]);
  await page.setViewportSize({width:740,height:390});
  await assertSimple();
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  console.log('New Enter requested a new stream and fresh observations in a new arena; final Title released it.');

 }finally{await browser.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
