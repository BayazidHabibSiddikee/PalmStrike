// CI installs Playwright outside the application dependency tree.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const baseUrl = process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173';

async function check() {
  const detector = execFileSync('bun', ['build', 'src/input/weaponMarker.ts', '--format=esm'], { encoding: 'utf8' });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 540 } });
    page.setDefaultTimeout(120000);
    const failures = [];
    const loaded = new Set();
    page.on('pageerror', error => failures.push(error.message));
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin !== new URL(baseUrl).origin) return;
      if (response.status() >= 400) failures.push(response.status() + ' ' + url.pathname);
      if (response.ok()) loaded.add(url.pathname);
    });
    await page.goto(baseUrl + '/');
    await page.locator('#ps-tab-loadout').click();
    await page.locator('.ps-pack-card').filter({ hasText: 'Sword Duel' }).click();
    const guide = page.locator('#ps-marker-guide a');
    await guide.waitFor();
    const src = await guide.getAttribute('href');
    assert.equal(src, '/weapon-marker.svg');
    const samples = await page.evaluate(async ({ detector, src }) => {
      const url = URL.createObjectURL(new Blob([detector], { type: 'text/javascript' }));
      const { MarkerDetector } = await import(url);
      URL.revokeObjectURL(url);
      const reader = new MarkerDetector();
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      return [40, 210].map(x => {
        ctx.fillStyle = '#aaa';
        ctx.fillRect(0, 0, 320, 240);
        ctx.drawImage(image, x, 60, 66, 81);
        return reader.detect(ctx.getImageData(0, 0, 320, 240).data);
      });
    }, { detector, src });
    for (const [i, x] of [40, 210].entries()) {
      const tag = samples[i];
      assert.ok(tag && Math.abs(tag.x - (1 - (x + 33) / 320)) < 0.01);
      assert.ok(Math.abs(tag.y - 93 / 240) < 0.01);
    }
    await page.locator('#ps-start-duel').click();
    await page.locator('#ps-round-lbl').filter({ hasText: /round\s*1/i }).waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    for (const path of ['/animations/sword-shield-pack.glb', '/weapons/chevalier-sword.glb',
      '/weapons/soulsucker-sword.glb', '/models/village-dojo.glb']) {
      assert.ok(loaded.has(path), 'Missing ' + path);
    }
    assert.ok([...loaded].some(path => path.endsWith('.vrm')));
    assert.deepEqual(failures, []);
    console.log('Chromium detected the printed artwork on both sides and entered Sword Duel round 1.');
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
