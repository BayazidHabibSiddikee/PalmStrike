const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
    const open = () => page.locator('#ps-open-settings').click();
    const profile = page.locator('#ps-graphics-profile');
    await open();
    await page.locator('#ps-graphics-quality').selectOption('low');
    await page.waitForFunction(() => document.querySelector('#ps-graphics-profile')?.textContent?.includes('0.75 · 512px'), null, { polling: 500 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await open();
    assert.equal(await page.locator('#ps-graphics-quality').inputValue(), 'low');
    await page.locator('#ps-graphics-quality').selectOption('high');
    await page.waitForFunction(() => document.querySelector('#ps-graphics-profile')?.textContent?.includes('1.00 · 1024px'), null, { polling: 500 });
    assert.match(await profile.textContent(), /1024px/);
    console.log('Graphics profiles applied and persisted in Chromium.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
