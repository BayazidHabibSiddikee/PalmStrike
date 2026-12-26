// Verify a duel through two independent browser sessions on a local server.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4197/');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const errors = [];
  async function openClient() {
    const context = await browser.newContext({ viewport: { width: 800, height: 600 }, permissions: ['camera'] });
    // Alternate rendering between clients on machines using software WebGL.
    await context.addInitScript(() => {
      const frame = window.requestAnimationFrame.bind(window);
      window.pauseFrames = false;
      window.requestAnimationFrame = callback => {
        const deliver = time => {
          if (window.pauseFrames) setTimeout(() => frame(deliver), 100);
          else callback(time);
        };
        return frame(deliver);
      };
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base.href);
    await page.locator('#ps-tab-online').click({ timeout: 90000 });
    await page.locator('#ps-open-online').click();
    return page;
  }
  const wait = (page, fn) => page.waitForFunction(fn, null, { timeout: 90000, polling: 250 });
  try {
    const host = await openClient();
    await host.locator('[data-srv-mode="1v1"]').click();
    await host.locator('#ps-srv-create').click();
    await wait(host, () => /^[A-Z2-9]{6}$/.test(document.querySelector('#ps-srv-code')?.textContent || ''));
    const code = (await host.locator('#ps-srv-code').textContent()).trim();
    await host.evaluate(() => { window.pauseFrames = true; });
    console.log('Host created duel room.');
    const guest = await openClient();
    await guest.locator('#ps-srv-join-code').fill(code);
    await guest.locator('#ps-srv-join').click();
    await guest.getByRole('button', { name: 'Ready Up' }).click({ timeout: 90000 });
    await guest.evaluate(() => { window.pauseFrames = true; });
    await host.evaluate(() => { window.pauseFrames = false; });
    await wait(host, () => {
      const button = document.querySelector('#ps-srv-start');
      return button instanceof HTMLButtonElement && !button.disabled;
    });
    await host.locator('#ps-srv-start').click();
    const inMatch = () => document.querySelector('.ps-title-screen')?.classList.contains('hidden') &&
      document.querySelector('.ps-modal-backdrop')?.classList.contains('hidden') &&
      document.querySelector('#ps-round-lbl')?.textContent?.includes('ROUND');
    await wait(host, inMatch);
    assert.equal(await host.locator('#ps-round-lbl').isVisible(), true);
    await host.evaluate(() => { window.pauseFrames = true; });
    await guest.evaluate(() => { window.pauseFrames = false; });
    await wait(guest, inMatch);
    assert.equal(await guest.locator('#ps-round-lbl').isVisible(), true);
    assert.deepEqual(errors, []);
    console.log('Both Chromium clients joined and entered the online duel with synthetic cameras.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
