// Verify a real bundled VRM can be selected and restored from browser storage.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    const open = async () => {
      await page.locator('#ps-tab-loadout').click();
      await page.locator('#ps-open-vrm').click();
    };
    await open();
    await page.waitForFunction(() => document.querySelector('#ps-vrm-p1-name')?.textContent?.trim().toLowerCase() === 'long hair', null, { polling: 500 });
    const preset = id => page.locator(`.ps-vrm-preset-btn[data-slot="p1"][data-vrm="${id}"]`);
    assert.equal(await preset('long-hair').getAttribute('aria-pressed'), 'true');
    for (const id of ['dress-style', 'long-hair', 'retro-26', 'space-suit']) {
      const image = preset(id).locator('img');
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(img => img.decode());
      assert.equal(await image.evaluate(img => img.naturalWidth > 0), true);
    }
    for (const id of ['dress-style', 'retro-26', 'long-hair']) {
      await preset(id).click();
      await page.waitForFunction(() => !document.querySelector('.ps-vrm-preset-btn').disabled,
        null, { timeout: 120000, polling: 500 });
      assert.equal(await page.locator('#ps-vrm-err').isVisible(), false,
        id + ': ' + await page.locator('#ps-vrm-err').textContent());
      assert.equal(await preset(id).getAttribute('aria-pressed'), 'true', id);
      const savedId = await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('palmstrike_vrm_db_v1', 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise((resolve, reject) => {
            const read = db.transaction('vrm_slots').objectStore('vrm_slots').get('p1');
            read.onsuccess = () => resolve(read.result?.buffer?.byteLength > 0 && read.result.bundledModelId);
            read.onerror = () => reject(read.error);
          });
        } finally { db.close(); }
      });
      assert.equal(savedId, id);
      console.log('Loaded and saved player fighter', id);
    }
    let releaseRoute;
    const routeReleased = new Promise(resolve => { releaseRoute = resolve; });
    const hold = async route => {
      await routeReleased;
      await route.abort().catch(() => {});
    };
    await page.route('**/vrm/space-suit.vrm', hold);
    const intercepted = page.waitForRequest('**/vrm/space-suit.vrm', { timeout: 120000 });
    await page.locator('.ps-vrm-preset-btn[data-slot="p1"][data-vrm="space-suit"]').click();
    await intercepted;
    await page.locator('#ps-vrm-p1-cancel').click();
    releaseRoute();
    await page.unroute('**/vrm/space-suit.vrm', hold);
    await page.waitForFunction(() => document.querySelector('#ps-vrm-p1-name')?.textContent?.trim().toLowerCase() === 'long hair', null, { polling: 500 });
    await page.locator('.ps-vrm-preset-btn[data-slot="p1"][data-vrm="space-suit"]').click();
    await page.waitForFunction(() => {
      const name = document.querySelector('#ps-vrm-p1-name')?.textContent;
      return name?.trim().toLowerCase() === 'space suit';
    });
    assert.equal(await page.locator('#ps-vrm-err').isVisible(), false);
    assert.equal(await preset('space-suit').getAttribute('aria-pressed'), 'true');
    const selected = await page.locator('#ps-vrm-p1-name').textContent();
    await page.reload();
    await open();
    await page.waitForFunction(expected => document.querySelector('#ps-vrm-p1-name')?.textContent === expected, selected);
    assert.equal(await preset('space-suit').getAttribute('aria-pressed'), 'true');
    await page.locator('#ps-vrm-p1-reset').click();
    await page.waitForFunction(() => document.querySelector('#ps-vrm-p1-name')?.textContent?.trim().toLowerCase() === 'long hair', null, { polling: 500 });
    assert.equal(await preset('long-hair').getAttribute('aria-pressed'), 'true');
    await page.reload();
    await open();
    await page.waitForFunction(() => document.querySelector('#ps-vrm-p1-name')?.textContent?.trim().toLowerCase() === 'long hair', null, { polling: 500 });
    await page.locator('#ps-vrm-close').click();
    // A corrupt saved rival must not prevent the real arena VRM fallback.
    await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('palmstrike_vrm_db_v1', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('vrm_slots', 'readwrite');
        tx.objectStore('vrm_slots').put({ slot: 'p2', kind: 'file', fileName: 'broken.vrm', buffer: new ArrayBuffer(12), savedAt: Date.now() });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    const fallback = page.waitForResponse(response => response.url().endsWith('/vrm/dress-style.vrm') && response.ok());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await fallback;
    await open();
    await page.waitForFunction(() => {
      const name = document.querySelector('#ps-vrm-p2-name')?.textContent?.trim();
      return !!name && name !== 'Arena Champion';
    }, null, { polling: 500 });
    await page.locator('#ps-vrm-close').click();
    assert.deepEqual(errors, []);
    console.log('Chromium selected, restored and reset the bundled VRM:', selected);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
