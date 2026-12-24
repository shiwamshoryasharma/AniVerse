// 2.9.0 features in the built app: clickable tags, search filters, tabs, history, start menu, styles, themes and the 3D chibi.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { _electron } from 'playwright-core';

const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const cache = path.join(root, 'test/cache/ui-2.9.0'), artifacts = path.join(root, 'test/artifacts/ui-2.9.0');
for (const folder of [cache, artifacts]) mkdirSync(folder, { recursive: true });
const run = mkdtempSync(path.join(cache, 'qa-'));
const profile = path.join(run, 'profile'), config = path.join(run, 'config'), temp = path.join(run, 'temp');
for (const folder of [profile, config, temp]) mkdirSync(folder);
writeFileSync(path.join(config, 'streaming-sites.txt'), 'https://layout-fixture.test\n');
const seed = path.join(run, 'seed.cjs');
await build({ stdin: { contents: "export { Store } from './app/core/db/store'; export { AniListClient } from './app/core/metadata/anilist';", resolveDir: root }, outfile: seed, bundle: true, platform: 'node', format: 'cjs', external: ['node:sqlite'], logLevel: 'error' });
const require = createRequire(import.meta.url);
const { Store, AniListClient } = require(seed);
const store = new Store(path.join(profile, 'aniverse.db'));
const raw = JSON.parse(readFileSync(path.join(root, 'test/fixtures/anilist-home.json'), 'utf8')).data.trending.media[0];
const NAMES = ['Moonlit Courier', 'Clockwork Garden', 'Paper Lantern Club', 'Starfall Academy', 'Harbor of Foxes', 'Neon Tea House'];
const entries = Array.from({ length: 30 }, (_, i) => { const title = NAMES[i % 6] + (i < 6 ? '' : ' ' + (1 + Math.floor(i / 6)));
  return { ...raw, id: i + 100, isAdult: false, status: 'FINISHED', episodes: 12, nextAiringEpisode: null, genres: ['Action', 'Romance', 'Fantasy'], title: { english: title, romaji: title, native: null, userPreferred: title }, coverImage: { large: `https://art.test/${i}.svg`, extraLarge: null, color: null }, bannerImage: `https://art.test/${i}.svg` }; });
const now = Math.floor(Date.now() / 1000), shelf = { media: entries };
const data = { Media: { ...entries[0], tags: [{ name: 'Isekai', rank: 90, isMediaSpoiler: false, isGeneralSpoiler: false }] }, Page: { ...shelf, airingSchedules: entries.map((media, i) => ({ id: i + 1, episode: 1, airingAt: now - 120 - i, media })), pageInfo: { currentPage: 1, total: 30, hasNextPage: false } },
  trending: shelf, popularSeason: shelf, topRated: shelf, spotlight: { media: entries.slice(0, 3) }, recent: { airingSchedules: [] }, upcoming: { media: [] },
  GenreCollection: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mecha', 'Music', 'Mystery', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports'], MediaTagCollection: ['Isekai', 'Time Travel', 'Tennis'].map(name => ({ name, isAdult: false })) };
const api = new AniListClient(async () => new Response(JSON.stringify({ data })), store, { showAdult: () => false, token: () => null });
await api.home(); await api.latest(); await api.genres();
store.setKv('settings', { updates: { autoCheck: false, autoDownload: false }, privacy: { adblock: false }, appearance: { holidayTheme: 'off', newYearTheme: 'off' } });
store.setKv('changelog:lastSeen', JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version);
store.close();

const app = await _electron.launch({ executablePath: require('electron'), args: [root], cwd: root, timeout: 60000,
  env: { ...process.env, ANIVERSE_HEADLESS: '1', ANIVERSE_DATA_DIR: profile, ANIVERSE_CONFIG_DIR: config, TEMP: temp, TMP: temp, TMPDIR: temp } });
const checks = [], errors = [];
let failure = null;
const pass = name => { checks.push(name); console.log('[PASS] ' + name); };
try {
  await app.evaluate(({ session }, fixture) => {
    globalThis.requests = [];
    session.defaultSession.protocol.handle('https', async request => {
      const { hostname, pathname } = new URL(request.url);
      if (hostname !== 'graphql.anilist.co') { const hue = Number(pathname.match(/\d+/)?.[0] ?? 0) * 47 % 360;
        return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="hsl(${hue} 55% 32%)"/><circle cx="140" cy="80" r="46" fill="hsl(${hue + 40} 80% 70%)"/><path d="M0 300L0 210Q60 150 110 220T200 190V300Z" fill="hsl(${hue + 200} 45% 22%)"/></svg>`, { headers: { 'Content-Type': 'image/svg+xml' } }); }
      globalThis.requests.push(JSON.parse(await request.text()).variables);
      return new Response(JSON.stringify({ data: fixture }), { headers: { 'Content-Type': 'application/json' } });
    });
  }, data);
  const page = await app.firstWindow(), hash = () => page.evaluate(() => location.hash);
  page.setDefaultTimeout(6000);
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(String(error)));
  const at = expected => page.waitForFunction(value => location.hash === value, expected, { timeout: 5000 });
  const shot = name => page.screenshot({ path: path.join(artifacts, name + '.png') });
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.locator('.grid .mcard').first().waitFor();

  await page.locator('.tag-strip .chip', { hasText: 'Romance' }).click();
  await at('#/browse?genres=Romance');
  pass('A genre pill on Home opens Browse with that genre');

  const input = page.getByRole('combobox', { name: 'Search anime' });
  await input.fill('clockwork');
  const instant = await page.waitForFunction(() => document.querySelector('.desktop-search-list [role=option] strong')?.textContent, null, { polling: 5, timeout: 2000 }).then(handle => handle.jsonValue());
  assert.match(instant, /Clockwork Garden/);
  pass('Loaded titles appear as search results at once');
  await input.fill('#time-travel -genre:horror year:2024 score:>80 moon');
  await page.waitForTimeout(600);
  await shot('search-filters');
  await input.press('Enter');
  await page.waitForFunction(() => location.hash.startsWith('#/browse'));
  const params = Object.fromEntries(new URLSearchParams((await hash()).split('?')[1]));
  assert.deepEqual(params, { tags: 'Time Travel', exclude: 'Horror', year: '2024', score: '80', search: 'moon' });
  await page.locator('.browse .mcard').first().waitFor();
  assert.ok((await app.evaluate(() => globalThis.requests)).some(sent => JSON.stringify(sent).includes('Time Travel') && JSON.stringify(sent).includes('2024')), 'filters must reach AniList');
  pass('Search filters open Browse and reach AniList');
  await input.fill('priv');
  await page.locator('.desktop-search-jumps .chip', { hasText: 'Privacy' }).click();
  await at('#/settings/privacy');
  pass('Search jumps straight to a settings page');

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForFunction(() => location.hash.startsWith('#/browse'));
  await page.getByRole('button', { name: 'Forward', exact: true }).click();
  await at('#/settings/privacy');
  assert.ok(await page.getByRole('button', { name: 'Forward', exact: true }).isDisabled());
  pass('Back and Forward follow the history');

  await page.keyboard.press('Control+1');
  await at('#/');
  const main = page.locator('.main');
  await page.locator('.home-page .grid .mcard').first().waitFor();
  await main.evaluate(el => el.scrollTo({ top: 700, behavior: 'instant' }));
  await page.waitForTimeout(150);
  await page.keyboard.press('Control+2');
  await page.waitForFunction(() => location.hash.startsWith('#/browse'));
  await page.keyboard.press('Alt+ArrowLeft');
  await at('#/');
  await page.waitForFunction(() => Math.abs(document.querySelector('.main').scrollTop - 700) < 3, null, { timeout: 2000 });
  pass('Going back returns to the same scroll position');

  await main.evaluate(el => el.scrollTo({ top: 0, behavior: 'instant' }));
  await page.locator('section', { hasText: 'Popular this' }).locator('.grid .mcard').first().click({ button: 'middle' });
  await page.locator('.page-tab').nth(1).waitFor();
  assert.equal(await page.locator('.page-tab').count(), 2);
  assert.equal(await hash(), '#/');
  await page.keyboard.press('Control+Tab');
  await page.waitForFunction(() => /^#\/anime\/\d+/.test(location.hash));
  await page.locator('.details-title').waitFor();
  await page.waitForTimeout(400);
  await shot('tabs-details');
  await page.locator('.details-body .chip.tag', { hasText: 'Isekai' }).click();
  await at('#/browse?tags=Isekai');
  await page.keyboard.press('Control+t');
  await at('#/');
  assert.equal(await page.locator('.page-tab').count(), 3);
  await page.keyboard.press('Control+w');
  await at('#/browse?tags=Isekai');
  await page.keyboard.press('Control+w');
  await at('#/');
  assert.equal(await page.locator('.page-tab').count(), 0);
  await page.keyboard.press('Control+w');
  assert.equal(await hash(), '#/');
  pass('Tabs open, switch and close from mouse and keyboard; the last one stays');

  await page.keyboard.press('Control+j');
  await page.locator('.start-menu[open]').waitFor();
  await page.waitForTimeout(450);
  await shot('start-menu');
  await page.locator('.start-tile', { hasText: 'Interface themes' }).click();
  await at('#/settings/themes');
  pass('The start menu opens pages and settings');

  for (const [name, id] of [['Sakura Night', 'sakura'], ['Neo-Tokyo', 'neon'], ['Golden Hour', 'sunset'], ['Deep Sea', 'abyss']]) {
    await page.getByRole('button', { name, exact: true }).click();
    const tokens = await page.evaluate(() => { const style = getComputedStyle(document.documentElement); return ['--bg', '--surface', '--text', '--text-3', '--accent', '--accent-ink'].map(key => style.getPropertyValue(key).trim()); });
    const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const [bg, surface, text, faint, accent, ink] = tokens;
    assert.equal(await page.evaluate(() => document.documentElement.dataset.aniverse2Theme), id);
    for (const [front, back] of [[text, bg], [text, surface], [faint, surface], [accent, surface], [ink, accent]]) assert.ok(ratio(front, back) >= 4.5, `${id}: ${front} on ${back} is ${ratio(front, back).toFixed(2)}`);
    await page.keyboard.press('Control+1'); await page.locator('.home-page .grid .mcard').first().waitFor(); await page.waitForTimeout(600); await shot('theme-' + id);
    await page.keyboard.press('Alt+ArrowLeft'); await at('#/settings/themes'); await page.getByRole('button', { name, exact: true }).waitFor();
  }
  pass('Four new themes apply with readable contrast');

  for (const style of ['Manga ink', '3D depth']) {
    await page.getByRole('button', { name: style, exact: true }).click();
    await page.waitForTimeout(250);
    if (style === 'Manga ink') await shot('style-manga-settings');
    await page.keyboard.press('Control+1');
    const card = page.locator('.home-page .grid .mcard').first();
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.2);
    await page.waitForTimeout(350);
    await shot(style === 'Manga ink' ? 'style-manga' : 'style-depth');
    if (style === '3D depth') assert.match(await card.evaluate(el => getComputedStyle(el).transform), /^matrix3d/);
    await page.mouse.move(5, 400);
    await page.keyboard.press('Alt+ArrowLeft'); await at('#/settings/themes');
  }
  pass('Interface styles apply and cards tilt in 3D');

  const mascot = page.locator('.mascot'), chibi = page.getByRole('button', { name: 'Chibi companion' });
  await page.locator('.mascot[data-ready]').waitFor();
  const pixels = await mascot.locator('canvas').evaluate(view => { const probe = document.createElement('canvas'); [probe.width, probe.height] = [view.width, view.height]; const ctx = probe.getContext('2d', { willReadFrequently: true }); return new Promise(done => requestAnimationFrame(function look(now, tries = 0) { ctx.clearRect(0, 0, view.width, view.height); ctx.drawImage(view, 0, 0); const n = ctx.getImageData(0, 0, view.width, view.height).data.filter((value, i) => i % 4 === 3 && value > 200).length; if (n > 4000 || tries > 120) done(n); else requestAnimationFrame(time => look(time, tries + 1)); })); });
  assert.ok(pixels > 4000, 'the character must be drawn, opaque pixels: ' + pixels);
  const mood = () => mascot.getAttribute('data-mood'), said = new Set();
  const poke = async () => { const box = await chibi.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + 55); await page.waitForTimeout(140); said.add(await page.locator('.mascot-says').textContent().catch(() => '')); };
  await poke(); await page.waitForTimeout(250); await shot('chibi-poke');
  for (let i = 0; i < 7; i++) await poke();
  assert.equal(await mood(), 'angry', 'poking again and again must make her angry');
  assert.ok(said.size >= 6, 'she must not repeat herself: ' + [...said].join(' | '));
  await page.waitForTimeout(250); await shot('chibi-angry');
  for (let i = 0; i < 4; i++) { const box = await chibi.boundingBox(); for (let k = 0; k < 12; k++) await page.mouse.move(box.x + 45 + (k % 2 ? 24 : -24), box.y + 40, { steps: 2 }); await page.waitForTimeout(60); }
  assert.ok(['happy', 'calm'].includes(await mood()), 'patting must calm her: ' + await mood());
  await page.waitForTimeout(250); await shot('chibi-pat');
  const grip = await chibi.boundingBox();
  await page.mouse.move(grip.x + 45, grip.y + 50); await page.mouse.down(); await page.mouse.move(700, 260, { steps: 12 });
  await page.waitForTimeout(250); assert.equal(await mascot.getAttribute('data-act'), 'held'); await shot('chibi-held');
  await page.mouse.move(560, 120, { steps: 3 }); await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.mascot').dataset.act === 'fall');
  await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.mascot')).transform).m42 === 0 && document.querySelector('.mascot').dataset.act !== 'fall', null, { timeout: 6000 });
  await page.waitForTimeout(300); await shot('chibi-landed');
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('aniverse2.mascot-mind')).bond > 0.3), 'she must remember being patted');
  await page.evaluate(() => { location.hash = '#/watch/100/1'; });
  await page.waitForTimeout(500);
  assert.equal(await mascot.count(), 0);
  await page.evaluate(() => { location.hash = '#/settings/themes'; });
  await page.getByRole('switch', { name: '3D chibi companion' }).click();
  await mascot.waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('switch', { name: '3D chibi companion' }).waitFor();
  assert.equal(await mascot.count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.uiStyle), 'depth');
  pass('The 3D chibi is drawn, gets angry, calms down, falls and lands, remembers, hides while watching and stays off when switched off');

  await page.setViewportSize({ width: 1000, height: 640 });
  await page.keyboard.press('Control+1');
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => [...document.querySelectorAll('.topbar > *')].filter(el => { const box = el.getBoundingClientRect(); return box.width && box.right > innerWidth - 138; }).map(el => `${el.className || el.tagName} ends at ${Math.round(el.getBoundingClientRect().right)} of ${innerWidth}`));
  assert.deepEqual(overflow, [], 'top bar controls must stay clear of the window buttons');
  await shot('small-window');
  pass('The top bar fits the smallest window');
  assert.deepEqual(errors, []);
  pass('No renderer errors');
} catch (error) {
  failure = error.stack ?? String(error);
  const open = app.windows()[0];
  if (open) { console.error(await open.evaluate(() => [location.hash, document.activeElement?.outerHTML.slice(0, 120), document.querySelector('.page-tabs')?.outerHTML.slice(0, 900)]).catch(String)); await open.screenshot({ path: path.join(artifacts, 'failure.png') }).catch(() => undefined); }
  console.error(failure, errors);
} finally {
  await app.close();
  writeFileSync(path.join(artifacts, 'report.json'), JSON.stringify({ passed: !failure, checks, errors, failure }, null, 2) + '\n');
  if (failure) process.exitCode = 1;
}
