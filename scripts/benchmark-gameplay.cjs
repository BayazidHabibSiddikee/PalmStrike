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
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-start-duel').click();
    await page.locator('#ps-round-lbl').filter({ hasText: /round\s*1/i }).waitFor({ timeout: 120000 });
    // Warm up the scene before measuring. RAF intervals include browser scheduling.
    await page.waitForTimeout(2000);
    const result = await page.evaluate(() => new Promise(resolve => {
      const intervals = [];
      let previous = 0;
      const tick = time => {
        if (previous) intervals.push(time - previous);
        previous = time;
        if (intervals.length < 180) return requestAnimationFrame(tick);
        const sorted = [...intervals].sort((a, b) => a - b);
        const mean = intervals.reduce((sum, n) => sum + n, 0) / intervals.length;
        const percentile = p => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
        resolve({ samples: intervals.length, meanFps: 1000 / mean,
          medianMs: percentile(0.5), p95Ms: percentile(0.95),
          maxMs: sorted[sorted.length - 1], over50Ms: intervals.filter(n => n > 50).length,
          viewport: [innerWidth, innerHeight], visibility: document.visibilityState });
      };
      requestAnimationFrame(tick);
    }));
    console.log(JSON.stringify({ environment: 'headless Chromium / simulated camera / SwiftShader', ...result }, null, 2));
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
