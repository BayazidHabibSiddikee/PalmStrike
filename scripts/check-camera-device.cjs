// Exercise camera selection and live switching with a synthetic capture device.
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
    await page.addInitScript(() => {
      const devices = navigator.mediaDevices;
      const capture = devices.getUserMedia.bind(devices);
      window.cameraRequests = [];
      window.cameraStreams = [];
      window.lateCameraStream = null;
      window.delayFirstCameraGrant = true;
      window.resolveFirstCameraGrant = null;
      devices.enumerateDevices = async () => [
        { kind: 'videoinput', deviceId: 'test-camera', label: 'Test camera' },
        { kind: 'videoinput', deviceId: 'backup-camera', label: 'Backup camera' },
      ];
      devices.getUserMedia = async constraints => {
        window.cameraRequests.push(constraints);
        if (window.delayFirstCameraGrant) {
          window.delayFirstCameraGrant = false;
          return new Promise(resolve => { window.resolveFirstCameraGrant = async () => {
            const lateStream = await capture(constraints);
            window.lateCameraStream = lateStream;
            resolve(lateStream);
          }; });
        }
        const stream = await capture({ ...constraints, video: true });
        window.cameraStreams.push(stream);
        return stream;
      };
    });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-start-training').click();
    await page.waitForFunction(() => window.cameraRequests.length === 1);
    await page.locator('#ps-open-settings').click();
    await page.locator('#ps-camera-device option[value="test-camera"]').waitFor({ state: 'attached' });
    await page.locator('#ps-camera-device').selectOption('test-camera');
    await page.waitForFunction(() => window.cameraRequests.length === 2 && window.cameraStreams.length === 1);
    await page.waitForFunction(() => document.querySelector('#ps-settings-camera-status')?.textContent === 'Camera on');
    await page.evaluate(() => window.resolveFirstCameraGrant());
    await page.waitForFunction(() => window.lateCameraStream?.getVideoTracks()[0].readyState === 'ended');
    await page.locator('#ps-training-card').waitFor();
    assert.deepEqual(await page.evaluate(() => window.cameraRequests[1].video.deviceId), { exact: 'test-camera' });
    await page.locator('#ps-cal-close').click();
    await page.locator('#ps-dock-toggle').click();
    await page.locator('.ps-dock-btn').filter({ hasText: /^Settings$/ }).click();
    await page.locator('#ps-camera-device option[value="backup-camera"]').waitFor({ state: 'attached' });
    await page.locator('#ps-camera-device').selectOption('backup-camera');
    await page.waitForFunction(() => window.cameraStreams.length === 2);
    await page.waitForFunction(() => window.cameraStreams[0].getVideoTracks()[0].readyState === 'ended');
    assert.deepEqual(await page.evaluate(() => window.cameraRequests[2].video.deviceId), { exact: 'backup-camera' });
    await page.waitForFunction(() => document.querySelector('#ps-settings-camera-status')?.textContent === 'Camera on');
    assert.equal(await page.evaluate(() => localStorage.getItem('palmstrike_camera_device_v1')), 'backup-camera');
    await page.locator('#ps-cal-close').click();
    await page.locator('#ps-training-card').waitFor();
    console.log('Camera selection switched streams and resumed training.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
