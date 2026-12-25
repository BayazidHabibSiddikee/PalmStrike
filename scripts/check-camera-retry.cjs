// Exercise permission denial and a subsequent successful start in Chromium.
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
    await page.addInitScript(() => {
      const media = navigator.mediaDevices;
      const original = media.getUserMedia.bind(media);
      let denied = false;
      media.getUserMedia = constraints => {
        if (!denied && constraints.video) {
          denied = true;
          return Promise.reject(new DOMException('Permission denied for test', 'NotAllowedError'));
        }
        return original(constraints);
      };
    });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    const start = page.locator('#ps-start-training');
    await start.click();
    await page.waitForFunction(() => document.querySelector('#ps-title-cam')?.textContent === 'Cam: Denied');
    assert.equal(await page.locator('#ps-training-card').isVisible(), false);
    await start.click();
    await page.locator('#ps-training-card').waitFor({ timeout: 120000 });
    console.log('Camera permission denial and successful retry verified.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
