const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' });
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const waitMode = mode => page.waitForFunction(expected =>
      document.documentElement.dataset.visualComfort === expected, mode, { polling: 500 });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await waitMode('standard');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitMode('reduced');
    await page.locator('#ps-open-settings').click();
    const select = page.locator('#ps-visual-comfort');
    assert.equal(await select.inputValue(), 'system');
    await select.selectOption('reduced');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await waitMode('reduced');
    await page.reload();
    await waitMode('reduced');
    await page.locator('#ps-open-settings').click();
    assert.equal(await select.inputValue(), 'reduced');
    await select.selectOption('system');
    await waitMode('standard');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitMode('reduced');
    assert.deepEqual(errors, []);
    console.log('Visual comfort preference, persistence and live system changes verified.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
