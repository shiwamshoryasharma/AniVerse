// Memory probe: launches the built app headless, clicks a few controls (which triggers VFX), and prints
// working-set memory per Electron process type plus the renderer JS heap. Usage: node test/e2e/memory-probe.mjs [label]
import { _electron as electron } from 'playwright-core';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [root], cwd: root,
  env: { ...process.env, ANIVERSE_HEADLESS: '1', ANIVERSE_DATA_DIR: path.join(root, 'test', 'cache', 'e2e-profile') }, timeout: 60000 });
const page = await app.firstWindow();
await page.setViewportSize({ width: 1920, height: 1080 }).catch(() => undefined);
await page.waitForSelector('.app', { timeout: 30000 });
await page.getByRole('button', { name: 'Got it' }).click({ timeout: 5000 }).catch(() => undefined);
await page.waitForSelector('.mcard img', { timeout: 30000 });
for (const hash of ['#/', '#/browse', '#/schedule', '#/settings/general', '#/']) {
  await page.evaluate(h => { window.location.hash = h; }, hash);
  await page.waitForTimeout(1500);
  await page.locator('.btn, .rail-item').first().click({ timeout: 3000 }).catch(() => undefined); // triggers VFX
}
await page.waitForTimeout(4000); // let the VFX canvas go idle
const metrics = await app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().map(m => ({ type: m.type, mb: Math.round(m.memory.workingSetSize / 1024) })));
const heap = await page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576));
const byType = {};
for (const m of metrics) byType[m.type] = (byType[m.type] ?? 0) + m.mb;
const canvas = await page.evaluate(() => document.querySelectorAll('body > canvas').length);
console.log(JSON.stringify({ label: process.argv[2] ?? '', totalMB: metrics.reduce((n, m) => n + m.mb, 0), byType, rendererHeapMB: heap, vfxCanvasesInDom: canvas }));
await app.close();
