const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    const page = await browser.newPage();
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    await page.locator('#ps-start-training').click();
    await page.locator('#ps-training-card').waitFor({ timeout: 120000 });
    const supported = await page.evaluate(() => {
      const canvas = [...document.querySelectorAll('canvas')]
        .find(c => c.getContext('webgl2'));
      const extension = canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context');
      if (!extension) return false;
      window.restoreTestContext = () => extension.restoreContext();
      extension.loseContext();
      return true;
    });
    assert.ok(supported, 'WebGL context loss extension is required for this test');
    const overlay = page.getByRole('alertdialog', { name: 'Graphics recovery' });
    await overlay.waitFor();
    await page.evaluate(() => window.restoreTestContext());
    await overlay.waitFor({ state: 'hidden' });
    const resume = page.getByRole('button', { name: 'Resume', exact: true });
    await resume.waitFor();
    await resume.click();
    await page.locator('#ps-training-card').waitFor();
    console.log('WebGL context loss paused Training and restored successfully.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
