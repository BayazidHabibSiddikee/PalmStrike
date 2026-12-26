// Run against a production server with Playwright and Chromium installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

(async () => {
  const fixture = resolve(process.env.PALMSTRIKE_VRM_FIXTURE || 'public/vrm/space-suit.vrm');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    page.setDefaultTimeout(120000);
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173');
    await page.locator('#ps-tab-loadout').click();
    await page.locator('#ps-open-vrm').click();
    await page.waitForFunction(() => document.querySelector('#ps-vrm-p1-name')?.textContent?.trim().toLowerCase() === 'long hair');
    await page.locator('#ps-vrm-p1-file').setInputFiles({
      name: 'backup-test.vrm', mimeType: 'model/gltf-binary', buffer: readFileSync(fixture),
    });
    await page.waitForFunction(() => document.querySelector('#ps-vrm-p1-name')?.textContent?.trim().toLowerCase() === 'space suit');
    const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
    await page.locator('#ps-vrm-p1-export').click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), 'backup-test.vrm');
    assert.deepEqual(readFileSync(await download.path()), readFileSync(fixture));
    console.log('Saved custom VRM exported with identical bytes.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
