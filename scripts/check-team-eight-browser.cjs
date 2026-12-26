// Host-only 4v4 smoke test with eight independent rendered browser sessions.
// Software WebGL is expensive, so render one client at a time during the check.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4197/');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const clients = [];
  const errors = [];
  async function openClient() {
    const context = await browser.newContext({ viewport: { width: 640, height: 480 } });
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
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
        throw new Error('Camera access is disabled for keyboard testing');
      };
    });
    const page = await context.newPage();
    const client = { page, state: null, id: '' };
    clients.push(client);
    page.on('pageerror', error => errors.push(error.message));
    page.on('websocket', socket => {
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload !== 'string') return;
        try {
          const message = JSON.parse(payload);
          if (message.type === 'joined') client.id = message.selfId;
          if (message.type === 'room_state') client.state = message;
        } catch { /* Ignore non-JSON frames. */ }
      });
    });
    await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    await page.locator('#ps-title-keyboard').click({ timeout: 90000 });
    await page.locator('#ps-tab-online').click();
    await page.locator('#ps-open-online').click();
    return client;
  }
  const pause = (client, value) => client.page.evaluate(value => { window.pauseFrames = value; }, value);
  const waitUi = (page, fn) => page.waitForFunction(fn, null, { timeout: 90000, polling: 500 });
  try {
    const host = await openClient();
    await host.page.locator('[data-srv-mode="4v4"]').click();
    await host.page.locator('#ps-srv-create').click();
    await waitUi(host.page, () => /^[A-Z2-9]{6}$/.test(document.querySelector('#ps-srv-code')?.textContent || ''));
    const code = (await host.page.locator('#ps-srv-code').textContent()).trim();
    await pause(host, true);
    for (let i = 1; i < 8; i++) {
      const client = await openClient();
      await client.page.locator('#ps-srv-join-code').fill(code);
      await client.page.locator('#ps-srv-join').click();
      await client.page.getByRole('button', { name: 'Ready Up' }).click({ timeout: 90000 });
      await until(() => client.id && client.state?.fighters.length === i + 1, 'client ' + i + ' join');
      await pause(client, true);
      console.log('Joined browser client', i + 1);
    }
    await pause(host, false);
    await waitUi(host.page, () => {
      const button = document.querySelector('#ps-srv-start');
      return button instanceof HTMLButtonElement && !button.disabled;
    });
    await host.page.locator('#ps-srv-start').click();
    await until(() => clients.every(c => c.state?.phase === 'fighting'), 'eight clients in match', 90000);
    for (const client of clients) {
      assert.equal(client.state.fighters.length, 8);
      assert.equal(client.state.fighters.filter(f => f.team === 'red').length, 4);
      assert.equal(client.state.fighters.filter(f => f.team === 'blue').length, 4);
      await pause(client, false);
      await waitUi(client.page, () => document.querySelector('.ps-title-screen')?.classList.contains('hidden') &&
        document.querySelector('#ps-round-lbl')?.textContent === '4V4');
      const start = client.state.fighters.find(f => f.id === client.id);
      assert.ok(start);
      await client.page.keyboard.down('w');
      try {
        await until(() => clients.every(peer => {
          const current = peer.state?.fighters.find(f => f.id === client.id);
          return current && Math.hypot(current.x - start.x, current.z - start.z) > 0.2;
        }), 'movement replicated for ' + client.id, 60000);
      } finally { await client.page.keyboard.up('w'); }
      await pause(client, true);
    }
    assert.deepEqual(errors, []);
    console.log('Eight browser clients entered 4v4 and replicated each player’s movement.');
  } finally { await browser.close(); }
}

async function until(check, description, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for ' + description);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
