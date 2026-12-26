// Run against the production server with Playwright installed.
// Chromium receives a generated test tone. No physical microphone is required.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function writeTestTone(filename) {
  const rate = 48000;
  const samples = rate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    wav.writeInt16LE(Math.round(6000 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2);
  }
  fs.writeFileSync(filename, wav);
}

(async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'palmstrike-mic-'));
  let browser;
  try {
    const tone = path.join(directory, 'tone.wav');
    writeTestTone(tone);
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      headless: true,
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader',
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        '--use-file-for-fake-audio-capture=' + tone],
    });
    const context = await browser.newContext({ permissions: ['microphone'] });
    await context.addInitScript(() => {
      window.testMicrophoneTracks = [];
      window.denyNextMicrophoneRequest = true;
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (...args) => {
        if (args[0]?.audio && window.denyNextMicrophoneRequest) {
          window.denyNextMicrophoneRequest = false;
          throw new DOMException('Test permission denial', 'NotAllowedError');
        }
        const stream = await original(...args);
        window.testMicrophoneTracks.push(...stream.getAudioTracks());
        return stream;
      };
    });
    const page = await context.newPage();
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
    await page.locator('#ps-open-settings').click();
    assert.equal(await page.evaluate(() => window.testMicrophoneTracks.length), 0);
    await page.locator('#ps-microphone-test').click();
    await page.waitForFunction(() => document.querySelector('#ps-microphone-test-status')?.textContent?.includes('permission was denied'));
    assert.equal(await page.locator('#ps-microphone-test').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.evaluate(() => window.testMicrophoneTracks.length), 0);
    await page.locator('#ps-microphone-test').click();
    await page.waitForFunction(() => {
      const meter = document.querySelector('#ps-microphone-level');
      return meter && meter.value > 0.05;
    }, null, { polling: 200, timeout: 20000 });
    assert.equal(await page.locator('#ps-microphone-test').getAttribute('aria-pressed'), 'true');
    await page.locator('#ps-microphone-test').click();
    await page.waitForFunction(() => window.testMicrophoneTracks.length > 0 &&
      window.testMicrophoneTracks.every(track => track.readyState === 'ended'));
    assert.equal(await page.locator('#ps-microphone-level').evaluate(meter => meter.value), 0);
    await page.locator('#ps-microphone-test').click();
    await page.waitForFunction(() => document.querySelector('#ps-microphone-level')?.value > 0.05,
      null, { polling: 200, timeout: 20000 });
    await page.locator('#ps-cal-done').click();
    await page.waitForFunction(() => window.testMicrophoneTracks.every(track => track.readyState === 'ended'));
    console.log('Microphone denial, retry, synthetic level, and cleanup passed.');
  } finally {
    if (browser) await browser.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
