// Verify keyboard input reaches the authoritative room server without a camera.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { WebSocket } = require('ws');

async function main() {
  await require('./check-duel-video.cjs')();
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4197/');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  let guest;
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.cameraRequests = 0;
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
        window.cameraRequests++;
        throw new Error('Camera intentionally unavailable');
      };
    });
    await page.goto(base.href);
    await page.locator('#ps-title-keyboard').click({ timeout: 90000 });
    await page.locator('#ps-tab-online').click();
    await page.locator('#ps-open-online').click();
    await page.locator('[data-srv-mode="1v1"]').click();
    await page.locator('#ps-srv-create').click();
    await page.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.querySelector('#ps-srv-code')?.textContent || ''),
      null, { timeout: 90000, polling: 250 });
    const code = (await page.locator('#ps-srv-code').textContent()).trim();
    const url = new URL('/ws/arena', base);
    url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({ action: 'join', room: code, name: 'Guest' });
    guest = new WebSocket(url);
    let state, guestId;
    guest.on('message', data => {
      const message = JSON.parse(data.toString());
      if (message.type === 'joined') guestId = message.selfId;
      if (message.type === 'room_state') state = message;
    });
    await until(() => guestId && state?.fighters.length === 2, 'guest join');
    guest.send(JSON.stringify({ type: 'ready', ready: true }));
    await page.waitForFunction(() => {
      const button = document.querySelector('#ps-srv-start');
      return button instanceof HTMLButtonElement && !button.disabled;
    }, null, { timeout: 30000, polling: 250 });
    await page.locator('#ps-srv-start').click();
    await until(() => state?.phase === 'fighting' && state.countdown === 0, 'match start after countdown');
    await page.waitForFunction(() => document.querySelector('.ps-title-screen')?.classList.contains('hidden') &&
      document.querySelector('.ps-modal-backdrop')?.classList.contains('hidden'), null, { timeout: 60000, polling: 250 });
    const host = state.fighters.find(f => f.id !== guestId);
    assert.ok(host);
    const start = { x: host.x, z: host.z };
    await page.keyboard.down('w');
    try {
      await until(() => {
        const current = state?.fighters.find(f => f.id === host.id);
        return current && Math.hypot(current.x - start.x, current.z - start.z) > 0.25;
      }, 'authoritative keyboard movement', 30000);
    } finally { await page.keyboard.up('w'); }
    assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    assert.deepEqual(errors, []);
    console.log('Online keyboard duel received authoritative movement without camera access.');
  } finally {
    guest?.terminate();
    await browser.close();
  }
}

async function until(check, description, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for ' + description);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
