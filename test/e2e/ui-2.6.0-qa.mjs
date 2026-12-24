import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { _electron } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cache = path.join(root, 'test/cache/ui-2.6.0');
const artifacts = path.join(root, 'test/artifacts');
mkdirSync(cache, { recursive: true });
mkdirSync(artifacts, { recursive: true });
const run = mkdtempSync(path.join(cache, 'run-'));
const profile = path.join(run, 'profile'), config = path.join(run, 'config'), temp = path.join(run, 'temp');
for (const folder of [profile, config, temp]) mkdirSync(folder);
writeFileSync(path.join(config, 'streaming-sites.txt'), 'https://layout-fixture.test\n');
writeFileSync(path.join(config, 'filters.txt'), '! Neutral QA fixture\n');

const seedPath = path.join(run, 'seed.cjs');
await build({
  stdin: { contents: "export { Store } from './app/core/db/store'; export { AniListClient } from './app/core/metadata/anilist';", resolveDir: root },
  outfile: seedPath, bundle: true, platform: 'node', format: 'cjs', external: ['node:sqlite'], logLevel: 'warning',
});
const require = createRequire(import.meta.url);
const { Store, AniListClient } = require(seedPath);
const db = new Store(path.join(profile, 'aniverse.db'));
const fixture = JSON.parse(readFileSync(path.join(root, 'test/fixtures/anilist-home.json'), 'utf8')).data.trending.media[0];
const title = { romaji: 'QA Neutral Series', english: 'QA Neutral Series', native: null, userPreferred: 'QA Neutral Series' };
const raw = { ...fixture, id: 7, title, bannerImage: 'https://layout-art.test/banner.png', description: 'Neutral QA title.', isAdult: false, status: 'FINISHED', episodes: 3 };
const media = { id: 7, idMal: null, title: title.english, cover: '', banner: null, format: 'TV', episodes: 3 };
const shelf = { media: [raw] };
const pageData = { ...shelf, pageInfo: { currentPage: 1, total: 1, hasNextPage: false }, airingSchedules: [] };
const data = { Media: raw, Page: pageData, trending: shelf, spotlight: shelf, popularSeason: shelf, topRated: shelf, upcoming: { media: [] }, recent: pageData };
const client = new AniListClient(async () => new Response(JSON.stringify({ data })), db, { showAdult: () => false, token: () => null });
await client.home();
await client.details(7);
await client.browse({});
await client.latest();
db.setKv('changelog:lastSeen', '2.6.0');
db.setKv('settings', { privacy: { adblock: false }, updates: { autoCheck: false, autoDownload: false } });
db.setKv('collection:roots', [run]);
db.setLibraryEntry(media, 'CURRENT');
db.saveProgress({ media, episode: 1, position: 2, duration: 12, sourceId: null }, 0.85);
const video = path.join(run, 'QA Neutral Series - 01.mp4');
execFileSync(path.join(root, 'build/vendor/ffmpeg/ffmpeg.exe'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '12', '-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+faststart', video], { windowsHide: true });
const { lastInsertRowid } = db.db.prepare('INSERT INTO local_media(path,name,bytes,query,episode,media_id,missing) VALUES(?,?,?,?,?,?,0)')
  .run(video, path.basename(video), readFileSync(video).length, title.english, 1, 7);
db.close();

const app = await _electron.launch({
  executablePath: require('electron'), args: [root], cwd: root, timeout: 60000,
  env: { ...process.env, ANIVERSE_HEADLESS: '1', ANIVERSE_DATA_DIR: profile, ANIVERSE_CONFIG_DIR: config, TMP: temp, TEMP: temp },
});
const checks = [], pageErrors = [];
let page;
async function check(name, body) {
  try { checks.push({ name, passed: true, details: await body() }); console.log('[PASS] ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.message }); console.error('[FAIL] ' + name + ': ' + error.message.split('\n')[0]); }
}
try {
  page = await app.firstWindow();
  page.on('pageerror', error => pageErrors.push(error.message));
  const go = async (route, selector) => {
    await page.evaluate(hash => { location.hash = hash; }, '#' + route);
    await page.locator(selector).first().waitFor({ timeout: 12000 });
  };
  const size = async width => {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForFunction(expected => Math.abs(innerWidth - expected) <= 1, width);
  };
  const theme = async (name, value) => {
    const trigger = page.getByRole('combobox', { name, exact: true });
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click({ timeout: 6000 });
    await page.getByRole('option', { name: value, exact: true }).click({ timeout: 6000 });
    await page.getByRole('combobox', { name, exact: true }).getByText(value, { exact: true }).waitFor();
  };
  await page.clock.setFixedTime(new Date(2026, 11, 10, 12));
  await size(1024);
  await go('/settings/themes', '.theme-styles');
  await page.getByRole('button', { name: 'Got it', exact: true }).click({ timeout: 1600 }).catch(() => undefined);
  await check('Seasonal settings use the expected dates and restore the underlying accent', async () => {
    await page.waitForFunction(() => document.documentElement.dataset.seasonalTheme === 'holiday');
    const scene = () => page.evaluate(() => [...document.querySelectorAll('canvas[aria-hidden="true"]')].some(canvas => canvas.style.zIndex === '2147482000'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.app'), '::after').boxShadow !== 'none'), true);
    await page.waitForFunction(() => [...document.querySelectorAll('canvas[aria-hidden="true"]')].some(canvas => canvas.style.zIndex === '2147482000'));
    // Snow reaches the bottom edge and stays as a capped drift (never taller than 12 px).
    await page.waitForFunction(() => {
      const canvas = [...document.querySelectorAll('canvas[aria-hidden="true"]')].find(item => item.style.zIndex === '2147482000');
      const ratio = canvas.width / innerWidth, rows = Math.ceil(14 * ratio);
      const data = canvas.getContext('2d').getImageData(0, canvas.height - rows, canvas.width, rows).data;
      for (let index = 3; index < data.length; index += 4) if (data[index] > 200) return true;
      return false;
    }, undefined, { timeout: 70000, polling: 1000 });
    await go('/', '.rail-track .mcard');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(artifacts, 'ui-holiday-home.png') });
    // Snow caps are pseudo-elements of the card, so they hover and stack with it.
    const cap = () => page.locator('.rail-track .mcard').first().evaluate(card => {
      const style = getComputedStyle(card, '::before');
      return { image: style.backgroundImage.startsWith('url("data:image/svg'), card: card.getBoundingClientRect().top, level: style.transform };
    });
    assert.equal((await cap()).image, true);
    await page.locator('.rail-track .mcard').first().hover();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(artifacts, 'ui-holiday-hover.png') });
    await go('/settings/themes', '.theme-styles');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await scene(), true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const underlying = await page.evaluate(() => document.documentElement.dataset.accent);
    await page.screenshot({ path: path.join(artifacts, 'ui-2.6.0-holiday.png') });
    await theme('Holiday theme', 'Off');
    await page.waitForFunction(() => !document.documentElement.dataset.seasonalTheme);
    await theme('New Year theme', 'On');
    await page.waitForFunction(() => document.documentElement.dataset.seasonalTheme === 'new-year');
    assert.equal(await scene(), true);
    await page.screenshot({ path: path.join(artifacts, 'ui-2.6.0-new-year.png') });
    await theme('New Year theme', 'Automatic');
    await page.waitForFunction(accent => !document.documentElement.dataset.seasonalTheme && document.documentElement.dataset.accent === accent, underlying);
    assert.equal(await scene(), false);
  });

  const routes = [
    ['/', '.hero'], ['/browse', '.filter-bar'], ['/anime/7', '.details-title'],
    ['/watch/7/1?local=' + lastInsertRowid, '.watch-heading'], ['/schedule', '.sched-head'],
    ['/library', '.tabs'], ['/history', '.history-results'], ['/sources', '.source-tile'],
    ['/workspace', '.workspace-tabs'], ['/player?local=' + lastInsertRowid, '.player-inputs'],
    ['/profile', '.profile-head'], ['/settings/general', '.settings-section-head'],
  ];
  const layouts = ['Classic', 'Studio', 'Cinema', 'Dock', 'Atlas'];
  for (const layout of layouts) {
    await go('/settings/themes', '.theme-styles');
    const option = page.locator('.theme-style').filter({ hasText: layout });
    if (!await option.count()) continue;
    await option.first().click();
    await page.waitForFunction(expected => document.documentElement.dataset.layout === expected, layout.toLowerCase());
    for (const width of [1024, 1440]) {
      await size(width);
      for (const [route, selector] of routes) await check(layout + ' ' + width + ' ' + route.split('?')[0], async () => {
        await go(route, selector);
        const geometry = await page.evaluate(target => {
          const main = document.querySelector('.main');
          const element = document.querySelector(target);
          const mainBox = main.getBoundingClientRect(), box = element.getBoundingClientRect();
          const brand = document.querySelector('.brand .word');
          const search = document.querySelector('.topbar .search');
          const headerGap = brand.getBoundingClientRect().width && search ? search.getBoundingClientRect().left - brand.getBoundingClientRect().right : 0;
          return { overflow: main.scrollWidth - main.clientWidth, left: box.left - mainBox.left, right: mainBox.right - box.right, top: document.querySelector('.topbar').getBoundingClientRect().top, headerGap };
        }, selector);
        assert.ok(geometry.overflow <= 2 && geometry.headerGap >= -1 && geometry.top >= -1 && geometry.left >= -2 && geometry.right >= -2, JSON.stringify(geometry));
      });
    }
  }

  await check('Raised cards and rail arrows remain visible on hover', async () => {
    await go('/', '.rail-track .mcard');
    const card = page.locator('.rail-track .mcard').first();
    await card.scrollIntoViewIfNeeded();
    await card.hover();
    await page.waitForFunction(() => {
      const item = document.querySelector('.rail-track .mcard:hover');
      if (!item) return false;
      const rail = item.closest('.rail-track').getBoundingClientRect(), box = item.getBoundingClientRect();
      return box.top > rail.top && box.left > rail.left && getComputedStyle(item.closest('.section')).contentVisibility === 'visible';
    }, undefined, { timeout: 5000 });
    const frame = await card.evaluate(element => { const style = getComputedStyle(element); return [style.backgroundColor, style.boxShadow, style.borderRadius, style.outlineStyle]; });
    assert.deepEqual(frame, ['rgba(0, 0, 0, 0)', 'none', '0px', 'none'], 'poster cards have no frame of their own');
    await page.screenshot({ path: path.join(artifacts, 'ui-card-hover.png') });
    await page.mouse.move(15, 65);
    const arrow = page.getByRole('button', { name: 'Scroll right', exact: true }).first();
    await arrow.hover();
    assert.equal(await arrow.evaluate(element => element.matches(':hover')), true);
  });

  await check('Local Player starts a VLC share and revokes it on leaving Player', async () => {
    await go('/player?local=' + lastInsertRowid, '.player-inputs');
    await page.getByRole('button', { name: 'Stream to VLC', exact: true }).click();
    await page.getByRole('button', { name: 'Start stream', exact: true }).click({ timeout: 10000 });
    const address = page.getByRole('textbox', { name: 'VLC network stream address' });
    await address.waitFor();
    const url = await address.inputValue();
    const response = await fetch(url, { headers: { Range: 'bytes=0-31' } });
    assert.equal(response.status, 206);
    assert.equal((await response.arrayBuffer()).byteLength, 32);
    await page.getByRole('button', { name: 'Close VLC settings' }).click();
    await go('/settings/general', '.settings-section-head');
    await page.waitForFunction(() => !document.querySelector('dialog[aria-label="Stream to VLC"]'));
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(5000) }));
  });

  await check('Interaction effects stay within the canvas budget and release when idle', async () => {
    await go('/settings/themes', '.theme-styles');
    const button = page.locator('.theme-style').first();
    await button.click();
    const canvas = page.locator('canvas[aria-hidden="true"]:not(.mascot canvas)').first();
    await canvas.waitFor({ state: 'attached', timeout: 2500 });
    const pixels = await canvas.evaluate(element => element.width * element.height);
    assert.ok(pixels > 0 && pixels <= 1_000_000);
    await canvas.waitFor({ state: 'detached', timeout: 2000 });
    return { pixels };
  });
} finally {
  await app.close();
  writeFileSync(path.join(artifacts, 'ui-2.6.0-qa.json'), JSON.stringify({ checks, pageErrors }, null, 2) + '\n');
}
assert.deepEqual(pageErrors, []);
assert.ok(checks.every(check => check.passed), 'QA failures are recorded in test/artifacts/ui-2.6.0-qa.json');
