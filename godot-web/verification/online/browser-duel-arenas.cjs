const {Miniflare}=require(process.env.MINIFLARE_MODULE||'miniflare');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const output=path.resolve(process.env.WEB_ROOT||'output');
async function assets(req){
 const u=new URL(req.url);let name=u.pathname==='/'?'index.html':u.pathname.slice(1);
 // Online test uses the raw engine locally; compressed transport was tested separately.
 const file=name==='index.wasm'?process.env.RAW_WASM||path.join(output,'index.wasm'):path.resolve(output,name);
 if(name!=='index.wasm'&&!file.startsWith(output+path.sep))return new Response('Not found',{status:404});
 const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.png':'image/png','.task':'application/octet-stream','.pck':'application/octet-stream'}[path.extname(file)]||'application/octet-stream';
 try{return new Response(await fs.readFile(file),{headers:{'Content-Type':mime}})}catch{return new Response('Not found',{status:404})}
}
(async()=>{
 const mf=new Miniflare({modules:true,scriptPath:process.env.WORKER_PATH||'source/cloudflare/worker.js',compatibilityDate:'2026-07-30',durableObjects:{ROOMS:{className:'RoomHub',useSQLite:true}},bindings:{ANONYMOUS_ONLY:'1'},serviceBindings:{ASSETS:assets},port:4193,host:'127.0.0.1'});
 let browser,p1,p2;try{
  await mf.ready;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
  async function boot(){
   const p=await browser.newPage({viewport:{width:480,height:270}});
   p.on('pageerror',e=>console.log('PAGE ERROR',String(e)));p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE ERROR',m.text())});
   await p.addInitScript(()=>{window.report=[];window.palmstrikeRigReport=raw=>{window.report.push(JSON.parse(raw));if(window.report.length>3000)window.report.shift()}});
   await p.goto('http://127.0.0.1:4193/');
   await p.waitForFunction(()=>window.palmstrikeRigReady&&window.palmstrikeRigOnline&&window.palmstrikeRigRouteCamera,null,{timeout:60000});
   await p.getByRole('button',{name:'Find opponent'}).waitFor();
   await p.waitForFunction(()=>window.palmstrikeRigArenaReady==='mountain_dojo',null,{timeout:90000});
   return p;
  }
  p1=await boot();console.log('browser 1 ready');
  p2=await boot();console.log('browser 2 ready');
  await p1.getByRole('button',{name:'Find opponent'}).click();
  await p1.getByText('Enable camera first',{exact:true}).waitFor({timeout:5000});
  // Only the fixture bypasses the camera-ready gate. Both pages use the actual
  // WASM render and real existing room server/DO. Physical camera is not tested.
  await Promise.all([p1,p2].map(p=>p.evaluate(async()=>{window.palmstrikeRigCameraReady=()=>true;await window.palmstrikePrepareArenas()})));
  await p1.getByRole('button',{name:'Find opponent'}).click();
  await p1.waitForFunction(()=>window.report.some(x=>x.kind==='online_ack'&&!x.opponent),null,{timeout:15000});

  await p2.getByRole('button',{name:'Find opponent'}).click();
  const ready=p=>p.waitForFunction(()=>window.report.some(x=>x.kind==='online_ack'&&x.phase==='fighting'&&x.countdown===0&&x.opponent&&x.arena_ready),null,{timeout:90000});
  await Promise.all([ready(p1),ready(p2)]);console.log('paired and countdown finished');
  async function latest(p){return p.evaluate(()=>window.report.filter(x=>x.kind==='online_ack').at(-1))}
  const start1=await latest(p1),start2=await latest(p2);assert.equal(start1.arena,start2.arena);assert.deepEqual(start1.health,[100,100]);assert.deepEqual(start2.health,[100,100]);
  await p1.evaluate(()=>window.palmstrikeRigAction(JSON.stringify({v:1,seq:999,age_ms:0,action:'KICK'})));
  await p1.waitForTimeout(850);assert.deepEqual((await latest(p1)).health,[100,100]);
  await p1.evaluate(()=>window.palmstrikeRigRouteCamera(JSON.stringify({v:1,seq:1,age_ms:0,action:'KICK'})));
  await Promise.all([
   p1.waitForFunction(()=>window.report.some(x=>x.kind==='online_ack'&&x.health[1]===80),null,{timeout:10000}),
   p2.waitForFunction(()=>window.report.some(x=>x.kind==='online_ack'&&x.health[0]===80),null,{timeout:10000})]);
  console.log('server kick verified on both');await p2.waitForTimeout(1200);
  await p2.evaluate(()=>window.palmstrikeRigRouteCamera(JSON.stringify({v:1,seq:1,age_ms:0,action:'KICK'})));
  await Promise.all([
   p1.waitForFunction(()=>window.report.some(x=>x.kind==='online_ack'&&x.health[0]===80&&x.health[1]===80),null,{timeout:10000}),
   p2.waitForFunction(()=>window.report.some(x=>x.kind==='online_ack'&&x.health[0]===80&&x.health[1]===80),null,{timeout:10000})]);
  const both=[await latest(p1),await latest(p2)];
  await p2.getByRole('button',{name:'Leave'}).click();
  await p1.waitForFunction(()=>window.report.slice(-20).some(x=>x.kind==='online_ack'&&!x.opponent)||document.body.textContent.includes('Opponent disconnected'),null,{timeout:15000});
  assert.equal(start1.arena_ready,true);assert.equal(start2.arena_ready,true);const result={arena:start1.arena,start:[start1,start2],both,serverHP:20,departed:true,localDamageRejected:true};
  await fs.writeFile(process.env.RESULT,JSON.stringify(result,null,2));console.log('REAL WORKER TWO BROWSER PASS',JSON.stringify(result));
 }catch(e){console.error(e);for(const p of [p1,p2])if(p)console.log('LAST',JSON.stringify(await p.evaluate(()=>({last:window.report?.slice(-6),body:document.body.textContent.slice(-400)}))));process.exitCode=1}
 finally{if(browser)await browser.close();await mf.dispose()}
})();
