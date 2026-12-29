// Browser UI integration with deterministic local worker replies, NOT a real
// vision/accuracy or physical camera test. All capture/worker substitutions
// live in the Playwright test context; production has no test hooks.
const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

async function check(){
  const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
  const origin=new URL(base).origin;
  const args=process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
  const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args,headless:true});
  try{
    const page=await browser.newPage({viewport:{width:480,height:270},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    page.setDefaultTimeout(180000);
    const errors=[],blocked=[],modelFetches=[],fighterFetches=[];
    page.on('response',r=>{const path=new URL(r.url()).pathname;if(path.endsWith('.vrm'))fighterFetches.push([path,r.status()]);});
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    await page.route('**/*',async route=>{
      const url=route.request().url();
      if(url.startsWith('http')&&new URL(url).origin!==origin){blocked.push(url);return route.abort('blockedbyclient');}
      if(url.startsWith(origin+'/hand-ai/'))modelFetches.push(url);
      return route.continue();
    });
    await page.addInitScript(()=>{
      localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true}));
      const fixture=window.cameraRecoveryFixture={requests:0,workers:0,terminated:0,tracks:[],slow:false,
        sizes:[],fastReplies:0,slowReplies:0,resumeStart:null,resumeCounts:[],lateReplies:0};
      const NativeWorker=window.Worker;
      const nativeBitmap=window.createImageBitmap.bind(window);
      window.createImageBitmap=(video,...args)=>{
        if(video instanceof HTMLVideoElement&&video.srcObject instanceof MediaStream){
          const opts=args[0]||{}, width=opts.resizeWidth||video.videoWidth,height=opts.resizeHeight||video.videoHeight;
          return Promise.resolve({width,height,close:()=>{}});
        }
        return nativeBitmap(video,...args);
      };
      const hand=(x,label)=>{
        const lm=Array.from({length:21},()=>({x:1-x,y:.65,z:0,visibility:1}));
        lm[0].y=.75;
        for(const i of [6,10,14,18])lm[i].y=.61;
        for(const i of [8,12,16,20])lm[i].y=.46;
        return {lm,cat:[{categoryName:label,displayName:label,score:.95,index:0}]};
      };
      const pair=[hand(.35,'Right'),hand(.65,'Left')];
      window.Worker=class{
        constructor(url,options){
          if(!String(url).includes('handTracking.worker'))return new NativeWorker(url,options);
          fixture.workers++;this.closed=false;this.onmessage=null;this.onerror=null;this.onmessageerror=null;
        }
        postMessage(data){
          if(data.kind==='init'){queueMicrotask(()=>this.onmessage?.({data:{kind:'ready'}}));return;}
          if(data.kind!=='frame')throw Error('Unexpected hand worker message');
          fixture.sizes.push([data.bitmap.width,data.bitmap.height]);data.bitmap.close();
          const slow=fixture.slow;
          const deliver=()=>{
            if(this.closed){fixture.lateReplies++;return;}
            if(slow)fixture.slowReplies++;else fixture.fastReplies++;
            this.onmessage?.({data:{kind:'result',id:data.id,landmarks:pair.map(h=>h.lm),handedness:pair.map(h=>h.cat)}});
          };
          if(slow)setTimeout(deliver,650);else queueMicrotask(deliver);
        }
        terminate(){if(!this.closed){this.closed=true;fixture.terminated++;}}
      };
      navigator.mediaDevices.getUserMedia=async options=>{
        if(options.audio!==false)throw Error('Unexpected microphone request');
        fixture.requests++;
        const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
        const ctx=canvas.getContext('2d');let frame=0;
        const draw=()=>{ctx.fillStyle=frame++%2?'#777':'#666';ctx.fillRect(0,0,640,480);};
        draw();const stream=canvas.captureStream(30),track=stream.getVideoTracks()[0];fixture.tracks.push(track);
        const timer=setInterval(()=>{if(track.readyState==='ended')clearInterval(timer);else draw();},33);
        return stream;
      };
      // Record the actual modal visibility transition after the test switches
      // back to fast replies, without polling a game-internal object.
      const observer=new MutationObserver(()=>{
        const modal=document.querySelector('.ps-modal-backdrop');
        if(modal&&fixture.resumeStart!==null&&modal.classList.contains('hidden')){
          fixture.resumeCounts.push(fixture.fastReplies-fixture.resumeStart);fixture.resumeStart=null;
        }
      });
      observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
    });
    await page.goto(base,{waitUntil:'domcontentloaded'});
    await page.locator('#ps-boot').waitFor({state:'detached'});
    const title=page.locator('.ps-simple-title'),modal=page.locator('.ps-modal-backdrop');
    await title.waitFor();
    assert.equal(await page.locator('#ps-open-vrm').count(),0);
    assert.equal(await page.locator('#ps-open-roster').count(),0);
    assert.equal(fighterFetches.length,0,'Preferred fighters must not load before Enter');
    await page.locator('#ps-start-duel').tap();
    await title.waitFor({state:'hidden'});
    await page.locator('.ps-hud-top').waitFor();
    await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='2 HANDS');
    assert.deepEqual(fighterFetches.sort(),[['/preferred-fighters/dress-style.vrm',200],['/preferred-fighters/space-suit.vrm',200]]);
    assert.match(await page.locator('#ps-p-name').textContent(),/dress style/i);
    assert.match(await page.locator('#ps-e-name').textContent(),/space suit/i);
    const arena=await page.locator('#ps-arena-sub').textContent();
    assert.ok(arena&&!arena.includes('TRAINING VILLAGE'));
    console.log('Exact two VRM downloads, preferred displayed fighter names and random combat arena verified.');
    console.log('Mocked detector: entered real production arena and received visible two-hand UI.');
    if(process.env.PALMSTRIKE_CAPTURE_DIR){
      fs.mkdirSync(process.env.PALMSTRIKE_CAPTURE_DIR,{recursive:true});
      await page.screenshot({path:path.join(process.env.PALMSTRIKE_CAPTURE_DIR,'preferred-camera-arena.png')});
    }
    await page.evaluate(()=>{window.cameraRecoveryFixture.slow=true;});
    await modal.waitFor({state:'visible'});
    assert.match(await page.locator('#ps-modal-title').textContent(),/PAUSED/i);
    await page.getByRole('button',{name:/Waiting for fresh camera frames/}).waitFor();
    await page.waitForFunction(()=>window.cameraRecoveryFixture.slowReplies>=3);
    assert.equal(await page.locator('#ps-pip-hands').textContent(),'0 HANDS');
    const before=await page.evaluate(()=>({requests:window.cameraRecoveryFixture.requests,workers:window.cameraRecoveryFixture.workers,terminated:window.cameraRecoveryFixture.terminated}));
    assert.deepEqual(before,{requests:1,workers:1,terminated:0});
    console.log('Successful late replies paused solo play with neutral hands; no permission or worker restart.');
    await page.evaluate(()=>{const f=window.cameraRecoveryFixture;f.resumeStart=f.fastReplies;f.slow=false;});
    await modal.waitFor({state:'hidden'});
    await page.waitForFunction(()=>window.cameraRecoveryFixture.resumeCounts.length>0);
    const after=await page.evaluate(()=>({resumeCounts:window.cameraRecoveryFixture.resumeCounts,requests:window.cameraRecoveryFixture.requests,workers:window.cameraRecoveryFixture.workers}));
    assert.ok(after.resumeCounts[0]>=3,'Solo resumed before three fresh results');
    assert.equal(after.requests,1);assert.equal(after.workers,1);
    console.log('Fresh recovery resumed through the actual modal only after at least three replies.');
    await page.evaluate(()=>{window.cameraRecoveryFixture.slow=true;});
    await modal.waitFor({state:'visible'});
    await page.getByRole('button',{name:'Title',exact:true}).tap();
    await title.waitFor();
    await page.waitForFunction(()=>window.cameraRecoveryFixture.tracks.every(t=>t.readyState==='ended'));
    await page.waitForTimeout(800);
    assert.ok(await title.isVisible());
    const stopped=await page.evaluate(()=>({requests:window.cameraRecoveryFixture.requests,workers:window.cameraRecoveryFixture.workers,terminated:window.cameraRecoveryFixture.terminated}));
    assert.deepEqual(stopped,{requests:1,workers:1,terminated:1});
    assert.deepEqual(blocked,[]);assert.deepEqual(modelFetches,[]);assert.deepEqual(errors,[]);
    console.log('Title cancelled recovery and ended the stream; no late reopen, remote requests or real detector fetch.');
  }finally{await browser.close();}
}
check().catch(error=>{console.error(error);process.exitCode=1;});
