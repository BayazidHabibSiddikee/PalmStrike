// Run against the production server without granting camera access.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4197/');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const cc0Response = process.env.PALMSTRIKE_EXPECT_CC0 === '1'
      ? page.waitForResponse(response => new URL(response.url()).pathname === '/animations/unarmed-cc0.glb',
        { timeout: 120000 }) : null;
    await page.addInitScript(() => {
      window.cameraRequests = 0;
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
        window.cameraRequests++;
        throw new Error('Camera intentionally unavailable');
      };
    });
    await page.goto(base.href);
    await page.locator('#ps-title-keyboard').click({ timeout: 90000 });
    assert.equal(await page.locator('#ps-title-keyboard').getAttribute('aria-pressed'), 'true');
    await page.locator('#ps-start-training').click();
    await page.waitForFunction(() => document.querySelector('.ps-title-screen')?.classList.contains('hidden'), null, { timeout: 90000 });
    for (const [key, drill] of [['j', 'leftPunch'], ['k', 'rightPunch'], ['l', 'block'], ['g', 'strongGuard']]) {
      await page.keyboard.down(key);
      await page.waitForFunction(name => document.querySelector('[data-drill="' + name + '"]')?.classList.contains('done'),
        drill, { timeout: 30000, polling: 250 });
      await page.keyboard.up(key);
      console.log('Completed', drill);
    }
    assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    if (cc0Response) assert.equal((await cc0Response).status(), 200);
    assert.deepEqual(errors, []);
    console.log('Keyboard training entered and completed four drills without camera access.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
