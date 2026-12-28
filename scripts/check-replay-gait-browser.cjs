// Exercise movement capture and replay seeking in the local development game.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4190/');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const frame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => window.setTimeout(() => frame(callback), 100);
    });
    await page.route('**/src/index.ts*', async route => {
      const response = await route.fetch();
      const source = await response.text();
      const entry = 'xb.add(new PalmStrikeScript());';
      assert.ok(source.includes(entry));
      await route.fulfill({ response, body: source.replace(entry,
        'const game = new PalmStrikeScript(); window.__replayGame = game; xb.add(game);') });
    });
    await page.goto(base.href);
    await page.locator('#ps-title-keyboard').click({ timeout: 90000 });
    await page.locator('#ps-start-duel').click();
    await page.waitForFunction(() => window.__replayGame?.phase === 'playing', null,
      { timeout: 90000, polling: 500 });
    const countdown = await page.evaluate(() => {
      const game = window.__replayGame;
      game.startMatch('playing');
      const number = () => document.querySelector('#ps-countdown-number').textContent;
      const values = [number()];
      const initial = [game.roundTimer, game.playerHp, game.enemyHp, game.playerStamina, game.playerPos.x, game.playerPos.z];
      for (let step = 0; step < 3; step++) {
        for (let i = 0; i < 20; i++) game.updateSimulation(0.05, performance.now());
        values.push(number());
      }
      const after = [game.roundTimer, game.playerHp, game.enemyHp, game.playerStamina, game.playerPos.x, game.playerPos.z];
      return { values, initial, after, hidden: document.querySelector('#ps-fight-countdown').classList.contains('hidden') };
    });
    assert.deepEqual(countdown.values, ['3', '2', '1', '']);
    assert.deepEqual(countdown.initial, countdown.after);
    assert.ok(countdown.hidden);
    console.log('Local 3–2–1 countdown froze combat and clock until FIGHT.');
    await page.keyboard.down('s');
    await page.waitForFunction(() => window.__replayGame.playerRig.getMovementDirection().moveZ < -0.5,
      null, { timeout: 30000, polling: 250 });
    await page.evaluate(() => {
      const game = window.__replayGame;
      for (let i = 0; i < 12; i++) game.captureReplayFrame(0.1, true);
    });
    // Finalize in the page so the recorder itself never crosses the browser boundary.
    await page.keyboard.up('s');
    const result = await page.evaluate(() => {
      const game = window.__replayGame;
      const replay = game.replayRecorder.finalize({ victory: true, playerRounds: 2, enemyRounds: 0,
        score: 0, hitsLanded: 0, hitsBlocked: 0, finalP1HpPct: 1 });
      if (!replay) throw new Error('Replay was not recorded');
      game.lastRecordedReplay = replay;
      const frame = replay.keyframes.find(f => f.p1.moveZ < -0.5);
      if (!frame) throw new Error('Backward movement was not captured');
      game.startReplayPlayback(replay.id);
      game.seekReplay(frame.t);
      return { direction: game.playerRig.getMovementDirection().moveZ, phase: game.phase };
    });
    assert.equal(result.phase, 'replay');
    assert.ok(result.direction < -0.5);
    assert.deepEqual(errors, []);
    console.log('Backward movement survived browser recording and replay seeking.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
