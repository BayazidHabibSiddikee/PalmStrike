// Browser regression for local mode restoration and focus-loss pausing.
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
    const training = page.locator('#ps-training-card');
    await training.waitFor({ state: 'visible', timeout: 120000 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await training.waitFor({ state: 'visible' });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const resume = page.getByRole('button', { name: 'Resume', exact: true });
    await resume.waitFor();
    assert.equal(await training.isVisible(), false);
    await resume.click();
    await training.waitFor({ state: 'visible' });
    console.log('Training restored after keyboard pause and simulated focus loss.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
