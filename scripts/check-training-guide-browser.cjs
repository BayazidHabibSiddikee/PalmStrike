// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: [
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  ] });
  try {
    const page = await browser.newPage({ viewport: { width: 680, height: 760 }, permissions: ['camera'] });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-start-training').click({ timeout: 90000 });
    await page.locator('#ps-training-card').waitFor({ timeout: 90000 });
    assert.equal(await page.locator('#ps-training-progress').innerText(), '0 / 5');
    assert.match(await page.locator('#ps-training-instruction').innerText(), /left fist/);
    assert.equal(await page.locator('#ps-training-details').getAttribute('open'), null);
    await page.locator('#ps-training-details summary').click();
    assert.ok(await page.locator('#ps-training-reset').isVisible());
    await page.locator('#ps-training-reset').click();
    assert.equal(await page.locator('#ps-training-progress').innerText(), '0 / 5');
    console.log('Compact production training guide passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
