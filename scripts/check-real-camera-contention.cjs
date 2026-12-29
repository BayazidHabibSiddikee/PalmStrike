// Real local MediaPipe worker + photo-fed MediaStream + production WebGL rendering.
// No real webcam or user video is captured. No detector/landmark/draw mocking.
// Supply licensed or your own JPEGs: one fist and a 320x240 two-fist composition.
// This is a diagnostic report because machine speed varies; it is not a physical-camera release gate.
const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');const fs=require('fs');
const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
(async()=>{const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args:process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader'],headless:true});
try{
 const page=await browser.newPage({viewport:{width:480,height:270},deviceScaleFactor:1});page.setDefaultTimeout(100000);
 page.on('pageerror',e=>console.error('pageerror',e.message));page.on('console',m=>{if(m.type()==='error')console.error('console',m.text().slice(0,200))});
 const imgs=Object.fromEntries(['fist','pair'].map(n=>{const path=process.env['PALMSTRIKE_REAL_'+n.toUpperCase()+'_IMAGE'];if(!path)throw Error('Set PALMSTRIKE_REAL_'+n.toUpperCase()+'_IMAGE to a user-authorized JPEG.');return [n,'data:image/jpeg;base64,'+fs.readFileSync(path).toString('base64')];}));
 await page.addInitScript(({imgs})=>{
   localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true}));
   // Test-only deterministic map selection; production remains random.
   Math.random=()=>.45;
   const f=window.realFixture={mode:'punch',data:[],orbs:0,maxTips:0,chargedTipsSeen:false};
   navigator.mediaDevices.getUserMedia=async()=>{
     const images={};await Promise.all(Object.entries(imgs).map(async([k,v])=>{let i=new Image();i.src=v;await i.decode();images[k]=i}));
     const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
     const c=canvas.getContext('2d');
     const stream=canvas.captureStream(30);
     const draw=()=>{
       c.fillStyle='#b8b4aa';c.fillRect(0,0,320,240);
       if(f.mode==='pair'){c.drawImage(images.pair,0,0,320,240);}
       else{
         const im=images.fist;
         const t=(performance.now()%2100)/2100;
         const scale=f.mode==='punch'?(t<.35?.7+t*.9:t<.6?1.015:1.015-(t-.6)*.7875):.85;
         const w=im.width*240/im.height*scale,h=240*scale;
         const offset=f.mode==='punch'?(t<.35?-32+t/.35*64:t<.6?32:32-(t-.6)/.4*64):0;
         c.drawImage(im,160-w/2+offset,(f.mode==='release'?185:120)-h/2,w,h);
       }
     };
     draw();setInterval(draw,33);return stream;
   };
 },{imgs});
 await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('#ps-boot').waitFor({state:'detached'});
 const gchunk=fs.readdirSync('dist-static-beta/assets').find(n=>/^gestureEngine-.*\.js$/.test(n));
 await page.evaluate(async name=>{const {GestureEngine}=await import('/assets/'+name);const original=GestureEngine.prototype.applyReading;GestureEngine.prototype.applyReading=function(...args){const r=original.apply(this,args);const s=this.getSnapshot(),t=this.getTiming(),f=window.realFixture;const tipRoot=document.querySelector('#ps-tracked-fingertips');const tips=tipRoot&&!tipRoot.hidden?[...tipRoot.children].filter(x=>!x.hidden):[];f.maxTips=Math.max(f.maxTips,tips.length);if(tips.some(x=>x.style.boxShadow&&x.style.boxShadow!=='none'))f.chargedTipsSeen=true;f.data.push({time:performance.now(),raw:t.rawHands,accepted:s.handsDetected,ms:t.processingMs,gap:t.cadenceMs,left:s.leftPose,right:s.rightPose,move:s.move,label:s.label,tips:tips.length});if(f.data.length>1000)f.data.shift();return r;};},gchunk);
 const chunk=fs.readdirSync('dist-static-beta/assets').find(n=>/^vrmAvatar-.*\.js$/.test(n));
 await page.evaluate(async name=>{const {VrmAvatarController}=await import('/assets/'+name);const original=VrmAvatarController.prototype.update;VrmAvatarController.prototype.update=function(...args){const r=original.apply(this,args);let root=this.group;while(root.parent)root=root.parent;let n=0;root.traverse(o=>{if(o.name==='Chi projectile'&&o.visible)n++});window.realFixture.orbs=Math.max(window.realFixture.orbs,n);return r;};},chunk);
 await page.locator('#ps-camera-practice').click();
 await page.locator('.ps-simple-title').waitFor({state:'hidden', timeout:100000});
 console.log('arena entered');
 const read=async()=>page.evaluate(()=>({data:window.realFixture.data.slice(-100),orbs:window.realFixture.orbs,maxTips:window.realFixture.maxTips,chargedTipsSeen:window.realFixture.chargedTipsSeen,chi:document.querySelector('#ps-compact-chi-label')?.textContent,hp:document.querySelector('#ps-e-hp')?.textContent}));
 await page.waitForFunction(()=>document.querySelector('#ps-compact-chi-label')?.textContent==='CHI 100%',null,{timeout:45000}).catch(()=>{});
 let a=await read();console.log('actual rendering',JSON.stringify(a));
 await page.evaluate(()=>{window.realFixture.data=[];window.realFixture.mode='pair';});
 await page.waitForFunction(()=>document.querySelector('#ps-compact-chi-label')?.textContent?.startsWith('CHI 50%'),null,{timeout:20000}).catch(()=>{});
 // Let the actual orbs finish travelling and apply their one hit.
 await page.waitForTimeout(1400);
 let b=await read();console.log('actual rendering first cast',JSON.stringify(b));
 await page.evaluate(()=>{window.realFixture.mode='release';window.realFixture.data=[];});await page.waitForTimeout(2000);
 await page.evaluate(()=>{window.realFixture.mode='pair';window.realFixture.data=[];});
 await page.waitForFunction(()=>document.querySelector('#ps-compact-chi-label')?.textContent==='CHI 0%',null,{timeout:20000}).catch(()=>{});await page.waitForTimeout(1400);
 let second=await read();console.log('actual rendering second cast',JSON.stringify(second));
 await page.evaluate(()=>{window.realFixture.mode='punch';window.realFixture.data=[];});await page.waitForFunction(()=>{const text=document.querySelector('#ps-compact-chi-label')?.textContent;return text&&text!=='CHI 0%'&&text!=='CHI 100%';},null,{timeout:20000}).catch(()=>{});
 let c=await read();console.log('actual rendering repeated punch',JSON.stringify(c));
 if(process.env.PALMSTRIKE_CAMERA_REPORT)fs.writeFileSync(process.env.PALMSTRIKE_CAMERA_REPORT,JSON.stringify({a,b,second,c},null,2));
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
