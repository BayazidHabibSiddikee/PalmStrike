// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.addInitScript(() => localStorage.setItem('palmstrike_save_v1', JSON.stringify({
      wins: 4, highScore: 1400,
      arcadeRun: { seed: 123, stage: 3, score: 900, difficulty: 'normal' },
      lastArcade: { seed: 456, score: 1400, difficulty: 'master', results: [
        { stage: 1, points: 300, playerRounds: 2, opponentRounds: 1 },
        { stage: 2, points: 400, playerRounds: 2, opponentRounds: 0 },
        { stage: 3, points: 350, playerRounds: 2, opponentRounds: 1 },
        { stage: 4, points: 350, playerRounds: 2, opponentRounds: 0 },
      ] },
    })));
    await page.goto((process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173') + '/');
    await page.waitForFunction(() => document.querySelector('#ps-arcade-label')?.textContent?.includes('Continue Arcade'),
      null, { timeout: 90000, polling: 250 });
    await page.locator('#ps-arcade-route-panel summary').click({ timeout: 90000 });
    assert.equal(await page.locator('#ps-arcade-route li').count(), 4);
    assert.equal(await page.locator('#ps-arcade-route li[data-status=complete]').count(), 2);
    assert.match(await page.locator('#ps-arcade-route li[aria-current=step]').innerText(), /3\. Sky Shrine.*\nSora · Tempest Monk · Tactics 2\.5\/3\nCurrent/);
    assert.match(await page.locator('#ps-arcade-current').innerText(), /Stage 3.*Sky Shrine.*900 points/);
    assert.match(await page.locator('#ps-arcade-label').innerText(), /Continue Arcade/i);
    await page.locator('#ps-arcade-route-panel summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#ps-arcade-route-panel').getAttribute('open'), null);
    await page.locator('#ps-arcade-history summary').click();
    assert.match(await page.locator('#ps-arcade-history-summary').innerText(), /Master.*1400 points/);
    assert.equal(await page.locator('#ps-arcade-history-stages li[data-status=complete]').count(), 4);
    assert.equal(await page.locator('#ps-arcade-history-stages [aria-current]').count(), 0);
    assert.match(await page.locator('#ps-arcade-history-stages li').first().innerText(), /300 pts.*2–1/);
    console.log('Production Chromium saved arcade route passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
