const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

async function check() {
  fs.mkdirSync('arena-captures',{recursive:true});
  const browser = await chromium.launch({args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  const page = await browser.newPage({viewport:{width:1120,height:700}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',m=>{
    if(/GL_INVALID|INVALID_OPERATION|INVALID_VALUE|WebGLProgram: Shader Error|shader failed|GLSL.*error/i.test(m.text()))errors.push(m.text().slice(0,2000));
  });
  await page.addInitScript(()=>{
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
      wins:3,unlockedArenas:['training_village','dark_arena'],graphicsProfile:'cinematic'
    }));
  });
  page.setDefaultTimeout(120000);
  try {
    await page.goto('http://127.0.0.1:4173/');
    for(const [id,name] of [['mountain_dojo','Mountain Dojo'],['sky_shrine','Sky Shrine'],['amber_aqueduct','Amber Aqueduct'],['frostbell_monastery','Frostbell Monastery'],['dark_arena','Dark Arena']]){
      await page.locator('.ps-arena-chip').filter({hasText:name}).click();
      await page.waitForFunction(label=>document.querySelector('#ps-title-summary')?.textContent.includes(label),name.toUpperCase());
      const details=page.locator('.ps-optional-practice');
      if(await details.getAttribute('open')===null)await details.locator('summary').click();
      const initialCopies=await page.evaluate(()=>window.arenaStats.copies);
      await page.locator('#ps-start-practice').click();
      await page.locator('#ps-practice-pad').waitFor();
      // The fight viewpoint switch is distinct from webcam login/pause and
      // works in the unscored sandbox even when the camera is disabled.
      const viewpoint=page.locator('#ps-practice-viewpoint');
      const savedView=async()=>page.evaluate(()=>JSON.parse(localStorage.getItem('palmstrike_save_v1')).fightViewpoint || 'adaptive');
      const order=['adaptive','side','wide','tactical'];
      const labels=['Auto','Side','Wide','High'];
      for(let i=0;i<4;i++){
        const current=order.indexOf(await savedView()),next=(current+1)%order.length;
        await viewpoint.click();
        await page.waitForFunction(label=>document.querySelector('#ps-practice-viewpoint')?.textContent===label,'View: '+labels[next]);
        assert.equal(await savedView(),order[next]);
        await page.evaluate(async()=>{for(let i=0;i<8;i++)await new Promise(r=>requestAnimationFrame(r))});
      }
      const beforeKey=order.indexOf(await savedView());
      await page.keyboard.press('v');
      await page.waitForFunction(label=>document.querySelector('#ps-practice-viewpoint')?.textContent===label,'View: '+labels[(beforeKey+1)%order.length]);
      assert.equal(await savedView(),order[(beforeKey+1)%order.length]);
      console.log(name,'viewpoint switch',await savedView());
      const hp=()=>page.locator('#ps-e-hp').evaluate(el=>Number(el.textContent));
      const before=await hp();
      assert.ok(before>0);
      if(id!=='mountain_dojo'&&id!=='sky_shrine')await page.waitForFunction(()=>performance.getEntriesByType('resource').some(e=>e.name.endsWith('/obsidian-courtyard.glb')&&e.responseEnd>0));
      await page.evaluate(async()=>{for(let i=0;i<8;i++)await new Promise(r=>requestAnimationFrame(r))});
      await page.waitForFunction(()=>[...document.querySelectorAll('#ps-practice-pad button')].every(el=>{
        const box=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      }),null,{timeout:30000});
      assert.ok((await page.locator('#ps-title-summary').textContent()).includes(name.toUpperCase()));
      const stats=await page.evaluate(()=>window.arenaStats);
      console.log(name,'WebGL',stats);
      assert.ok(stats.surface && stats.shutter && stats.copies>initialCopies,'Expected weather and active cinematic frame capture');
      await page.screenshot({path:'arena-captures/'+id+'.png'});
      await page.keyboard.down('w');
      await page.evaluate(async()=>{for(let i=0;i<26;i++)await new Promise(r=>requestAnimationFrame(r))});
      await page.keyboard.up('w');
      await page.keyboard.down('j');
      try {
        await page.waitForFunction(h=>Number(document.querySelector('#ps-e-hp').textContent)<h,before,{polling:250,timeout:45000});
      } finally { await page.keyboard.up('j'); }
      console.log(name,'practice jab reduced HP',before,'to',await hp());
      await page.locator('#ps-practice-exit').click();
      await page.locator('.ps-title-screen').waitFor();
    }
    assert.deepEqual(errors,[]);
  } catch(error) {
    console.error(errors);
    await page.screenshot({path:'arena-captures/failure.png'}).catch(()=>{});
    throw error;
  } finally { await browser.close(); }
}
check().catch(error=>{console.error(error);process.exitCode=1});
