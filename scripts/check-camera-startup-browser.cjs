// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: [
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  ] });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const errors = [];
    const responses = [];
    const expectedBase = process.env.PALMSTRIKE_EXPECT_BASE;
    page.on('response', response => responses.push({ url: response.url(), status: response.status() }));
    page.on('pageerror', error => errors.push(error.message));
    await page.goto((process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173') + '/');
    await page.locator('#ps-start-duel').click({ timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('.ps-title-screen')?.classList.contains('hidden') &&
      document.querySelector('#ps-pip-status')?.textContent?.includes('TRACKING'), null, { timeout: 120000 });
    assert.match(await page.locator('#ps-round-lbl').innerText(), /round\s*1/i);
    assert.match(await page.locator('#ps-round-score').innerText(), /P1 0 – 0 P2/);
    assert.match(await page.locator('#ps-round-announcement').textContent(), /Round 1\. Player 1: 0 wins\. Player 2: 0 wins\./);
    if (expectedBase) {
      const required = ['mediapipe/hand_landmarker.task', 'release-availability.json', 'vrm/long-hair.vrm'];
      const deadline = Date.now() + 30000;
      const hasAsset = path => responses.some(r => r.status === 200 && new URL(r.url).pathname === expectedBase + path);
      while (Date.now() < deadline && (!required.every(hasAsset) ||
        !responses.some(r => r.status === 200 && new URL(r.url).pathname.startsWith(expectedBase + 'vrm/') && new URL(r.url).pathname.endsWith('.vrm')))) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      assert.ok(required.every(hasAsset), 'Missing required deployment assets: ' + required.filter(path => !hasAsset(path)));
      assert.ok(responses.some(r => r.status === 200 && new URL(r.url).pathname.startsWith(expectedBase + 'vrm/') && new URL(r.url).pathname.endsWith('.vrm')), 'Bundled VRM did not load');
      const origin = new URL(page.url()).origin;
      const escaped = responses.filter(r => /^https?:/.test(r.url) && new URL(r.url).origin === origin &&
        !new URL(r.url).pathname.startsWith(expectedBase) && !new URL(r.url).pathname.startsWith('/api/'));
      assert.deepEqual(escaped, [], 'Requests escaped the deployment path');
    }
    assert.deepEqual(errors, []);
    console.log('Production Chromium camera startup entered the game');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
