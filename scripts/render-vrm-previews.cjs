// Start Vite first, then run with Playwright installed in the environment.
const { chromium } = require('playwright');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage();
    await page.goto(process.env.PALMSTRIKE_PREVIEW_URL || 'http://127.0.0.1:4291/scripts/vrm-preview-render.html');
    await page.waitForFunction(() => typeof window.renderVrmPreview === 'function');
    const output = join(__dirname, '..', 'public', 'vrm-previews');
    mkdirSync(output, { recursive: true });
    for (const id of ['dress-style', 'long-hair', 'retro-26', 'space-suit']) {
      const data = await page.evaluate(id => window.renderVrmPreview(id), id);
      if (!data.startsWith('data:image/webp;base64,')) throw new Error('WebP encoding unavailable.');
      writeFileSync(join(output, id + '.webp'), Buffer.from(data.split(',')[1], 'base64'));
      console.log('Rendered', id);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
