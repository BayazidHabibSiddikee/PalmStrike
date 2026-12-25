// Run against a built server with Playwright installed outside the app.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const page = await browser.newPage();
    await page.goto(process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173/');
    for (const [tab, button, name] of [
      ['#ps-tab-loadout', '#ps-open-roster', 'Fighter Roster and Customization'],
      ['#ps-tab-loadout', '#ps-open-vrm', 'VRM Character Studio'],
      ['#ps-tab-loadout', '#ps-open-abilities', 'Custom Gesture Ability Designer'],
      ['#ps-tab-online', '#ps-open-online', 'Online Arena Rooms'],
      ['#ps-tab-online', '#ps-open-replays', 'Battle Replay Vault'],
    ]) {
      await page.locator(tab).click();
      const opener = page.locator(button);
      await opener.click();
      const dialog = page.getByRole('dialog', { name });
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), name + ' focus');
      await page.keyboard.press('Shift+Tab');
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), name + ' trap');
      await page.keyboard.press('Escape');
      assert.equal(await dialog.count(), 0);
      assert.ok(await opener.evaluate(el => el === document.activeElement), name + ' restore');
      console.log(name + ' OK');
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
