// CI installs Playwright outside the application dependency tree.
const { chromium } = require('playwright');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function check() {
  const directory = await mkdtemp(join(tmpdir(), 'palmstrike-workbench-'));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 240;
        const ctx = canvas.getContext('2d'); let frame = 0;
        setInterval(() => { ctx.fillStyle = frame++ % 2 ? 'white' : 'gray'; ctx.fillRect(0, 0, 320, 240); }, 50);
        return canvas.captureStream(20);
      };
    });
    await page.goto((process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173') + '/camera-workbench.html');
    await page.click('#camera');
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').frames >= 3);
    await page.check('#hands');
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').handInferenceFrames >= 1, null, { timeout: 120000 });
    await page.uncheck('#hands');
    await page.click('#record'); await page.waitForTimeout(1200); await page.click('#end-record');
    await page.waitForSelector('#download:visible');
    const pending = page.waitForEvent('download'); await page.click('#download');
    const path = join(directory, 'recording.webm'); await (await pending).saveAs(path);
    await page.click('#stop'); await page.setInputFiles('#file', path);
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').frames >= 3);
    if (errors.length) throw new Error(errors.join('; '));
    console.log('Camera workbench synthetic capture, recording and replay passed.');
  } finally { await browser.close(); await rm(directory, { recursive: true, force: true }); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
