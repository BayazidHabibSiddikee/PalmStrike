const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');const assert=require('node:assert/strict'),fs=require('fs');
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});let p;
try{
 p=await browser.newPage({viewport:{width:480,height:270}});
 p.on('console',m=>console.log(m.type(),m.text()));p.on('pageerror',e=>console.log('PAGE ERROR',String(e)));
 await p.addInitScript(()=>{window.report=[];window.palmstrikeRigReport=raw=>window.report.push(JSON.parse(raw));});
 await p.goto('http://127.0.0.1:4197/index.html');
 await p.waitForFunction(()=>window.palmstrikeRigReady===true&&window.report.some(x=>x.kind==='ready'&&x.vrm&&x.duel),null,{timeout:60000});
 await p.waitForFunction(()=>window.palmstrikeRigArenaReady==='mountain_dojo',null,{timeout:90000});
 await p.getByLabel('Graphics quality').selectOption('Smooth');
 await p.waitForFunction(()=>window.palmstrikeRigQualityLevel==='Smooth');
 await p.evaluate(async()=>{await import('/camera/fixture.js');await window.cameraFixture.start();});
 await p.waitForFunction(()=>window.cameraFixture.active,null,{timeout:20000});
 await p.evaluate(()=>{window.cameraFixture.mode='victory';window.cameraFixture.x=-20});
 await p.waitForFunction(()=>window.report.some(x=>x.kind==='duel_hit'&&x.actor===0&&x.move==='KICK'),null,{timeout:40000});
 await p.waitForTimeout(1000);
 await p.evaluate(()=>{window.cameraFixture.mode='thumb'});
 await p.waitForFunction(()=>window.cameraFixture.snapshot().handsDetected===1,null,{timeout:15000});
 await p.waitForTimeout(1000);
 await p.evaluate(()=>{window.cameraFixture.mode='victory'});
 await p.waitForFunction(()=>window.report.filter(x=>x.kind==='duel_hit'&&x.actor===0&&x.move==='KICK').length>=2,null,{timeout:35000});
 await p.waitForTimeout(1000);
 await p.evaluate(()=>{window.cameraFixture.mode='palms';window.cameraFixture.x=0});
 await p.waitForFunction(()=>window.cameraFixture.packets.some(x=>x.kind==='motion'&&x.z<-.1),null,{timeout:25000});
 await p.waitForFunction(()=>window.report.some(x=>x.kind==='pose_ack'&&x.position&&x.position[1]>.08),null,{timeout:25000});
 await p.evaluate(()=>{window.cameraFixture.mode='blank'});
 await p.waitForFunction(()=>window.report.slice(-10).some(x=>x.kind==='pose_ack'&&!x.tracking&&x.speed===0),null,{timeout:15000});
 const result=await p.evaluate(()=>{const f=window.cameraFixture;const out={report:window.report,packets:f.packets,isolated:crossOriginIsolated};f.stop();return out});
 const hits=result.report.filter(x=>x.kind==='duel_hit'&&x.actor===0);assert.deepEqual(hits.map(x=>[x.move,x.health[1],x.chi[0]]),[['KICK',83,18],['KICK',66,36]]);
 const summary={poses:result.report.filter(x=>x.kind==='pose_ack').length,hitHP:hits.map(x=>x.health[1]),motion:result.packets.filter(x=>x.kind==='motion').length,maxBack:Math.max(...result.report.filter(x=>x.kind==='pose_ack'&&x.position).map(x=>x.position[1])),isolated:result.isolated};
 fs.writeFileSync(process.env.RESULT,JSON.stringify({summary,...result},null,2));await p.screenshot({path:process.env.SHOT});console.log('SAME PAGE MEDIAPIPE+GODOT PASS',JSON.stringify(summary));
}catch(e){console.error(e);if(p)console.log('LAST',JSON.stringify(await p.evaluate(()=>({report:window.report.slice(-15),snapshot:window.cameraFixture?.snapshot?.(),packets:window.cameraFixture?.packets?.slice(-10),status:window.cameraFixture?.status}))));process.exitCode=1}
finally{await browser.close()}
})();
