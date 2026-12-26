// Run against the Vite development server with Playwright installed.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto((process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173') + '/api/health');
    await page.evaluate(async () => {
      const Original = window.WebSocket;
      window.testSockets = [];
      window.WebSocket = class extends Original {
        constructor(...args) {
          super(...args);
          window.testSockets.push(this);
        }
      };
      const { AuthoritativeRoomClient } = await import('/src/authoritativeClient.ts');
      window.statusHistory = [];
      window.host = new AuthoritativeRoomClient(s => window.statusHistory.push(s.status));
      window.guest = new AuthoritativeRoomClient(() => {});
      window.host.connectAndJoin({ action: 'create', mode: '1v1', gamePack: 'hand_combat', name: 'Host', styleId: 'boxing' });
    });
    await page.waitForFunction(() => window.host.getSnapshot().connected);
    await page.evaluate(() => {
      window.guest.connectAndJoin({ action: 'join', roomCode: window.host.getSnapshot().roomCode,
        mode: '1v1', gamePack: 'hand_combat', name: 'Guest', styleId: 'boxing' });
    });
    await page.waitForFunction(() => window.guest.getSnapshot().connected);
    await page.evaluate(() => window.guest.setReady(true));
    await page.waitForFunction(() => window.host.getSnapshot().fighters.some(f => f.ready));
    await page.evaluate(() => window.host.startRoomMatch());
    await page.waitForFunction(() => window.host.getSnapshot().phase === 'fighting');
    const id = await page.evaluate(() => window.host.getSnapshot().selfId);
    // Simulate a network partition where the server still sees the old socket.
    await page.evaluate(() => window.testSockets[0].onclose(new CloseEvent('close', { code: 1006 })));
    await page.waitForFunction(() => window.statusHistory.includes('reconnecting') && window.host.getSnapshot().connected);
    const result = await page.evaluate(() => ({
      id: window.host.getSnapshot().selfId,
      phase: window.host.getSnapshot().phase,
      reconnected: window.statusHistory.includes('reconnecting'),
    }));
    assert.deepEqual(result, { id, phase: 'fighting', reconnected: true });
    await page.evaluate(() => { window.host.dispose(); window.guest.dispose(); });
    console.log('Chromium reconnect smoke passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
