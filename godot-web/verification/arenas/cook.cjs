const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');const fs=require('fs'),path=require('path');
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});try{
 const page=await browser.newPage({acceptDownloads:true});page.on('pageerror',e=>console.log('PAGE',String(e)));page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type(),m.text())});
 await page.goto('http://127.0.0.1:4194/');await page.waitForFunction(()=>typeof window.cookArena==='function');
 const ids=await page.evaluate(()=>window.arenaIds);let report=[];
 for(const id of ids){const download=page.waitForEvent('download',{timeout:60000}).catch(e=>{console.log('Download failed',String(e));return null}),r=await page.evaluate(id=>window.cookArena(id),id);const d=await download;await d.saveAs(path.join(process.env.OUT,id+'.glb'));report.push(r);console.log(JSON.stringify(r));}
 fs.writeFileSync(path.join(process.env.OUT,'arena-manifest.json'),JSON.stringify(report,null,2));
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
