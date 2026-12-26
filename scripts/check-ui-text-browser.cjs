// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await page.route('**/*', route => new URL(route.request().url()).origin ===
      new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173').origin ? route.continue() : route.abort());
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173');
    await page.locator('#ps-open-settings').click({ timeout: 90000 });
    const size = page.locator('#ps-ui-text-size');
    assert.equal(await size.inputValue(), 'standard');
    await size.selectOption('large');
    assert.equal(await page.locator('html').getAttribute('data-ui-text-size'), 'large');
    await page.locator('#ps-cal-done').click();
    const title = await page.locator('.ps-title-screen').evaluate(el => ({
      width: el.clientWidth, scrollWidth: el.scrollWidth,
    }));
    assert.ok(title.scrollWidth <= title.width + 1, JSON.stringify(title));
    await page.reload();
    await page.locator('#ps-open-settings').click({ timeout: 90000 });
    assert.equal(await size.inputValue(), 'large');
    const dimensions = await page.locator('.ps-settings-card').evaluate(el => ({
      width: el.clientWidth, scrollWidth: el.scrollWidth,
    }));
    assert.ok(dimensions.scrollWidth <= dimensions.width + 1, JSON.stringify(dimensions));
    await size.selectOption('standard');
    assert.equal(await page.locator('html').getAttribute('data-ui-text-size'), 'standard');
    console.log('Mobile interface text size and persistence passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
