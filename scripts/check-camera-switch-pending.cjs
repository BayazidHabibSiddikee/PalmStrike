// Verify switching cameras during a delayed permission result preserves game startup.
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
      const devices = navigator.mediaDevices;
      const capture = devices.getUserMedia.bind(devices);
      window.cameraStreams = [];
      window.cameraRequests = [];
      devices.enumerateDevices = async () => [
        { kind: 'videoinput', deviceId: 'second-camera', label: 'Second camera' },
      ];
      devices.getUserMedia = async constraints => {
        window.cameraRequests.push(constraints);
        const stream = await capture({ ...constraints, video: true });
        window.cameraStreams.push(stream);
        if (window.cameraStreams.length === 1) {
          return new Promise(resolve => { window.releaseFirstCamera = () => resolve(stream); });
        }
        return stream;
      };
    });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-start-training').click();
    await page.waitForFunction(() => typeof window.releaseFirstCamera === 'function', null, { polling: 500 });
    await page.locator('#ps-open-settings').click();
    await page.locator('#ps-camera-device option[value="second-camera"]').waitFor({ state: 'attached' });
    await page.locator('#ps-camera-device').selectOption('second-camera');
    await page.waitForFunction(() => window.cameraStreams.length === 2, null, { polling: 500 });
    await page.evaluate(() => window.releaseFirstCamera());
    await page.waitForFunction(() => window.cameraStreams[0].getVideoTracks()[0].readyState === 'ended', null, { polling: 500 });
    await page.waitForFunction(() => document.querySelector('#ps-settings-camera-status')?.textContent === 'Camera on', null, { polling: 500 });
    assert.deepEqual(await page.evaluate(() => window.cameraRequests[1].video.deviceId), { exact: 'second-camera' });
    await page.locator('#ps-cal-close').click();
    await page.locator('#ps-training-card').waitFor();
    assert.deepEqual(errors, []);
    console.log('Pending camera switch released the late stream and entered training.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
