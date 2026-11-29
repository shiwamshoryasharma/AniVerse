// Visual check of the premium UI layer: launches the built app headless and saves screenshots
// to test/artifacts/premium-*.png. Run `npm run build` first.   node test/e2e/premium-ui.mjs [theme-id ...]
import { _electron as electron } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const artifacts = path.join(root, 'test', 'artifacts');
const profile = path.join(root, 'test', 'cache', 'e2e-profile');
mkdirSync(artifacts, { recursive: true });
const themes = process.argv.slice(2);
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'), args: [root], cwd: root,
  env: { ...process.env, ANIVERSE_HEADLESS: '1', ANIVERSE_DATA_DIR: profile }, timeout: 60000,
});
const page = await app.firstWindow();
await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
const errors = [];
page.on('pageerror', error => errors.push('pageerror: ' + error.message));
const shot = async name => { await page.waitForTimeout(900); await page.screenshot({ path: path.join(artifacts, `premium-${name}.png`) }); };
const go = async hash => { await page.evaluate(value => { window.location.hash = value; }, hash); };

await page.waitForSelector('.app', { timeout: 30000 });
await page.getByRole('button', { name: 'Got it' }).click({ timeout: 8000 }).catch(() => undefined);
await go('#/settings/general');
await page.locator('.accent-swatch[aria-label="Ember"]').click();
await go('#/');
await page.waitForSelector('.mcard img', { timeout: 30000 });
await shot('home');

// Search suggestions with the detail pane.
await page.locator('.desktop-search input').click();
await page.waitForSelector('.suggest-item', { timeout: 20000 }).catch(() => undefined);
const box = await page.locator('.suggest-item').nth(1).boundingBox();
if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await shot('search');
await page.keyboard.press('Escape');

// Hover card with coloured tags.
await page.locator('.mcard').first().hover();
await page.waitForSelector('.hovercard', { timeout: 8000 }).catch(() => undefined);
await shot('hovercard');

await go('#/anime/21');
await page.waitForSelector('.details-title', { timeout: 30000 });
await page.evaluate(() => document.querySelector('.main')?.scrollTo(0, 420));
await shot('details');

for (const section of ['general', 'themes', 'player']) {
  await go('#/settings/' + section);
  await page.waitForSelector('.settings-section-head', { timeout: 15000 });
  await shot('settings-' + section);
}
await page.locator('.settings-search input').fill('quality');
await shot('settings-filter');

for (const theme of themes) {
  await page.evaluate(id => { document.documentElement.dataset.aniverse2Theme = id; }, theme);
  await go('#/');
  await shot('theme-' + theme);
}

// Loader: force it by opening the watch route before the source resolves.
await go('#/watch/21/1');
await page.waitForSelector('.av-loader', { timeout: 20000 }).catch(() => undefined);
await shot('loader');

console.log(JSON.stringify({ errors }, null, 1));
await app.close();
