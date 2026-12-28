// Real rehearsal browser: seed a synthetic keyframe recording into IndexedDB,
// then open it through the actual Replay Vault. No replay/model mocks; the
// negative case deliberately serves the other real fighter's bytes.
const {chromium}=require(process.env.PALMSTRIKE_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
async function check(){
  const {ORIGINAL_FIGHTERS}=await import('../src/originalFighterCatalog.ts');
  const [ronin,arcane]=ORIGINAL_FIGHTERS;
  const base=process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/';
  const origin=new URL(base).origin;
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname),'Local server only');
  const args=process.env.PALMSTRIKE_CHROMIUM_ARGS?JSON.parse(process.env.PALMSTRIKE_CHROMIUM_ARGS):['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
  const browser=await chromium.launch({executablePath:process.env.PALMSTRIKE_CHROMIUM_PATH||undefined,args,headless:true});
  const page=await browser.newPage({viewport:{width:680,height:420},deviceScaleFactor:1});
  const errors=[],requested=[];
  let tamper=false, watching=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.protocol.startsWith('http')&&url.origin!==origin)return route.abort('blockedbyclient');
    if(url.pathname.startsWith('/original-fighters/')&&watching){
      requested.push(url.pathname);
      if(tamper&&url.pathname===arcane.url)return route.fulfill({
        path:path.resolve(__dirname,'../dist-rehearsal',ronin.url.slice(1)),contentType:'model/gltf-binary'
      });
    }
    return route.continue();
  });
  try{
    await page.goto(new URL('/asset-credits.html',origin).href);
    const fighter=(x,z,yaw,anim='idle',animP=0)=>({x,z,yaw,hp:100,maxHp:100,chi:20,guard:0,anim,animP,speed:0,rounds:0});
    const keyframes=Array.from({length:25},(_,i)=>({t:i*.5,round:1,roundTimer:60-i*.5,banner:'',combo:0,enemyCombo:0,camZoom:0,shake:0,
      p1:fighter(-.6,0,Math.PI/2,i%3===1?'right_punch':i%3===2?'heavy_kick':'idle',.65),p2:fighter(.6,0,-Math.PI/2,i%3===1?'block':'idle',.5)}));
    const fixture={id:'original-fighter-reversed-test',createdAt:Date.now(),arenaId:'dark_arena',mode:'solo',difficulty:'normal',styleId:'boxing',
      gamePack:'hand_combat',playerName:arcane.name,opponentName:ronin.name,cast:{p1:arcane.sha256,p2:ronin.sha256},playerGi:0x191923,playerWrap:0x8c92a4,
      victory:true,playerRounds:2,enemyRounds:0,roundsPlayed:2,score:100,bestCombo:2,hitsLanded:2,hitsBlocked:0,parries:0,durationSec:12,highlightRating:80,starred:false,keyframes};
    await page.evaluate(async item=>{
      localStorage.setItem('palmstrike_save_v1',JSON.stringify({graphicsProfile:'smooth',muted:true,selectedArena:'training_village'}));
      const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('palmstrike_replays_v1',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('replays',{keyPath:'id'});
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
      await new Promise((resolve,reject)=>{const tx=db.transaction('replays','readwrite');tx.objectStore('replays').put(item);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();
    },fixture);
    await page.goto(base,{waitUntil:'domcontentloaded'});
    await page.locator('#ps-boot').waitFor({state:'detached',timeout:90000});
    await page.locator('#ps-tab-loadout').click();
    await page.locator('#ps-open-vrm').click();
    const defaults=async()=>{
      await page.waitForFunction(()=>document.querySelector('#ps-vrm-p1-name')?.textContent==='Ronin Zero'&&document.querySelector('#ps-vrm-p2-name')?.textContent==='Arcane Shade',null,{timeout:90000});
    };
    await defaults();
    // A normal Studio catalog selection also rejects wrong bytes before parsing
    // and leaves the player's prior fighter attached.
    watching=true;tamper=true;
    await page.locator('.ps-vrm-preset-btn[data-slot="p1"][data-vrm="arcane_shade"]').click();
    await page.waitForFunction(()=>document.querySelector('#ps-vrm-err')?.textContent.includes('Bundled fighter identity could not be verified'),null,{timeout:90000});
    await defaults();console.log('Corrupt catalog selection rejected; existing fighter preserved.');
    watching=false;tamper=false;requested.length=0;
    await page.locator('#ps-vrm-close').click();
    const openReplay=async()=>{
      await page.locator('#ps-tab-online').click();
      await page.locator('#ps-open-replays').click();
      await page.locator('.ps-rep-watch-btn').click();
      await page.locator('#ps-replay-bar').waitFor({state:'visible'});
      await page.waitForFunction(()=>document.querySelector('#ps-rep-seek')?.disabled===false,null,{timeout:90000});
    };
    const exitAndVerify=async()=>{
      await page.locator('#ps-rep-exit').click();
      await page.locator('.ps-title-screen').waitFor({state:'visible'});
      await page.locator('#ps-tab-loadout').click();
      await page.locator('#ps-open-vrm').click();
      await defaults();await page.locator('#ps-vrm-close').click();
    };
    watching=true;tamper=true;
    await openReplay();
    assert.ok((await page.locator('#ps-rep-cast-notice').textContent()).includes('Model identity could not be verified'));
    assert.equal(await page.locator('#ps-rep-clean').isEnabled(),false);
    assert.deepEqual(new Set(requested),new Set([arcane.url,ronin.url]));
    console.log('Wrong real VRM bytes rejected; clean view disabled.');
    watching=false;await exitAndVerify();
    requested.length=0;watching=true;tamper=false;
    await openReplay();
    assert.deepEqual(new Set(requested),new Set([arcane.url,ronin.url]));
    assert.equal(await page.locator('#ps-rep-cast-notice').textContent(),'');
    assert.equal(await page.locator('#ps-rep-clean').isEnabled(),true);
    assert.match(await page.locator('#ps-rep-bar-title').textContent(),/Arcane Shade.*Ronin Zero/i);
    // Actual replay seek UI exercises interpolation/retargeting on the exact pair.
    await page.locator('#ps-rep-play').click();
    await page.locator('#ps-rep-seek').evaluate(el=>{el.value='8';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
    await page.waitForFunction(()=>Number(document.querySelector('#ps-rep-seek').value)>=7.9);
    await page.locator('#ps-rep-clean').click();
    await page.keyboard.press('h');
    watching=false;await exitAndVerify();
    assert.deepEqual(errors,[]);
    console.log('Exact reversed cast restored; replay seek and clean view passed; selected default pair restored after both exits.');
  } finally{await browser.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
