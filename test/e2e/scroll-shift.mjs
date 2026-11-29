// Regression check: the app shell must never become scrollable (a scrolled shell shifts the whole window up).
// Launches the built app headless; exits 1 if the document can scroll or a programmatic scroll sticks.
import { _electron as electron } from 'playwright-core';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [root], cwd: root,
  env: { ...process.env, ANIVERSE_HEADLESS: '1', ANIVERSE_DATA_DIR: path.join(root, 'test', 'cache', 'e2e-profile') }, timeout: 60000 });
const page = await app.firstWindow();
await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
await page.waitForSelector('.app', { timeout: 30000 });
await page.getByRole('button', { name: 'Got it' }).click({ timeout: 5000 }).catch(() => undefined);
await page.waitForSelector('.mcard img', { timeout: 30000 });
const result = await page.evaluate(async () => {
  const doc = document.scrollingElement;
  const before = { scrollHeight: doc.scrollHeight, clientHeight: doc.clientHeight, scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
  window.scrollTo(0, 400); window.scrollTo(400, 400);
  document.querySelector('.rail-item')?.focus(); document.querySelector('.topbar')?.scrollIntoView();
  await new Promise(resolve => setTimeout(resolve, 100));
  return { before, scrollY: doc.scrollTop, scrollX: doc.scrollLeft };
});
console.log(JSON.stringify(result));
await app.close();
const overflow = result.before.scrollHeight > result.before.clientHeight || result.before.scrollWidth > result.before.clientWidth;
if (overflow || result.scrollY !== 0 || result.scrollX !== 0) { console.error('FAIL: the app shell can scroll'); process.exit(1); }
console.log('PASS: the app shell cannot scroll');
