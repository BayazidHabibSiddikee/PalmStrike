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
    const clickPointerTarget = async (targetPage, locator) => {
      await locator.waitFor({ state: 'visible' });
      // Training now sits in the advanced menu below the first screen.
      // Reproduce real navigation rather than clicking off-viewport coordinates.
      await locator.scrollIntoViewIfNeeded();
      const bounds = await locator.boundingBox();
      assert.ok(bounds, 'Pointer target must have a visible hit target.');
      const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
      const hit = await locator.evaluate((element, point) => {
        const at = document.elementFromPoint(point.x, point.y);
        return at === element || element.contains(at);
      }, { x, y });
      assert.ok(hit, 'Scrolled control must be the actual pointer target.');
      await targetPage.mouse.click(x, y);
    };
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
    // Release the active WebGL scene and camera before the separate race page.
    await page.close();

    const racePage = await browser.newPage();
    try {
      await racePage.addInitScript(() => {
        const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        let calls = 0;
        navigator.mediaDevices.getUserMedia = async constraints => {
          const stream = await original(constraints);
          if (!constraints.video) return stream;
          if (++calls === 1) {
            window.firstCameraStream = stream;
            await new Promise(resolve => { window.releaseFirstCamera = resolve; });
          } else {
            window.secondCameraStream = stream;
          }
          return stream;
        };
      });
      await racePage.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
      await clickPointerTarget(racePage, racePage.locator('#ps-start-training'));
      await racePage.waitForFunction(() => typeof window.releaseFirstCamera === 'function');
      await racePage.locator('#ps-title-cam').click();
      await clickPointerTarget(racePage, racePage.locator('#ps-start-training'));
      await racePage.locator('#ps-training-card').waitFor({ timeout: 120000 });
      await racePage.evaluate(() => window.releaseFirstCamera());
      await racePage.waitForFunction(() => window.firstCameraStream.getTracks().every(t => t.readyState === 'ended'));
      assert.equal(await racePage.evaluate(() => window.secondCameraStream.getVideoTracks()[0].readyState), 'live');
      console.log('Canceled late camera grant released while the replacement remained live.');
    } finally {
      await racePage.close();
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
