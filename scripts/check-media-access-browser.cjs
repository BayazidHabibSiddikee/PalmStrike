// Verify deployed browser-context diagnostics against a local production build.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4178/');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use a local test server');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--no-proxy-server', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--host-resolver-rules=MAP palmstrike.test 127.0.0.1'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    const insecure = new URL(base);
    insecure.hostname = 'palmstrike.test';
    await page.goto(insecure.href);
    assert.equal(await page.evaluate(() => isSecureContext), false);
    await page.locator('#ps-title-cam').click({ timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('#ps-camera-error')?.textContent?.includes('HTTPS or localhost'));
    await page.locator('#ps-open-settings').click();
    await page.locator('#ps-microphone-test').click();
    await page.waitForFunction(() => document.querySelector('#ps-microphone-test-status')?.textContent?.includes('HTTPS or localhost'));

    const parent = new URL('/__media-policy-test', base);
    await page.route('**/__media-policy-test', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><iframe src="' + base.pathname + '" allow="camera \'none\'; microphone \'none\'" style="width:100vw;height:95vh"></iframe>',
    }));
    await page.goto(parent.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const frame = page.frameLocator('iframe');
    await frame.locator('#ps-title-cam').click({ timeout: 90000 });
    await frame.locator('#ps-camera-error').getByText('permissions policy', { exact: false }).waitFor({ timeout: 30000 });
    await frame.locator('#ps-open-settings').click();
    await frame.locator('#ps-microphone-test').click();
    await frame.locator('#ps-microphone-test-status').getByText('permissions policy', { exact: false }).waitFor({ timeout: 30000 });
    console.log('Camera and microphone diagnostics passed on insecure and policy-blocked pages.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
