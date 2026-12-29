// Actual MediaPipe blank camera and independent virtual WebSocket opponent.
// This verifies UI-to-network entry, not physical camera motion.
const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const {WebSocket}=require('ws');const assert=require('node:assert/strict');
const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
if(!/^http:\/\/127\.0\.0\.1(?::\d+)?\/$/.test(base))throw Error('Use a local test server.');
(async()=>{const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args:JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS||'["--enable-unsafe-swiftshader","--use-angle=swiftshader"]'),headless:true});
let peer;
try {
 const page=await browser.newPage({viewport:{width:600,height:340},deviceScaleFactor:1});page.setDefaultTimeout(90000);
 const states=[];let endpoint;
 page.on('pageerror',e=>console.error('PAGE ERROR',e.message));
 page.on('websocket',ws=>{if(ws.url().includes('/ws/arena')){endpoint=ws.url();ws.on('framereceived',f=>{try{const m=JSON.parse(f.payload);if(m.type==='room_state')states.push(m);}catch{}});}});
 await page.addInitScript(()=>{
   localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true}));
   navigator.mediaDevices.getUserMedia=async()=>{
     const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
     const c=canvas.getContext('2d');const draw=()=>{c.fillStyle='#b8b4aa';c.fillRect(0,0,320,240);};draw();setInterval(draw,33);return canvas.captureStream(30);
   };
 });
 await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('#ps-boot').waitFor({state:'detached'});
 await page.locator('#ps-find-opponent').click();
 await page.getByText('Finding an anonymous opponent…',{exact:true}).waitFor({timeout:90000});
 assert(endpoint&&endpoint.includes('action=random'));assert(!endpoint.includes('name=')&&!endpoint.includes('playerId='));
 await page.locator('#ps-cancel-matchmaking').waitFor({state:'visible'});
 console.log('Queued through UI:',endpoint.replace(/\?.*/, '?action=random'));
 peer=new WebSocket(base.replace(/^http/,'ws')+'ws/arena?action=random&mode=1v1&styleId=boxing');
 const otherState=[];peer.on('message',s=>{try{const m=JSON.parse(String(s));if(m.type==='room_state')otherState.push(m);}catch{}});
 await page.locator('.ps-simple-title').waitFor({state:'hidden',timeout:60000});
 const last=states.at(-1);const rival=otherState.at(-1);
 assert(last?.phase==='fighting'&&rival?.phase==='fighting');assert(last.anonymous&&rival.anonymous);
 assert.equal(last.roomCode,rival.roomCode);assert.equal(last.arenaId,rival.arenaId);assert(last.fighters.every(f=>f.name==='Anonymous Fighter'));
 const hands=await page.locator('#ps-pip-hands').textContent();assert(/0 HANDS/.test(hands||''));
 console.log('PASS: real blank camera, match starts in UI,',hands,last.arenaId,last.fighters.length,'fighters');
 peer.close();await page.locator('.ps-simple-title').waitFor({state:'visible',timeout:60000});
 console.log('PASS: remote departure returns to simple menu');
}finally{peer?.close();await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
