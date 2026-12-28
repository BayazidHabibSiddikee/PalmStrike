// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true, args: [
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  ] });
  try {
    const context = await browser.newContext({ permissions: ['microphone'] });
    await context.addInitScript(() => {
      window.microphoneRequests = 0;
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (...args) => { window.microphoneRequests++; return original(...args); };
    });
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
    await page.locator('#ps-open-settings').click();
    const select = page.locator('#ps-microphone-device');
    await page.waitForFunction(() => document.querySelector('#ps-microphone-device')?.options.length > 1, null, { polling: 500 });
    const id = await select.locator('option').nth(1).getAttribute('value');
    assert.ok(id);
    await select.selectOption(id);
    assert.equal(await page.evaluate(() => localStorage.getItem('palmstrike_microphone_device_v1')), id);
    assert.equal(await page.evaluate(() => window.microphoneRequests), 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#ps-open-settings').click();
    await page.waitForFunction(id => document.querySelector('#ps-microphone-device')?.value === id, id, { polling: 500 });
    console.log('Microphone preference persisted without opening the microphone.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
