import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseSitesConfig } from '../../app/core/config/sitesConfig';
import { Store } from '../../app/core/db/store';
import { AniListClient, browseQuery, browseVariables, currentSeason, mapCard } from '../../app/core/metadata/anilist';
import { SourceRegistry, WebSiteAdapter } from '../../app/core/sources/registry';
import type { SiteFetcher } from '../../app/core/sources/types';
import { RustWebParser } from '../../app/core/sources/webParser';
import { buildSearchUrl, isValidTemplate, siteDomain } from '../../app/core/sources/web';
import { parseYouTubeFeed, toEpisodes, YouTubeAdapter } from '../../app/core/sources/youtube';
import { pendingRelease } from '../../app/shared/release';
import type { MediaRef } from '../../app/shared/types';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

const parser = new RustWebParser(() => readFileSync(new URL('../../dist/electron/web-parser.wasm', import.meta.url)));

describe('web search discovery', () => {
  it('finds a GET search form', () => {
    expect(parser.discover(fixture('site-form.html'), 'https://stream-two.test/home').fallback?.template).toBe('https://stream-two.test/filter?keyword={query}');
  });
  it('falls back to schema.org SearchAction', () => {
    expect(parser.discover(fixture('site-jsonld.html'), 'https://www.stream-four.test/').fallback).toEqual({ template: 'https://www.stream-four.test/search?query={query}', via: 'jsonld' });
  });
  it('parses OpenSearch descriptions', () => {
    const xml = '<OpenSearchDescription><Url type="text/html" template="https://x.to/search?q={searchTerms}&amp;page={startPage?}"/></OpenSearchDescription>';
    expect(parser.openSearch(xml)).toBe('https://x.to/search?q={query}');
  });
  it('prefers an HTML OpenSearch entry and preserves fragments and fixed parameters', () => {
    const xml = '<os:OpenSearchDescription xmlns:os="http://a9.com/-/spec/opensearch/1.1/">' +
      '<os:Url type="application/json" template="https://stream.test/api?q={searchTerms}"/>' +
      '<os:Url template="https://stream.test/find?ignored={startPage?}&amp;q={searchTerms}&amp;lang=ja#results" type="text/html"/>' +
      '</os:OpenSearchDescription>';
    expect(parser.openSearch(xml)).toBe('https://stream.test/find?q={query}&lang=ja#results');
  });

  it('parses real tags, decodes attribute entities, ranks forms and rejects unsupported actions', () => {
    const html = '<!-- <form action="/wrong"><input type="search" name="q"></form> -->' +
      '<script>var text = "<link href=/fake type=application/opensearchdescription+xml>";</script>' +
      '<link type=application/opensearchdescription+xml href="/open?lang=ja&amp;device=desktop">' +
      '<form action="javascript:alert(1)"><input name=q type=search></form>' +
      '<form method=post action=/search><input name=q type=search></form>' +
      '<form action=/browse><input name=title></form>' +
      '<form action="/search?q=old&amp;q=duplicate&amp;type=tv"><input type=hidden name=type value="sub &amp; dub"><input name=q type=SEARCH></form>';
    expect(parser.discover(html, 'https://stream.test/start')).toEqual({
      openSearch: 'https://stream.test/open?lang=ja&device=desktop',
      fallback: { template: 'https://stream.test/search?q={query}&type=sub+%26+dub', via: 'form' },
    });
  });

  it('keeps the WASM parser import-free and handles rejected input without poisoning later parses', () => {
    const bytes = readFileSync(new URL('../../dist/electron/web-parser.wasm', import.meta.url));
    expect(WebAssembly.Module.imports(new WebAssembly.Module(bytes))).toEqual([]);
    const base = 'https://stream.test/';
    expect(parser.discover('x'.repeat(8 * 1024 * 1024 + 1), base)).toEqual({ openSearch: null, fallback: null });
    expect(parser.discover('<form action=/search><input type=search name=q></form>', base).fallback?.template).toBe(base + 'search?q={query}');
  });

  it('keeps hidden form inputs and builds URLs', () => {
    const html = '<form action="/browse"><input type="hidden" name="type" value="anime"><input name="q"></form>';
    const t = parser.discover(html, 'https://a.to/').fallback?.template;
    expect(t).toBe('https://a.to/browse?type=anime&q={query}');
    expect(buildSearchUrl(t!, 'Black Clover')).toBe('https://a.to/browse?type=anime&q=Black+Clover');
    expect(buildSearchUrl('https://a.to/search/{query}', 'a b')).toBe('https://a.to/search/a%20b');
    expect(isValidTemplate('javascript:{query}')).toBe(false);
    expect(siteDomain('www.sub.example.co.uk')).toBe('example.co.uk');
    expect(siteDomain('stream-one.test')).toBe('stream-one.test');
  });
});

describe('YouTube adapter helpers', () => {
  const feed = `<feed>
    <entry><yt:videoId>aaaaaaaaaaa</yt:videoId><title>Frieren Episode 2 [Multi-Subs]</title><published>2026-10-01T10:00:00+00:00</published><media:thumbnail url="https://i.ytimg.com/a.jpg"/></entry>
    <entry><yt:videoId>bbbbbbbbbbb</yt:videoId><title>Frieren Episode 1 [Multi-Subs]</title><published>2026-09-24T10:00:00+00:00</published></entry>
    <entry><yt:videoId>ccccccccccc</yt:videoId><title>Frieren | Official Trailer</title><published>2026-09-01T10:00:00+00:00</published></entry>
  </feed>`;
  it('parses the RSS feed into ordered episodes', () => {
    const videos = parseYouTubeFeed(parser, feed);
    expect(videos).toHaveLength(3);
    expect(toEpisodes(parser, videos, ['Frieren'], 0.6).map((e) => [e.number, e.ref])).toEqual([
      [1, 'bbbbbbbbbbb'],
      [2, 'aaaaaaaaaaa'],
    ]);
  });

  it('reads channel metadata and normalizes namespaced feed fields without changing video identity', () => {
    const id = 'UCabcdefghijklmnopqrstuv';
    expect(parser.youtubeChannel('<link href="https://www.youtube.com/channel/' + id + '" rel="canonical"><meta content="Movies &amp; friends" property="og:title">'))
      .toEqual({ channelId: id, title: 'Movies & friends' });
    expect(parser.youtubeChannel('<script>{"externalId":"' + id + '"}</script>')?.channelId).toBe(id);
    const xml = '<feed xmlns:yt="http://example.test/yt" xmlns:media="http://example.test/media">' +
      '<entry data-fixture="true"><yt:videoId>aaaaaaaaaaa</yt:videoId><title>Test &#x26; Title</title>' +
      '<media:group><media:title>Other title</media:title><media:thumbnail height="90" url="https://image.test/a?v=1&amp;lang=ja"/></media:group></entry>' +
      '<entry><yt:videoId>bbbbbbbbbbb</yt:videoId><title><![CDATA[Second & final]]></title></entry>' +
      '<entry><yt:videoId>bad</yt:videoId></entry></feed>';
    expect(parser.youtubeFeed(xml)).toEqual([
      { videoId: 'aaaaaaaaaaa', title: 'Test & Title', thumbnail: 'https://image.test/a?v=1&lang=ja', published: null },
      { videoId: 'bbbbbbbbbbb', title: 'Second & final', thumbnail: null, published: null },
    ]);
  });

  it('matches episodes through the registry without an API key (RSS)', async () => {
    const store = new Store(':memory:');
    const fetcher: SiteFetcher = {
      get: vi.fn(async (_id: string, url: string) => {
        if (url.includes('/feeds/videos.xml')) return { status: 200, url, text: feed, headers: {} };
        return { status: 200, url, text: '<link rel="canonical" href="https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv">', headers: {} };
      }),
    };
    const yt = new YouTubeAdapter(vi.fn(), fetcher, store, () => '', parser);
    const registry = new SourceRegistry(store, fetcher, [new WebSiteAdapter(), yt], parser);
    registry.setEntries(parseSitesConfig('https://www.youtube.com/@MuseAsia/channels').entries);
    const ref: MediaRef = { id: 1, idMal: null, titles: ['Frieren'], episodes: 28, format: 'TV', seasonYear: 2023 };
    const match = await registry.match('yt-museasia', ref);
    expect(match.mode).toBe('episodes');
    expect(match.episodes.map((e) => e.number)).toEqual([1, 2]);
    expect(match.note).toMatch(/API key/);
    expect(await registry.streams('yt-museasia', 'aaaaaaaaaaa')).toEqual([{ type: 'youtube', videoId: 'aaaaaaaaaaa', label: 'YouTube · official embed' }]);
    // Channel id is resolved once and cached.
    await registry.match('yt-museasia', { ...ref, id: 2 });
    expect((fetcher.get as ReturnType<typeof vi.fn>).mock.calls.filter((c) => !String(c[1]).includes('feeds')).length).toBe(1);
  });
});

it('fetches private YouTube channel and feed metadata through the issued partition without caching it in the profile', async () => {
  const store = new Store(':memory:');
  try {
    const get = vi.fn(async (_id: string, url: string) => ({ url, status: 200, headers: {}, text: url.includes('feeds') ? '<feed></feed>' : '<meta itemprop=identifier content=UCxxxxxxxxxxxxxxxxxxxxxx>' }));
    const registry = new SourceRegistry(store, { get }, [new YouTubeAdapter(vi.fn(), { get }, store, () => '', parser)], parser);
    registry.setEntries(parseSitesConfig('https://www.youtube.com/@FixtureChannel').entries);
    const media: MediaRef = { id: 73, idMal: null, titles: ['Fixture Series'], episodes: null, format: 'TV', seasonYear: 2026 };
    const partition = 'private-fixture-yt-fixturechannel';
    await registry.match('yt-fixturechannel', media, partition);
    expect(get).toHaveBeenNthCalledWith(1, 'yt-fixturechannel', 'https://www.youtube.com/@FixtureChannel', { partition });
    expect(get).toHaveBeenNthCalledWith(2, 'yt-fixturechannel', expect.stringContaining('/feeds/videos.xml'), { accept: 'application/atom+xml', partition });
    expect(store.getKv('yt:channel:@fixturechannel', null)).toBeNull();
    expect(store.cacheGet('yt:eps:UCxxxxxxxxxxxxxxxxxxxxxx:73:rss')).toBeNull();
  } finally { store.close(); }
});

describe('SourceRegistry (web)', () => {
  it('requests an OpenSearch description through the source fetcher and falls back after a failed refresh', async () => {
    const store = new Store(':memory:');
    try {
      let valid = true;
      const get = vi.fn(async (_id: string, url: string) => ({
        url, status: 200, headers: {},
        text: url.endsWith('/index.xml')
          ? (valid ? '<OpenSearchDescription><Url type="text/html" template="https://stream.test/os?q={searchTerms}"/></OpenSearchDescription>' : '<invalid>')
          : '<link type=application/opensearchdescription+xml href=/index.xml><form action=/search><input name=q></form>',
      }));
      const registry = new SourceRegistry(store, { get }, [new WebSiteAdapter()], parser);
      registry.setEntries(parseSitesConfig('https://stream.test/').entries);
      expect(await registry.discover('stream-test')).toMatchObject({ searchTemplate: 'https://stream.test/os?q={query}', searchTemplateSource: 'opensearch' });
      expect(get).toHaveBeenCalledWith('stream-test', 'https://stream.test/index.xml', { accept: 'application/opensearchdescription+xml' });
      await registry.discover('stream-test');
      expect(get).toHaveBeenCalledTimes(2);
      valid = false;
      expect(await registry.discover('stream-test', true)).toMatchObject({ searchTemplate: 'https://stream.test/search?q={query}', searchTemplateSource: 'form' });
    } finally { store.close(); }
  });

  it('discovers search, honours overrides and pins', async () => {
    const store = new Store(':memory:');
    const fetcher: SiteFetcher = { get: vi.fn(async (_id: string, url: string) => ({ status: 200, url, text: fixture('site-form.html'), headers: {} })) };
    const registry = new SourceRegistry(store, fetcher, [new WebSiteAdapter()], parser);
    registry.setEntries(parseSitesConfig('https://stream-two.test/home\nhttps://stream-one.test/home').entries);
    const ref: MediaRef = { id: 7, idMal: null, titles: ['Black Clover'], episodes: null, format: 'TV', seasonYear: 2017 };

    const match = await registry.match('stream-two-test', ref);
    expect(match.pageUrl).toBe('https://stream-two.test/filter?keyword=Black+Clover');
    expect(registry.get('stream-two-test').searchTemplateSource).toBe('form');

    registry.update('stream-two-test', { searchTemplate: 'https://stream-two.test/search?q={query}' });
    expect((await registry.match('stream-two-test', ref)).pageUrl).toBe('https://stream-two.test/search?q=Black+Clover');
    expect(() => registry.update('stream-two-test', { searchTemplate: 'https://stream-two.test/search' })).toThrow(/\{query\}/);

    store.setPin('stream-two-test', 7, 'https://stream-two.test/watch/black-clover');
    expect(await registry.match('stream-two-test', ref)).toMatchObject({ pageUrl: 'https://stream-two.test/watch/black-clover', pinned: true });

    registry.update('stream-one-test', { enabled: false });
    await expect(registry.match('stream-one-test', ref)).rejects.toThrow(/disabled/);
    expect(registry.list().map((s) => s.partition)).toEqual(['persist:src-stream-two-test', 'persist:src-stream-one-test']);
  });
});

describe('AniList client', () => {
  const home = JSON.parse(fixture('anilist-home.json'));

  it('uses exact broadcasts and observed cadence for later episode estimates', async () => {
    const store = new Store(':memory:');
    const day = 86400;
    const next = Math.floor(Date.now() / 1000) + 2 * day;
    const media = { ...home.data.trending.media[0], status: 'RELEASING', episodes: 6, nextAiringEpisode: { episode: 4, airingAt: next } };
    const query = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { query } = JSON.parse(String(init?.body));
      const data = query.includes('recentAiring') ? {
        recentAiring: { airingSchedules: [{ episode: 3, airingAt: next - 2 * day }, { episode: 2, airingAt: next - 4 * day }] },
        upcomingAiring: { airingSchedules: [{ episode: 5, airingAt: next + 8 * day }] },
      } : { Media: media };
      return new Response(JSON.stringify({ data }));
    });
    try {
      const client = new AniListClient(query, store, { showAdult: () => false, token: () => null }, parser);
      const details = await client.details(media.id);
      expect(details.airingForecast).toEqual([
        { episode: 4, airingAt: next, exact: true },
        { episode: 5, airingAt: next + 8 * day, exact: true },
        { episode: 6, airingAt: next + 10 * day, exact: false },
      ]);
      expect(pendingRelease(details, 5, next + 30)).toMatchObject({ exact: true, at: next + 8 * day });
      expect(pendingRelease(details, 6, next + 30)).toMatchObject({ exact: false, at: next + 10 * day });
      expect(pendingRelease(details, 7, next + 30)).toBeNull();
      expect(query).toHaveBeenCalledTimes(2);
    } finally { store.close(); }
  });

  it('keeps a weekly estimate when the supplemental airing schedule is unavailable', async () => {
    const store = new Store(':memory:');
    const next = Math.floor(Date.now() / 1000) + 86400;
    const media = { ...home.data.trending.media[0], status: 'RELEASING', episodes: 2, nextAiringEpisode: { episode: 1, airingAt: next } };
    try {
      const client = new AniListClient(async (_url, init) => new Response(JSON.stringify(
        String(init?.body).includes('recentAiring') ? { data: null } : { data: { Media: media } },
      )), store, { showAdult: () => false, token: () => null }, parser);
      const details = await client.details(media.id);
      expect(details.airingForecast?.[1]).toEqual({ episode: 2, airingAt: next + 7 * 86400, exact: false });
    } finally { store.close(); }
  });

  it('maps media cards', () => {
    const raw = home.data.trending.media[0];
    const [card] = parser.metadataCards([raw]);
    expect(card).toEqual(mapCard(raw));
    expect(card.id).toBeTypeOf('number');
    expect(card.cover).toMatch(/^https:\/\//);
    expect(Array.isArray(card.genres)).toBe(true);
  });

  it('builds browse variables', () => {
    const vars = browseVariables({ search: ' frieren ', genres: ['Drama'], sort: 'SCORE_DESC', minScore: 70, excludeLibrary: true }, [5, 6], false);
    expect(vars).toMatchObject({ search: 'frieren', genre_in: ['Drama'], sort: ['SEARCH_MATCH', 'SCORE_DESC'], averageScore_greater: 69, id_not_in: [5, 6], isAdult: false });
    // Unset filters are omitted, never sent as null (AniList 500s on some null args).
    expect(browseVariables({}, [], true)).toEqual({ page: 1, perPage: 30, sort: ['POPULARITY_DESC'] });
    const q = browseQuery(['genre_in', 'sort']);
    expect(q).toContain('$genre_in: [String]');
    expect(q).toContain('genre_in: $genre_in');
    expect(q).not.toContain('id_not_in');
  });

  it('computes AniList seasons', () => {
    expect(currentSeason(new Date(2026, 9, 22))).toEqual({ season: 'FALL', year: 2026 });
    expect(currentSeason(new Date(2026, 11, 5))).toEqual({ season: 'WINTER', year: 2027 });
  });

  it('caches nearby home requests and fails offline without cached data', async () => {
    const initialNow=Date.now();
    const bucketStart=initialNow-initialNow%300000;
    const clock=vi.spyOn(Date,'now').mockReturnValue(bucketStart+10000);
    const store=new Store(':memory:');
    try {
      const fetchFn=vi.fn(async()=>new Response(JSON.stringify(home),{status:200}));
      const client=new AniListClient(fetchFn,store,{showAdult:()=>false,token:()=>null});
      const first=await client.home();
      expect(first.trending.length).toBe(20);
      expect(first.spotlight.every(m=>m.banner)).toBe(true);
      clock.mockReturnValue(bucketStart+12000);
      await client.home();
      expect(fetchFn).toHaveBeenCalledTimes(1);
      store.cachePurge(true);
      const offline=new AniListClient(vi.fn(async()=>{throw new Error('offline');}),store,{showAdult:()=>false,token:()=>null});
      await expect(offline.home()).rejects.toThrow(/failed/);
    } finally { store.close();clock.mockRestore(); }
  });

  it('requires a token for authenticated operations', async () => {
    const client = new AniListClient(vi.fn(), new Store(':memory:'), { showAdult: () => false, token: () => null });
    await expect(client.query('query { Viewer { id } }', {}, { auth: true })).rejects.toThrow(/Connect your AniList/);
  });
});
