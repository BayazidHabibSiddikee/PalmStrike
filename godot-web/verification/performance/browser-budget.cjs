const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core'),fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
 try{
  const p=await browser.newPage({viewport:{width:640,height:360}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.on('console',m=>{if(m.type()==='error'&&/SCRIPT ERROR|Invalid|Parse Error/.test(m.text()))errors.push(m.text())});
  await p.addInitScript(()=>{window.report=[];window.palmstrikeRigReport=raw=>window.report.push(JSON.parse(raw))});
  await p.goto('http://127.0.0.1:4196/');
  await p.waitForFunction(()=>window.palmstrikeRigReady&&window.palmstrikeRigArenaReady==='mountain_dojo',null,{timeout:90000});
  const select=p.getByLabel('Graphics quality');
  await select.selectOption('Cinematic');
  await p.evaluate(()=>window.palmstrikeRigOnline(JSON.stringify({v:1,kind:'state',seq:1,match:'perf-test',phase:'fighting',arena:'amber_aqueduct',round:1,countdown:0,transition:0,a:[0,.9,Math.PI,100,30,false,'none',0,false,false,false],b:[0,-.9,0,100,30,false,'none',0,false,false,false]})));
  await p.waitForFunction(()=>window.palmstrikeRigArenaReady==='amber_aqueduct',null,{timeout:90000});
  async function sample(mode,expected){
   await select.selectOption(mode);
   await p.waitForFunction(level=>window.palmstrikeRigQualityLevel===level,expected,{timeout:15000});
   await p.evaluate(()=>window.report=window.report.filter(x=>x.kind!=='render_budget'));
   await p.waitForFunction(level=>window.report.filter(r=>r.kind==='render_budget'&&r.level===level).length>=3,expected,{timeout:25000});
   const out=await p.evaluate(level=>({frames:window.report.filter(r=>r.kind==='render_budget'&&r.level===level).slice(-3),quality:window.report.filter(r=>r.kind==='render_quality'&&r.level===level).at(-1),arena:window.palmstrikeRigArenaReady}),expected);
   await p.screenshot({path:path.join(process.env.OUT,mode.toLowerCase()+'.png')});
   assert.equal(out.arena,'amber_aqueduct');console.log(mode,JSON.stringify(out));return out;
  }
  const cinematic=await sample('Cinematic','Cinematic');
  const smooth=await sample('Smooth','Smooth');
  const restore=await sample('Cinematic','Cinematic');
  assert.equal(cinematic.quality.shadows,true);assert.equal(smooth.quality.shadows,false);assert.equal(restore.quality.shadows,true);
  assert.ok(Math.abs(smooth.quality.scale-.65)<.001);assert.equal(restore.quality.scale,1);
  // Auto should release expensive graphics during sustained detector pressure.
  await select.selectOption('Auto');
  const pressure=()=>window.palmstrikeRigPressure(320);
  await p.evaluate(()=>{window.pressureTimer=setInterval(()=>window.palmstrikeRigPressure(320),500)});
  await p.waitForFunction(()=>window.palmstrikeRigQualityLevel==='Smooth',null,{timeout:25000});
  await p.evaluate(()=>clearInterval(window.pressureTimer));
  assert.equal(await p.evaluate(()=>window.palmstrikeRigArenaReady),'amber_aqueduct');
  assert.deepEqual(errors,[]);
  const summary={cinematic,smooth,restore,autoPressure:true,errors};
  await fs.writeFile(path.join(process.env.OUT,'browser-budget.json'),JSON.stringify(summary,null,2));
  console.log('BROWSER RENDER BUDGET PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
