import { readFileSync } from 'node:fs';
import { RustWebParser } from '../../app/core/sources/webParser';
import { describe, expect, it } from 'vitest';
import { Store } from '../../app/core/db/store';
import { parseRecipes, recipeFor } from '../../app/core/sources/recipes';
import { isSourceCatalogueUrl } from '../../app/core/sources/text';
import { pageScript } from '../../electron/sitePage';

const parser = new RustWebParser(() => readFileSync('dist/electron/web-parser.wasm'));
const titleKey = (url: string) => parser.sourceRoute(url).key;
const deriveEpisodeUrl = (links: Record<number, string>, episode: number) => parser.navigationPlan('', links, episode).derived;

describe('site navigator helpers', () => {
  it('derives sibling episode URLs from query and path patterns', () => {
    expect(deriveEpisodeUrl({ 1: 'https://stream-one.test/watch/frieren-x1?ep=1&lang=sub' }, 3)).toBe('https://stream-one.test/watch/frieren-x1?ep=3&lang=sub');
    expect(deriveEpisodeUrl({ 0: 'https://stream-two.test/anime/frieren', 2: 'https://stream-two.test/watch/frieren-6ri4s/ep-2' }, 11)).toBe('https://stream-two.test/watch/frieren-6ri4s/ep-11');
    expect(deriveEpisodeUrl({ 4: 'https://x.to/frieren-episode-4' }, 5)).toBe('https://x.to/frieren-episode-5');
    // No numeric pattern → nothing to derive.
    expect(deriveEpisodeUrl({ 1: 'https://x.to/watch/abc123' }, 2)).toBeNull();
    expect(deriveEpisodeUrl({ 0: 'https://x.to/anime/frieren' }, 2)).toBeNull();
  });

  it('plans current, cached and sibling routes without swapping series', () => {
    const target = 'https://stream-one.test/watch/skybound/2';
    const links = { 1: target.replace('/2', '/1'), 2: target };
    expect(parser.navigationPlan(target + '?lang=dub', links, 2)).toEqual({ current: true, cached: target, derived: null });
    expect(parser.navigationPlan('https://stream-one.test/watch/copper/2', links, 2)).toEqual({ current: false, cached: target, derived: null });
    expect(parser.navigationPlan(target, { 1: 'https://stream-one.test/watch/skybound/1' }, 3).derived).toBe('https://stream-one.test/watch/skybound/3');
    expect(parser.navigationPlan('', { 1: 'https://stream-one.test/watch/skybound?ep=1&ep=7&lang=dub' }, 2).derived).toBe('https://stream-one.test/watch/skybound?ep=2&lang=dub');
  });

  it('reads episode routes, catalogue locations and slugs', () => {
    expect(parser.sourceRoute('https://stream-one.test/watch/skybound/0005/')).toMatchObject({ episode: 5, slug: 'skybound', catalogue: false });
    expect(parser.sourceRoute('https://stream-one.test/#/catalogue?ep=1')).toMatchObject({ episode: null, catalogue: true });
    expect(parser.sourceRoute('https://stream-one.test/watch/copper/12345')).toMatchObject({ episode: null, catalogue: false });
    expect(parser.sourceRoute('about:blank')).toMatchObject({ episode: null, catalogue: false });
  });

  it('compares pages of the same title regardless of episode', () => {
    expect(titleKey('https://stream-one.test/watch/frieren?ep=1&lang=sub')).toBe(titleKey('https://www.stream-one.test/watch/frieren?ep=7'));
    expect(titleKey('https://stream-two.test/watch/frieren/ep-1')).toBe(titleKey('https://stream-two.test/watch/frieren/ep-12'));
    expect(titleKey('https://stream-two.test/watch/frieren/2/ep-1')).toBe(titleKey('https://stream-two.test/watch/frieren'));
    expect(titleKey('https://stream-two.test/watch/frieren/ep-1')).not.toBe(titleKey('https://stream-two.test/watch/other/ep-1'));
  });

  it('builds search-friendly queries', () => {
    expect(parser.searchQueries(['Frieren: Beyond Journey’s End', 'Sousou no Frieren'])).toEqual(['Frieren Beyond Journeys End', 'Sousou no Frieren', 'Frieren']);
    expect(parser.searchQueries(['Re:ZERO -Starting Life in Another World-'])).toEqual(['Re ZERO Starting Life in Another World']);
    expect(parser.searchQueries(['One Piece', 'ONE PIECE'])).toEqual(['One Piece']);
  });

  it('distinguishes provider catalogue routes and watch links', () => {
    expect(isSourceCatalogueUrl('https://stream-one.test/search')).toBe(true);
    expect(isSourceCatalogueUrl('https://stream-one.test/#/catalogue?ep=1')).toBe(true);
    expect(isSourceCatalogueUrl('https://stream-one.test/watch/star-painter-2?ep=1')).toBe(false);
    expect(parser.searchQueries(["A Painter's Tale Season 2", 'Gaka Monogatari 2nd Season'])).toContain("A Painter's Tale");
  });

  it('serialises the in-page script with its arguments', () => {
    const code = pageScript({ op: 'findEpisode', episode: 7, slug: 'frieren' });
    expect(code).toContain('"episode":7');
    expect(() => new Function(code)).not.toThrow();
  });
});

describe('site recipes', () => {
  it('parses recipes, drops bad search templates and resolves by domain', () => {
    const { recipes, warnings } = parseRecipes(
      JSON.stringify({
        $comment: 'ignored',
        'www.stream-one.test': { search: 'https://stream-one.test/search?q={query}', episodeLink: 'a[data-episode="{n}"]', bogus: 1 },
        'bad.to': { search: 'https://bad.to/search' },
      }),
    );
    expect(recipes['stream-one.test']).toEqual({ search: 'https://stream-one.test/search?q={query}', episodeLink: 'a[data-episode="{n}"]' });
    expect(recipes['bad.to']).toEqual({});
    expect(warnings).toHaveLength(1);
    expect(recipeFor(recipes, 'sub.stream-one.test')?.search).toContain('{query}');
    expect(parseRecipes('{oops').warnings[0]).toMatch(/not valid JSON/);
  });
});

describe('learned site links', () => {
  it('stores, lists and clears links per title', () => {
    const store = new Store(':memory:');
    store.setSiteLink('stream-two-test', 7, 0, 'https://stream-two.test/anime/x');
    store.setSiteLink('stream-two-test', 7, 3, 'https://stream-two.test/watch/x/ep-3');
    store.setSiteLink('stream-two-test', 7, 3, 'https://stream-two.test/watch/x/ep-3?server=2');
    expect(store.getSiteLinks('stream-two-test', 7)).toEqual({ 0: 'https://stream-two.test/anime/x', 3: 'https://stream-two.test/watch/x/ep-3?server=2' });
    store.clearSiteLinks('stream-two-test', 7);
    expect(store.getSiteLinks('stream-two-test', 7)).toEqual({});
  });
});
