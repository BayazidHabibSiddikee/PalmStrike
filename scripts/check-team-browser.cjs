// Exercise the production game UI with seven additional local WebSocket fighters.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { WebSocket } = require('ws');

async function main() {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4191/');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const sockets = [];
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base.href);
    await page.locator('#ps-tab-online').click({ timeout: 90000 });
    await page.locator('#ps-open-online').click();
    await page.locator('[data-srv-mode="4v4"]').click();
    await page.locator('#ps-srv-create').click();
    const codeEl = page.locator('#ps-srv-code');
    await page.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.querySelector('#ps-srv-code')?.textContent || ''), null, { timeout: 120000 });
    const code = await codeEl.textContent();
    const peers = [];
    for (let i = 1; i <= 7; i++) {
      const url = new URL('/ws/arena', base);
      url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
      url.search = new URLSearchParams({ action: 'join', room: code, name: `Peer ${i}` });
      const socket = new WebSocket(url);
      sockets.push(socket);
      const peer = { socket, state: null, id: '' };
      peers.push(peer);
      socket.on('message', data => {
        const message = JSON.parse(data.toString());
        if (message.type === 'joined') peer.id = message.selfId;
        if (message.type === 'room_state') peer.state = message;
      });
      await until(() => peer.id && peer.state?.fighters.length === i + 1, 'peer joined');
      socket.send(JSON.stringify({ type: 'ready', ready: true }));
    }
    await until(() => peers.every(peer => peer.state?.fighters.find(f => f.id === peer.id)?.ready === true), 'all peers ready');
    const roomDialog = page.getByRole('dialog', { name: 'Online Arena Rooms' });
    const startButton = roomDialog.getByRole('button', { name: 'Start 4v4 Match' });
    await page.waitForFunction(() => {
      const button = document.querySelector('#ps-srv-start');
      return button instanceof HTMLButtonElement && !button.disabled;
    }, null, { timeout: 15000 });
    await roomDialog.evaluate(dialog => { dialog.scrollTop = dialog.scrollHeight; });
    const startBounds = await startButton.boundingBox();
    assert.ok(startBounds, 'enabled start button should have a browser hit target');
    try {
      const x = startBounds.x + startBounds.width / 2;
      const y = startBounds.y + startBounds.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.up();
    } catch (error) {
      const state = await page.evaluate(() => {
        const button = document.querySelector('#ps-srv-start');
        const rect = button?.getBoundingClientRect();
        const target = rect ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : null;
        return { disabled: button?.disabled, label: button?.textContent, target: target?.outerHTML?.slice(0, 240),
          roster: document.querySelector('#ps-srv-roster')?.innerText, room: document.querySelector('#ps-srv-meta')?.textContent };
      });
      throw new Error(`${error instanceof Error ? error.message : String(error)}; start state: ${JSON.stringify(state)}`);
    }
    await until(() => peers.every(p => p.state?.phase === 'fighting'), 'all peers in match');
    for (const peer of peers) {
      assert.equal(peer.state.fighters.length, 8);
      assert.equal(peer.state.fighters.filter(f => f.team === 'red').length, 4);
      assert.equal(peer.state.fighters.filter(f => f.team === 'blue').length, 4);
    }
    await page.waitForFunction(() => document.querySelector('.ps-title-screen')?.classList.contains('hidden'), null, { timeout: 60000 });
    await page.waitForFunction(code => document.querySelector('#ps-round-lbl')?.textContent === '4V4' &&
      document.querySelector('#ps-mode-pill')?.textContent?.includes(code), code, { timeout: 60000 });
    assert.equal(await page.locator('#ps-round-lbl').isVisible(), true);
    const mover = peers[0];
    const start = mover.state.fighters.find(f => f.id === mover.id);
    mover.socket.send(JSON.stringify({ type: 'input', moveX: 1, moveZ: 0, action: 'none', pressed: false }));
    await until(() => peers.every(p => {
      const f = p.state?.fighters.find(f => f.id === mover.id);
      return f && Math.hypot(f.x - start.x, f.z - start.z) > 0.25;
    }), 'movement replicated to every peer');
    assert.deepEqual(errors, []);
    console.log('Production 4v4 UI entered gameplay with eight fighters and replicated movement.');
  } finally {
    for (const socket of sockets) socket.terminate();
    await browser.close();
  }
}

async function until(check, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${description}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
