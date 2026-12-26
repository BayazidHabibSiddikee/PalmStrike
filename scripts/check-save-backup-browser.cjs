// Run against the production server with Playwright installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-open-settings').click({ timeout: 90000 });
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#ps-save-export').click();
    const download = await downloadPromise;
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const backup = JSON.parse(Buffer.concat(chunks).toString());
    assert.equal(backup.format, 'palmstrike-save');
    backup.save.wins = 17;
    const input = page.locator('#ps-save-import');
    const status = page.locator('#ps-save-backup-status');
    await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
    await status.filter({ hasText: 'not a supported' }).waitFor();
    const file = { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) };
    await input.setInputFiles(file);
    await status.filter({ hasText: '17 wins' }).waitFor();
    await page.locator('#ps-save-cancel').click();
    assert.equal(await page.locator('#ps-save-confirm').isVisible(), false);
    await input.setInputFiles(file);
    await status.filter({ hasText: '17 wins' }).waitFor();
    // Keep the reload observable without starting a second WebGL renderer.
    await page.route(page.url(), route => route.fulfill({ contentType: 'text/html', body: '<title>Restored</title>' }));
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90000 }),
      page.locator('#ps-save-confirm').click({ noWaitAfter: true })]);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('palmstrike_save_v1')).wins), 17);
    console.log('Production Chromium save backup export, validation, cancellation and restore passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
