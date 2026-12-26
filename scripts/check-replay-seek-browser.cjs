// Exercise the real range input and pointer lifecycle on a local Vite server.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const base = new URL(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4190');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
    await page.route('**/__replay-seek-test', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><input aria-label="Replay position" type="range" min="0" max="10" step="0.1" value="0">
        <script type="module">
          import { bindReplaySeekControl } from '/src/game/replaySeekControl.ts';
          window.seeks = [];
          window.control = bindReplaySeekControl(document.querySelector('input'), value => window.seeks.push(value));
        </script>`,
    }));
    await page.goto(new URL('/__replay-seek-test', base).href);
    await page.waitForFunction(() => !!window.control);
    const slider = page.getByRole('slider', { name: 'Replay position' });
    const box = await slider.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 4, box.y + box.height / 2);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => window.control.isSeeking()), true);
    await page.mouse.move(box.x + box.width + 30, box.y + box.height + 30);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.control.isSeeking()), false);
    assert.ok((await page.evaluate(() => window.seeks)).length > 0);
    await slider.focus();
    const previous = await slider.inputValue();
    await page.keyboard.press('ArrowLeft');
    assert.notEqual(await slider.inputValue(), previous);
    await slider.dispatchEvent('pointerdown', { pointerId: 42, button: 0, isPrimary: true });
    assert.equal(await page.evaluate(() => window.control.isSeeking()), true);
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 42 })));
    assert.equal(await page.evaluate(() => window.control.isSeeking()), false);
    await page.evaluate(() => window.control.dispose());
    console.log('Replay slider pointer, cancel and keyboard recovery passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
