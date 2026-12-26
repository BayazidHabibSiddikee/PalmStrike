// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.addInitScript(() => localStorage.setItem('palmstrike_save_v1', JSON.stringify({
      arcadeRun: { seed: 123, stage: 3, score: 900, difficulty: 'normal' },
    })));
    await page.goto((process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173') + '/');
    await page.locator('.ps-arcade-route summary').click({ timeout: 90000 });
    assert.equal(await page.locator('#ps-arcade-route li').count(), 4);
    assert.equal(await page.locator('#ps-arcade-route li[data-status=complete]').count(), 2);
    assert.match(await page.locator('#ps-arcade-route li[aria-current=step]').innerText(), /3\. Sky Shrine.*\nSora · Tempest Monk · Tactics 2\.5\/3\nCurrent/);
    assert.match(await page.locator('#ps-arcade-current').innerText(), /Stage 3.*Sky Shrine.*900 points/);
    assert.match(await page.locator('#ps-arcade-label').innerText(), /Continue Arcade/i);
    await page.locator('.ps-arcade-route summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.ps-arcade-route').getAttribute('open'), null);
    console.log('Production Chromium saved arcade route passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
