import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { _electron } from 'playwright-core';

const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const cache = path.join(root, 'test/cache/ui-2.7.1');
const artifacts = path.join(root, 'test/artifacts/ui-2.7.1');
for (const folder of [cache, artifacts]) mkdirSync(folder, { recursive: true });
const run = mkdtempSync(path.join(cache, 'scroll-'));
const profile = path.join(run, 'profile'), config = path.join(run, 'config'), temp = path.join(run, 'temp');
for (const folder of [profile, config, temp]) mkdirSync(folder);
writeFileSync(path.join(config, 'streaming-sites.txt'), '');

const seed = path.join(run, 'seed.cjs');
await build({
  stdin: { contents: "export { Store } from './app/core/db/store'; export { AniListClient } from './app/core/metadata/anilist';", resolveDir: root },
  outfile: seed, bundle: true, platform: 'node', format: 'cjs', external: ['node:sqlite'],
});
const require = createRequire(import.meta.url);
const { Store, AniListClient } = require(seed);
const store = new Store(path.join(profile, 'aniverse.db'));
const raw = JSON.parse(readFileSync(path.join(root, 'test/fixtures/anilist-home.json'), 'utf8')).data.trending.media[0];
const entries = Array.from({ length: 36 }, (_, i) => {
  const title = 'Fixture ' + i;
  return {
    ...raw, id: i + 100, title: { english: title, romaji: title, native: null, userPreferred: title },
    episodes: 28, status: 'FINISHED', nextAiringEpisode: null,
    coverImage: { large: 'https://neutral-art.test/poster.gif', extraLarge: null, color: null },
    bannerImage: 'https://neutral-art.test/banner.gif',
  };
});
const now = Math.floor(Date.now() / 1000);
const episodes = entries.map((media, i) => ({ id: i + 1, episode: 1, airingAt: now - 120 - i, media }));
const data = {
  Page: { media: entries, airingSchedules: episodes, pageInfo: { currentPage: 1, total: entries.length, hasNextPage: false } },
  trending: { media: entries }, popularSeason: { media: entries }, topRated: { media: entries },
  spotlight: { media: entries.slice(0, 2) }, recent: { airingSchedules: episodes },
  upcoming: { media: [{ ...entries[0], id: 555, status: 'NOT_YET_RELEASED', startDate: { year: 2090, month: 1, day: 1 } }] },
};
const api = new AniListClient(async () => new Response(JSON.stringify({ data })), store, { showAdult: () => false, token: () => null });
await api.home();
await api.latest();
store.setKv('settings', { updates: { autoCheck: false, autoDownload: false }, privacy: { adblock: false } });
store.setKv('changelog:lastSeen', JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version);
store.close();

const app = await _electron.launch({
  executablePath: require('electron'), args: [root], cwd: root, timeout: 60000,
  env: { ...process.env, ANIVERSE_HEADLESS: '1', ANIVERSE_DATA_DIR: profile, ANIVERSE_CONFIG_DIR: config, TEMP: temp, TMP: temp, TMPDIR: temp },
});
const checks = [];
let failure = null;
try {
  await app.evaluate(({ session }, fixture) => session.defaultSession.protocol.handle('https', request =>
    new URL(request.url).hostname === 'graphql.anilist.co'
      ? new Response(JSON.stringify({ data: fixture }), { headers: { 'Content-Type': 'application/json' } })
      : new Response(Buffer.from('R0lGODlhAQABAPAAAP8AAAAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64'), { headers: { 'Content-Type': 'image/gif' } })
  ), data);
  const page = await app.firstWindow(), main = page.locator('.main');
  await page.locator('.latest-episodes .mcard').nth(35).waitFor({ state: 'attached' });
  await page.getByRole('heading', { name: 'All-time favourites' }).waitFor({ state: 'attached' });
  const measure = () => main.evaluate(el => ({ y: el.scrollTop, height: el.scrollHeight }));
  for (const viewport of [{ width: 1200, height: 750 }, { width: 1024, height: 700 }]) {
    await page.setViewportSize(viewport);
    await page.mouse.move(Math.round(viewport.width * 0.48), Math.round(viewport.height * 0.65));
    await main.evaluate(el => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(350);
    const atBottom = await measure();
    assert.ok(atBottom.y > 1800, 'Fixture needs enough off-screen content for multiple wheel steps');
    const up = [atBottom], down = [];
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, -175);
      await page.waitForTimeout(160);
      up.push(await measure());
    }
    down.push(up.at(-1));
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, 160);
      await page.waitForTimeout(160);
      down.push(await measure());
    }
    await page.waitForTimeout(450);
    const settled = await measure();
    checks.push({ viewport, up, down, settled });
    for (const [name, levels, direction] of [['up', up, -1], ['down', down, 1]]) {
      assert.ok((levels.at(-1).y - levels[0].y) * direction > 650, 'Home should scroll ' + name);
      assert.ok(levels.every((entry, i) => !i || (entry.y - levels[i - 1].y) * direction >= -2),
        'Scroll reversed direction at width ' + viewport.width + ' while moving ' + name);
    }
    assert.ok([...up, ...down, settled].every(entry => Math.abs(entry.height - atBottom.height) <= 2), 'Off-screen sections changed the page height');
    assert.ok(Math.abs(settled.y - down.at(-1).y) <= 2, 'The page moved after the user stopped scrolling');
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop), 0);
    console.log('[PASS] Home keeps its scroll height and follows wheel input at ' + viewport.width + ' px');
  }
} catch (error) {
  failure = error.stack ?? String(error);
  console.error(failure);
} finally {
  await app.close();
  writeFileSync(path.join(artifacts, 'scroll-position.json'), JSON.stringify({ passed: !failure, checks, failure }, null, 2) + '\n');
  if (failure) process.exitCode = 1;
}
