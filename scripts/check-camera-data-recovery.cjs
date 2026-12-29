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
  const args=[...(process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader']),'--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'];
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
      const fixture=window.cameraRecoveryFixture={requests:0,workers:0,terminated:0,tracks:[],slow:false,empty:false,
        sizes:[],fastReplies:0,slowReplies:0,lateReplies:0};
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
            this.onmessage?.({data:{kind:'result',id:data.id,landmarks:fixture.empty?[]:pair.map(h=>h.lm),handedness:fixture.empty?[]:pair.map(h=>h.cat)}});
          };
          if(slow)setTimeout(deliver,650);else queueMicrotask(deliver);
        }
        terminate(){if(!this.closed){this.closed=true;fixture.terminated++;}}
      };
      const nativeGum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async options=>{
        if(options.audio!==false)throw Error('Unexpected microphone request');
        fixture.requests++;
        const stream=await nativeGum(options);fixture.tracks.push(...stream.getVideoTracks());
        return stream;
      };
    });
    await page.goto((()=>{const url=new URL(base);url.searchParams.set('tracking','worker');return url.href;})(),{waitUntil:'domcontentloaded'});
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
    // Empty timely results must not stop the game. Wait for the countdown
    // and prove the visible game clock advances with both hands out of view.
    await page.evaluate(()=>{window.cameraRecoveryFixture.empty=true;});
    await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='0 HANDS');
    const initial=Number(await page.locator('#ps-timer-val').textContent());
    await page.waitForFunction(initial=>Number(document.querySelector('#ps-timer-val')?.textContent)<initial,initial);
    assert.ok(await modal.isHidden());
    console.log('EMPTY HANDS: 0 hands, arena stays active, timer advanced.');
    await page.keyboard.press('Escape');
    await modal.waitFor({state:'visible'});
    await page.getByRole('button',{name:'Resume',exact:true}).click();
    await modal.waitFor({state:'hidden'});
    console.log('MANUAL PAUSE: resume works with zero hands.');
    // Late successful empty observations must not close the camera or open
    // a pause modal after the old 12-second recovery deadline.
    await page.evaluate(()=>{window.cameraRecoveryFixture.slow=true;});
    await page.waitForFunction(()=>window.cameraRecoveryFixture.slowReplies>=3);
    await page.waitForTimeout(14000);
    assert.ok(await modal.isHidden());
    const timer=Number(await page.locator('#ps-timer-val').textContent());
    await page.waitForFunction(timer=>Number(document.querySelector('#ps-timer-val')?.textContent)<timer,timer);
    const before=await page.evaluate(()=>({requests:window.cameraRecoveryFixture.requests,workers:window.cameraRecoveryFixture.workers,terminated:window.cameraRecoveryFixture.terminated}));
    assert.deepEqual(before,{requests:1,workers:1,terminated:0});
    console.log('SLOW EMPTY FRAMES: active after 14 seconds, clock advanced, no worker or camera restart.');
    await page.evaluate(()=>{const f=window.cameraRecoveryFixture;f.slow=false;f.empty=false;});
    await page.waitForFunction(()=>document.querySelector('#ps-pip-hands')?.textContent==='2 HANDS');
    assert.ok(await modal.isHidden());
    console.log('RETURNING HANDS: recovered within running round, no title or pause screen.');
    await page.keyboard.press('Escape');
    await modal.waitFor({state:'visible'});
    await page.getByRole('button',{name:'Exit to menu',exact:true}).click();
    await title.waitFor();
    await page.waitForFunction(()=>window.cameraRecoveryFixture.tracks.every(t=>t.readyState==='ended'));
    console.log('TITLE: all capture tracks stopped.');
    assert.deepEqual(blocked,[]);assert.deepEqual(modelFetches,[]);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
check().catch(error=>{console.error(error);process.exitCode=1;});
