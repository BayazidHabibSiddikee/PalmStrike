// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const page = await browser.newPage();
    const baseUrl = process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173';
    const externalRequests = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (new URL(url).origin === new URL(baseUrl).origin) return route.continue();
      externalRequests.push(url);
      return route.abort();
    });
    await page.goto(baseUrl);
    await page.locator('#ps-open-settings').click({ timeout: 90000 });
    const mirrored = page.locator('#ps-camera-mirrored');
    assert.equal(await mirrored.isChecked(), false);
    await mirrored.check();
    assert.equal(await page.evaluate(() => localStorage.getItem('palmstrike_camera_mirrored_v1:')), 'true');
    // The game can keep optional rendering resources alive beyond DOM readiness.
    // Wait for the document and the settings control actually used below.
    await page.reload({ waitUntil: 'commit', timeout: 60000 });
    await page.locator('#ps-open-settings').waitFor({ state: 'visible', timeout: 60000 });
    await page.locator('#ps-open-settings').click({ timeout: 90000 });
    assert.equal(await mirrored.isChecked(), true);
    await mirrored.uncheck();
    assert.equal(await page.evaluate(() => localStorage.getItem('palmstrike_camera_mirrored_v1:')), null);
    assert.deepEqual(externalRequests, [], 'Startup must not require external assets');
    assert.deepEqual(errors, []);
    console.log('Production startup and camera settings persistence passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
