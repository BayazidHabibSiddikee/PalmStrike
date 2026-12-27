const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    const shaderErrors = [];
    page.on('console', message => {
      if (message.type() === 'error' && /shader|webgl|program error/i.test(message.text()))
        shaderErrors.push(message.text());
    });
    page.on('pageerror', error => shaderErrors.push(error.message));
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
    const open = () => page.locator('#ps-open-settings').click();
    const profile = page.locator('#ps-graphics-profile');
    await open();
    const scenery = page.locator('#ps-landscape');
    for (const name of ['harbor','canyon','city']) {
      await scenery.selectOption(name);
      assert.equal(await scenery.inputValue(), name);
      assert.equal(await page.evaluate(() => localStorage.getItem('palmstrike_landscape')), name);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)))));
    }
    await page.locator('#ps-graphics-quality').selectOption('low');
    await page.waitForFunction(() => document.querySelector('#ps-graphics-profile')?.textContent?.includes('0.75 · 512px'), null, { polling: 500 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await open();
    assert.equal(await scenery.inputValue(), 'city');
    await scenery.selectOption('original');
    assert.equal(await page.locator('#ps-graphics-quality').inputValue(), 'low');
    await page.locator('#ps-graphics-quality').selectOption('high');
    await page.waitForFunction(() => document.querySelector('#ps-graphics-profile')?.textContent?.includes('1.00 · 1024px'), null, { polling: 500 });
    assert.match(await profile.textContent(), /1024px/);
    assert.deepEqual(shaderErrors, [], 'arena shader or WebGL errors');
    console.log('Graphics profiles and all landscapes rendered without shader errors in Chromium.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
