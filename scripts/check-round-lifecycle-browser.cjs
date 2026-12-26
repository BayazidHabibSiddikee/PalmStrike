// Local development only. Inject a test handle into this browser's module response.
// This exercises the real round lifecycle with injected outcomes, not hit detection.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4190');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use a local development server');
  const browser = await chromium.launch({ headless: true, args: [
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  ] });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    await page.addInitScript(() => {
      // Limit software-renderer load during this lifecycle test.
      const frame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => window.setTimeout(() => frame(callback), 100);
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/src/index.ts*', async route => {
      const response = await route.fetch();
      const source = await response.text();
      const entry = 'xb.add(new PalmStrikeScript());';
      assert.ok(source.includes(entry), 'Expected Vite development module entry');
      await route.fulfill({ response, body: source.replace(entry,
        'const testGame = new PalmStrikeScript(); window.__palmstrikeTest = testGame; xb.add(testGame);') });
    });
    await page.goto(base.href);
    console.log('Local game loaded');
    await page.locator('#ps-start-duel').click({ timeout: 90000 });
    await page.waitForFunction(() => window.__palmstrikeTest?.phase === 'playing' &&
      document.querySelector('#ps-pip-status')?.textContent?.includes('TRACKING'), null, { timeout: 120000, polling: 500 });
    console.log('Entered local game');
    await page.evaluate(() => window.__palmstrikeTest.finishRound('p1'));
    await page.waitForFunction(() => window.__palmstrikeTest.phase === 'playing' &&
      window.__palmstrikeTest.roundNumber === 2, null, { timeout: 120000, polling: 1000 });
    // Advance the real simulation deterministically. Software-rendered browser
    // frames may otherwise take minutes to complete a short transition.
    const advance = () => page.evaluate(() => {
      const game = window.__palmstrikeTest;
      for (let i = 0; i < 60 && game.phase === 'round_transition'; i++) {
        game.updateSimulation(0.05, performance.now());
      }
      return { phase: game.phase, round: game.roundNumber };
    });
    assert.deepEqual(await advance(), { phase: 'playing', round: 2 });
    console.log('Round two reached');
    assert.match(await page.locator('#ps-round-score').innerText(), /P1 1 – 0 P2/);
    await page.evaluate(() => window.__palmstrikeTest.finishRound('p1', true));
    assert.match(await page.locator('#ps-round-banner-text').innerText(), /TIME/);
    assert.equal((await advance()).phase, 'victory');
    console.log('Timed victory reached');
    assert.equal(await page.evaluate(() => window.__palmstrikeTest.matchEndedByTime), true);
    await page.evaluate(() => window.__palmstrikeTest.startMatch('playing'));
    await page.waitForFunction(() => window.__palmstrikeTest.phase === 'playing');
    await page.evaluate(() => window.__palmstrikeTest.finishRound('p2'));
    assert.deepEqual(await advance(), { phase: 'playing', round: 2 });
    await page.evaluate(() => window.__palmstrikeTest.finishRound('p2'));
    assert.match(await page.locator('#ps-round-banner-text').innerText(), /DOWN/);
    assert.equal((await advance()).phase, 'defeat');
    assert.equal(await page.evaluate(() => window.__palmstrikeTest.matchEndedByTime), false);
    assert.deepEqual(errors, []);
    console.log('Local browser round lifecycle passed for timed victory and knockout defeat');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
