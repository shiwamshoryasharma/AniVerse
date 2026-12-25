// The built app with thirty sample titles and no network, for the UI tests: `await inApp('ui-2.9.1', async ({ app, page, pass }) => { … })`.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { _electron } from 'playwright-core';

const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));

export async function inApp(name, body) {
const cache = path.join(root, 'test/cache', name), artifacts = path.join(root, 'test/artifacts', name);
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

  await body({ app, page, hash, at, shot, pass, errors });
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
}
