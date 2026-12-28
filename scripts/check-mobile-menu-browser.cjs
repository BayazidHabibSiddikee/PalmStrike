// Run against a production server with Playwright and Chromium installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 680, height: 900 }, { width: 1280, height: 720 }]) {
      const page = await browser.newPage({ viewport });
      try {
        await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173');
        await page.locator('#ps-tab-battle').waitFor({ timeout: 90000 });
        const cta = page.locator('#ps-quick-duel');
        assert.equal((await cta.textContent()).trim(), 'Find opponent');
        const start = await cta.boundingBox();
        assert.ok(start && start.height >= 48 && start.y >= 0 && start.y + start.height <= viewport.height);
        assert.ok(await page.locator('#ps-quick-friend').isVisible());
        assert.equal(await page.locator('.ps-control-card').getAttribute('open'), null);
        assert.equal(await page.locator('.ps-title-hero .ps-btn-primary').count(), 1);
        assert.equal(await page.locator('.ps-title-screen').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(17, 17, 20)');
        assert.ok(await page.locator('#ps-menu-heading').boundingBox().then(b => b && b.y >= viewport.height - 20),
          'Advanced menu must stay below the primary landing screen');
        await page.locator('#ps-mobile-options').click();
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'ps-menu-heading');
        await page.locator('#ps-mobile-start').click();
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'ps-quick-duel');
        assert.equal(await page.locator('.ps-title-screen').evaluate(el => el.scrollTop), 0);
        for (const id of ['ps-tab-battle', 'ps-tab-loadout', 'ps-tab-online', 'ps-tab-battle']) {
          const tab = page.locator('#' + id);
          await tab.click();
          assert.equal(await tab.getAttribute('aria-selected'), 'true');
          const box = await tab.boundingBox();
          assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= viewport.width + 1);
        }
        const arena = page.locator('.ps-arena-chip').first();
        await arena.scrollIntoViewIfNeeded();
        assert.ok((await arena.boundingBox())?.height >= 44);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
      } finally {
        await page.close();
      }
    }
    console.log('Mobile menu navigation and touch targets passed at four viewport widths.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
