const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');

async function check(){
 const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
 const origin=new URL(base).origin;
 const fixture=process.env.PALMSTRIKE_HAND_FIXTURE;
 if(!fixture)throw Error('Set PALMSTRIKE_HAND_FIXTURE to the official MediaPipe thumb_up.jpg test photo.');
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),
   '5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291');
 const args=process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
 const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:740,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  page.setDefaultTimeout(90000);
  const errors=[],assets=[],blocked=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error('page error',e.message);});
  page.on('console',m=>{if(m.type()==='error'&&!/ERR_BLOCKED_BY_CLIENT/.test(m.text()))console.log('browser error:',m.text().slice(0,300));});
  page.on('response',r=>{if(r.url().includes('/hand-ai/'))assets.push({url:r.url(),status:r.status(),mime:r.headers()['content-type']});});
  await page.route('**/*',r=>{
    const url=r.request().url();
    if(url===origin+'/__hand-fixture.jpg')return r.fulfill({path:fixture,contentType:'image/jpeg'});
    if(url.startsWith('http')&&new URL(url).origin!==origin){blocked.push(url);return r.abort('blockedbyclient');}
    return r.continue();
  });
  await page.addInitScript(()=>{
   localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true,selectedArena:'mountain_dojo'}));
   window.cameraFixture={requests:0,tracks:[],show:false,draws:0};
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
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
    const ctx=canvas.getContext('2d'),image=new Image();
    image.src='/__hand-fixture.jpg';await image.decode();
    let frame=0;
    const draw=()=>{
     ctx.fillStyle='#777';ctx.fillRect(0,0,320,240);
     if(window.cameraFixture.show){
       const scale=Math.min(320/image.width,240/image.height),w=image.width*scale,h=image.height*scale;
       ctx.drawImage(image,(320-w)/2,(240-h)/2,w,h);
     }
     ctx.fillStyle=frame++%2?'#777':'#888';ctx.fillRect(0,0,2,2);
    };
    draw();
    const stream=canvas.captureStream(16),track=stream.getVideoTracks()[0];
    window.cameraFixture.tracks.push(track);
    const interval=setInterval(()=>{if(track.readyState==='ended')clearInterval(interval);else draw();},65);
    return stream;
   };
  });
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.locator('#ps-boot').waitFor({state:'detached'});
  await page.evaluate(()=>{
    window.cameraFixture.sceneCanvas=[...document.querySelectorAll('canvas')].find(c=>!c.closest('#ps-ui-root')&&c.width>=500);
    if(!window.cameraFixture.sceneCanvas)throw Error('No scene canvas');
  });
  await page.waitForFunction(()=>window.cameraFixture.draws>0);
  const titleCam=page.locator('#ps-title-cam'),readiness=page.locator('#ps-camera-ready');
  assert.equal(await page.evaluate(()=>window.cameraFixture.requests),0);
  assert.equal(assets.length,0);
  console.log('Title: no webcam or AI asset download before explicit enable.');
  await titleCam.tap();
  await page.waitForFunction(()=>document.body.classList.contains('ps-camera-preflight'));
  await page.waitForFunction(()=>document.querySelector('#ps-title-cam')?.getAttribute('aria-pressed')==='true',null,{timeout:90000});
  console.log('Actual MediaPipe camera initialized:',await readiness.innerText());
  await page.waitForFunction(()=>document.querySelector('#ps-camera-ready')?.textContent.includes('Show a hand'));
  assert.equal(await readiness.getAttribute('data-ready'),'false');
  const drawCount=await page.evaluate(()=>window.cameraFixture.draws);
  const acquisitionStart=Date.now();
  await page.evaluate(()=>{window.cameraFixture.show=true;});
  await page.waitForFunction(()=>/(Hold your hand|Ready · (one|both) hand)/.test(document.querySelector('#ps-camera-ready')?.textContent||''),null,{timeout:90000});
  console.log('Real model detected a hand from the official static-photo stream:',await readiness.innerText());
  await page.waitForFunction(()=>document.querySelector('#ps-camera-ready')?.getAttribute('data-ready')==='true',null,{timeout:45000});
  const ready=await readiness.getAttribute('data-ready');
  console.log('Three fresh real detections reached ready in',Date.now()-acquisitionStart,'ms');
  assert.equal(await page.evaluate(()=>window.cameraFixture.draws),drawCount,'3D scene rendered during preflight');
  await page.evaluate(()=>{window.cameraFixture.show=false;});
  await page.waitForFunction(()=>document.querySelector('#ps-camera-ready')?.getAttribute('data-ready')==='false',null,{timeout:15000});
  console.log('Removing the hand revoked readiness.');
  await titleCam.tap();
  await page.waitForFunction(()=>document.querySelector('#ps-title-cam')?.textContent==='Enable Camera');
  assert.equal(await page.evaluate(()=>window.cameraFixture.tracks.every(t=>t.readyState==='ended')),true);
  assert.equal(await readiness.getAttribute('data-ready'),'false');
  await page.waitForFunction(previous=>!document.body.classList.contains('ps-camera-preflight')&&window.cameraFixture.draws>previous,drawCount);
  console.log('Camera stopped; native media track closed; 3D title rendering resumed.');
  const model=assets.find(a=>a.url.endsWith('/hand_landmarker.task')),wasm=assets.find(a=>a.url.endsWith('.wasm'));
  assert.ok(model&&model.status===200,'Missing local task');
  assert.ok(wasm&&wasm.status===200&&wasm.mime?.includes('application/wasm'),'Missing local WASM or incorrect MIME');
  assert.ok(!blocked.some(u=>u.includes('mediapipe')||u.includes('hand_landmarker')),'Unexpected model CDN network call');
  assert.deepEqual(errors,[]);
  console.log({localAssets:assets.map(a=>a.url.split('/hand-ai/')[1]),ready,externalRequestsBlocked:blocked.length});
 }finally{await browser.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
