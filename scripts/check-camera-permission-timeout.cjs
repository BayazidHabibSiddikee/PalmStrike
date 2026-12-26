// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-fake-device-for-media-stream'] });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      const timeout = window.setTimeout.bind(window);
      window.setTimeout = (fn, delay, ...args) => timeout(fn, delay === 30_000 ? 1000 : delay, ...args);
      window.__cameraStops = 0;
      navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
        window.__grantCamera = () => resolve({ getTracks: () => [{ stop: () => window.__cameraStops++ }] });
      });
    });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-start-duel').click({ timeout: 90000 });
    await page.locator('#ps-camera-error').filter({ hasText: /permission timed out/i }).waitFor({ timeout: 90000 });
    assert.match(await page.locator('#ps-title-cam').innerText(), /retry camera/i);
    await page.evaluate(() => window.__grantCamera());
    await page.waitForFunction(() => window.__cameraStops === 1);
    assert.ok(await page.locator('#ps-start-duel').isVisible());
    console.log('Stalled camera permission returns to title and stops a late stream.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
