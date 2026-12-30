const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core'),fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const frames=JSON.parse(await fs.readFile(process.env.REPLAY,'utf8'));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
 try{
  const p=await browser.newPage({viewport:{width:800,height:450}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.on('console',m=>{if(m.type()==='error'&&/SCRIPT ERROR|Invalid|Parse Error/.test(m.text()))errors.push(m.text())});
  await p.addInitScript(()=>{window.report=[];window.palmstrikeRigReport=raw=>window.report.push(JSON.parse(raw))});
  await p.goto('http://127.0.0.1:4195/');
  await p.waitForFunction(()=>window.palmstrikeRigReady&&window.palmstrikeRigArenaReady==='mountain_dojo',null,{timeout:90000});
  let seq=0;
  async function deliver(frame){
   const packet={...frame,seq:++seq};
   await p.evaluate(packet=>window.palmstrikeRigOnline(JSON.stringify(packet)),packet);
   await p.waitForFunction(seq=>window.report.some(x=>x.kind==='online_ack'&&x.seq===seq),seq,{timeout:15000});
   return p.evaluate(seq=>window.report.find(x=>x.kind==='online_ack'&&x.seq===seq),seq);
  }
  let result=[];
  for(let i=0;i<frames.length;i++){
   const state=await deliver(frames[i]);result.push(state);
   if(i===0)await p.waitForFunction(id=>window.palmstrikeRigArenaReady===id,frames[i].arena,{timeout:90000});
   if(i===2||i===4){
    assert.equal(state.spell_count,1);
    await p.waitForTimeout(150);
    await p.screenshot({path:path.join(process.env.OUT,'chi-cast-'+i+'.png')});
   }
   if(i===3||i===5){assert.equal(state.health[1],i===3?70:55);assert.equal(state.impact_count,i===3?1:2)}
   console.log('replay '+i,JSON.stringify(state));
  }
  const duplicate=await deliver(frames.at(-1));assert.equal(duplicate.impact_count,2);
  const events=await p.evaluate(()=>window.report.filter(x=>x.kind==='online_chi_impact'));
  assert.deepEqual(events.map(e=>e.damage),[30,15]);assert.deepEqual(errors,[]);
  await fs.writeFile(path.join(process.env.OUT,'chi-browser-replay.json'),JSON.stringify({result,events,errors},null,2));console.log('REAL WORKER SNAPSHOTS → GODOT WASM CHI PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
