const { chromium } = require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const outputDir=process.env.PALMSTRIKE_CAPTURE_DIR || 'arena-captures';
const baseUrl=process.env.PALMSTRIKE_BROWSER_URL || 'http://127.0.0.1:4173/';
const browserArgs=process.env.PALMSTRIKE_CHROMIUM_ARGS ? JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS) :
  ['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const executablePath=process.env.PALMSTRIKE_CHROMIUM_PATH || undefined;

async function check() {
  fs.mkdirSync(outputDir,{recursive:true});
  const browser = await chromium.launch({executablePath,args:browserArgs,headless:true});
  const [width,height]=(process.env.PALMSTRIKE_VIEWPORT || '1120x700').split('x').map(Number);
  const profile=process.env.PALMSTRIKE_TEST_PROFILE || 'cinematic';
  const mobile=process.env.PALMSTRIKE_TOUCH==='1';
  const sweep=process.env.PALMSTRIKE_FAST_SWEEP==='1';
  const page = await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1});
  const errors=[];
  // The game must work with its own web assets. No real ad or provider calls
  // from an automated test, and no dependence on third-party CDN availability.
  const origin=new URL(baseUrl).origin;
  const external=[];
  await page.route('**/*', route=>{
    const url=route.request().url();
    if(url.startsWith('http') && new URL(url).origin!==origin){external.push(url);return route.abort('blockedbyclient');}
    return route.continue();
  });
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',m=>{
    if(/PalmStrike initialization error|An error occurred in script/i.test(m.text()))errors.push(m.text().slice(0,2000));
    if(/GL_INVALID|INVALID_OPERATION|INVALID_VALUE|WebGLProgram: Shader Error|shader failed|GLSL.*error/i.test(m.text()))errors.push(m.text().slice(0,2000));
  });
  await page.addInitScript(profile=>{
    // The settings dropdown is populated only when opened. Probe the renderer instead.
    const stats=window.arenaStats={surface:false,shutter:false,copies:0};
    const gl=WebGL2RenderingContext.prototype;
    const source=gl.shaderSource,copy=gl.copyTexSubImage2D;
    gl.shaderSource=function(shader,code){
      if(code.includes('psErosion')) stats.surface=true;
      if(code.includes('psHands')) stats.shutter=true;
      return source.call(this,shader,code);
    };
    gl.copyTexSubImage2D=function(...args){
      stats.copies++;
      return copy.apply(this,args);
    };
    localStorage.setItem('palmstrike_save_v1',JSON.stringify({
      wins:3,unlockedArenas:['training_village','dark_arena'],graphicsProfile:profile,muted:true
    }));
  },profile);
  page.setDefaultTimeout(45000);
  try {
    await page.goto(baseUrl,{waitUntil:'domcontentloaded'});
    await page.locator('#ps-boot').waitFor({state:'detached',timeout:60000});
    await page.locator('.ps-title-screen').waitFor({state:'visible'});
    console.log('Production title ready', await page.title(),width,height,profile);
    const titleSize=await page.locator('.ps-title-screen').evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth}));
    assert.ok(titleSize.scroll<=titleSize.client+1,'Title horizontal overflow');
    assert.ok(!external.some(u=>u.includes('XREmulatorsceneV5')),'Unexpected XR simulator network dependency');
    for(const [id,name] of [['mountain_dojo','Mountain Dojo'],['sky_shrine','Sky Shrine'],['amber_aqueduct','Amber Aqueduct'],['frostbell_monastery','Frostbell Monastery'],['dark_arena','Dark Arena']].filter(([id])=>!process.env.PALMSTRIKE_TEST_MAP||process.env.PALMSTRIKE_TEST_MAP===id)){
      console.log('Opening',name);
      const chip=page.locator('.ps-arena-chip').filter({hasText:name});
      const original=await chip.elementHandle();
      await page.waitForTimeout(250);
      assert.ok(await original.evaluate(el=>el.isConnected),'Arena chip replaced while interacting');
      if(mobile)await chip.tap();else await chip.click();
      console.log(name,'selected');
      await page.waitForFunction(label=>document.querySelector('#ps-title-summary')?.textContent.includes(label),name.toUpperCase());
      const details=page.locator('.ps-optional-practice');
      if(await details.getAttribute('open')===null)await details.locator('summary').click();
      const initialCopies=await page.evaluate(()=>window.arenaStats.copies);
      if(mobile)await page.locator('#ps-start-practice').tap();else await page.locator('#ps-start-practice').click();
      if(mobile&&width<height){
        await page.locator('#ps-landscape-gate').waitFor();
        await page.setViewportSize({width:height,height:width});
        await page.locator('#ps-landscape-continue').tap();
      }
      await page.locator('#ps-practice-pad').waitFor();
      console.log(name,'practice started');
      if(process.env.PALMSTRIKE_REHEARSAL==='1'){
        await page.waitForFunction(()=>document.querySelector('#ps-p-name')?.textContent.includes('RONIN ZERO')&&document.querySelector('#ps-e-name')?.textContent.includes('ARCANE SHADE'),null,{timeout:60000});
        console.log(name,'original VRM pair present');
      }
      // The fight viewpoint switch is distinct from webcam login/pause and
      // works in the unscored sandbox even when the camera is disabled.
      const viewpoint=page.locator('#ps-practice-viewpoint');
      const savedView=async()=>page.evaluate(()=>JSON.parse(localStorage.getItem('palmstrike_save_v1')).fightViewpoint || 'adaptive');
      const order=['adaptive','side','wide','tactical'];
      const labels=['Auto','Side','Wide','High'];
      for(let i=0;i<(sweep?1:4);i++){
        const current=order.indexOf(await savedView()),next=(current+1)%order.length;
        if(mobile)await viewpoint.tap();else await viewpoint.click();
        await page.waitForFunction(label=>document.querySelector('#ps-practice-viewpoint')?.textContent===label,'View: '+labels[next]);
        assert.equal(await savedView(),order[next]);
        await page.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r))});
      }
      if(!sweep){
        const beforeKey=order.indexOf(await savedView());
        await page.keyboard.press('v');
        await page.waitForFunction(label=>document.querySelector('#ps-practice-viewpoint')?.textContent===label,'View: '+labels[(beforeKey+1)%order.length]);
        assert.equal(await savedView(),order[(beforeKey+1)%order.length]);
      }
      console.log(name,'viewpoint switch',await savedView());
      const hp=()=>page.locator('#ps-e-hp').evaluate(el=>Number(el.textContent));
      const before=await hp();
      assert.ok(before>0);
      if(id!=='mountain_dojo'&&id!=='sky_shrine')await page.waitForFunction(()=>performance.getEntriesByType('resource').some(e=>e.name.endsWith('/obsidian-courtyard.glb')&&e.responseEnd>0));
      await page.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r))});
      await page.waitForFunction(()=>[...document.querySelectorAll('#ps-practice-pad button')].every(el=>{
        const box=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      }),null,{timeout:30000});
      assert.ok((await page.locator('#ps-title-summary').textContent()).includes(name.toUpperCase()));
      const stats=await page.evaluate(()=>window.arenaStats);
      console.log(name,'WebGL',stats);
      assert.ok(stats.surface,'Expected real arena material shader');
      if(profile==='cinematic')assert.ok(stats.shutter && stats.copies>initialCopies,'Expected active cinematic frame capture');
      else assert.equal(stats.copies,initialCopies,'Smooth mode must avoid cinematic framebuffer copy');
      await page.screenshot({path:path.join(outputDir,id+'-'+page.viewportSize().width+'x'+page.viewportSize().height+'-'+profile+'.png')});
      const samples=Number(process.env.PALMSTRIKE_SAMPLE_FRAMES||0);
      if(samples>1){
        const timing=await page.evaluate(async n=>{
          const intervals=[];let prior;
          for(let i=0;i<=n;i++){
            const now=await new Promise(r=>requestAnimationFrame(r));
            if(prior!==undefined)intervals.push(now-prior);prior=now;
          }
          intervals.sort((a,b)=>a-b);
          return {medianMs:intervals[Math.floor(intervals.length/2)],p95Ms:intervals[Math.ceil(intervals.length*.95)-1],
            canvas:[...document.querySelectorAll('canvas')].map(c=>[c.width,c.height])};
        },samples);
        console.log(name,'headless frame timing (not device FPS)',timing);
      }
      if(process.env.PALMSTRIKE_ROTATE==='1'){
        if(mobile){
          // Landscape-first: portrait rotation must suspend input, not move
          // the practice pad into a playable portrait layout.
          const current=page.viewportSize();
          if(current.width>current.height){
            await page.setViewportSize({width:current.height,height:current.width});
            await page.locator('#ps-landscape-gate').waitFor();
            assert.equal(await page.locator('#ps-ui-root').evaluate(el=>el.inert),true);
            await page.setViewportSize(current);
            await page.locator('#ps-landscape-gate').waitFor({state:'hidden'});
          }
        } else await page.setViewportSize({width:height,height:width});
        await page.waitForFunction(()=>[...document.querySelectorAll('#ps-practice-pad button')].every(el=>{
          const box=el.getBoundingClientRect();
          return box.width>0&&box.height>=34&&el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
        }));
        await page.screenshot({path:path.join(outputDir,id+'-'+page.viewportSize().width+'x'+page.viewportSize().height+'-'+profile+'-rotated.png')});
        console.log(name,'rotated layout: all control centers reachable');
      }
      if(!sweep){
      await page.keyboard.down('w');
      await page.evaluate(async()=>{for(let i=0;i<26;i++)await new Promise(r=>requestAnimationFrame(r))});
      await page.keyboard.up('w');
      await page.keyboard.down('j');
      try {
        await page.waitForFunction(h=>Number(document.querySelector('#ps-e-hp').textContent)<h,before,{polling:250,timeout:45000});
      } finally { await page.keyboard.up('j'); }
      console.log(name,'practice jab reduced HP',before,'to',await hp());
      }
      if(mobile)await page.locator('#ps-practice-exit').tap();else await page.locator('#ps-practice-exit').click();
      if(mobile&&width<height)await page.setViewportSize({width,height});
      await page.locator('.ps-title-screen').waitFor();
    }
    assert.deepEqual(errors,[]);
    console.log('External requests blocked during test:',external.length);
  } catch(error) {
    console.error(errors);
    await page.screenshot({path:path.join(outputDir,'failure.png')}).catch(()=>{});
    throw error;
  } finally { await browser.close(); }
}
check().catch(error=>{console.error(error);process.exitCode=1});
