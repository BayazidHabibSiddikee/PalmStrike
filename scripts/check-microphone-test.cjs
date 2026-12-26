// Chromium's synthetic microphone verifies the local preview lifecycle.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.testMicTracks = [];
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async constraints => {
        const stream = await original(constraints);
        if (constraints.audio && !constraints.video) window.testMicTracks.push(...stream.getAudioTracks());
        return stream;
      };
    });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-open-settings').click();
    await page.locator('#ps-microphone-test').click();
    await page.waitForFunction(() => document.querySelector('#ps-microphone-test-status')?.textContent?.includes('Speak to check'), null, { polling: 500 });
    await page.waitForFunction(() => document.querySelector('#ps-microphone-level')?.value > 0, null, { polling: 500 });
    assert.equal(await page.locator('#ps-microphone-test').getAttribute('aria-pressed'), 'true');
    await page.locator('#ps-cal-close').click();
    const tracks = await page.evaluate(() => window.testMicTracks.map(track => track.readyState));
    assert.ok(tracks.length > 0 && tracks.every(state => state === 'ended'));
    await page.locator('#ps-open-settings').click();
    assert.equal(await page.locator('#ps-microphone-test').getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, []);
    console.log('Synthetic microphone level and settings-close cleanup verified.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
