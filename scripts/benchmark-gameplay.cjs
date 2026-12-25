// Host-only browser benchmark. Uses synthetic camera input and reports RAF timing.
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(30000);
    page.setDefaultNavigationTimeout(45000);
    const baseUrl=process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/';
    console.log(`Opening production build at ${baseUrl}`);
    await page.goto(baseUrl,{waitUntil:'domcontentloaded'});
    await page.locator('#ps-start-duel').click();
    console.log('Waiting for Sword Duel round 1');
    await page.locator('#ps-round-lbl').filter({ hasText: /round\s*1/i }).waitFor({ timeout: 120000 });
    console.log('Round 1 ready; warming up for 2 seconds');
    // Warm up the scene before measuring. RAF intervals include browser scheduling.
    await page.waitForTimeout(2000);
    const sampleCount=180,collectionTimeoutMs=60000;
    await page.evaluate(()=>{
      window.__palmstrikeRafBenchmark={intervals:[],startedAt:performance.now()};
    });
    let timeout;
    const completed=await Promise.race([page.evaluate(({sampleCount}) => new Promise(resolve => {
      let previous = 0;
      const tick = time => {
        const intervals=window.__palmstrikeRafBenchmark.intervals;
        if (previous) intervals.push(time - previous);
        previous = time;
        if (intervals.length < sampleCount) return requestAnimationFrame(tick);
        resolve(true);
      };
      requestAnimationFrame(tick);
    }),{sampleCount}),new Promise(resolve=>{
      timeout=setTimeout(()=>resolve(false),collectionTimeoutMs);
    })]).finally(()=>clearTimeout(timeout));
    const result=await page.evaluate(complete=>{
      const state=window.__palmstrikeRafBenchmark,intervals=state?.intervals??[],sorted=[...intervals].sort((a,b)=>a-b);
      const mean=intervals.length?intervals.reduce((sum,n)=>sum+n,0)/intervals.length:null;
      const percentile=p=>sorted.length?sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]:null;
      return {complete,samples:intervals.length,expectedSamples:180,elapsedMs:performance.now()-(state?.startedAt??performance.now()),
        meanFps:mean?1000/mean:null,medianMs:percentile(0.5),p95Ms:percentile(0.95),maxMs:sorted.at(-1)??null,
        over50Ms:intervals.filter(n=>n>50).length,viewport:[innerWidth,innerHeight],visibility:document.visibilityState};
    },completed);
    console.log(JSON.stringify({ environment: 'headless Chromium / simulated camera / SwiftShader', ...result }, null, 2));
    if(!result.complete)process.exitCode=2;
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
