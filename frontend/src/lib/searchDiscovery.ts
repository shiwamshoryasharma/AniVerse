import { discoveryScore } from '../../../app/core/metadata/search';
import type { BrowseQuery, BrowseSort, HomeData, MediaCard, MediaFormat, MediaLibraryState, MediaSeason, MediaStatus } from '../../../app/shared/types';

export const SEARCH_HELP = 'Filters: #tag  genre:romance  -genre:horror  year:2024  season:fall  score:>80  eps:<13  format:movie  status:airing  country:jp  sort:new. Use quotes or hyphens for names with spaces.';

export function readQuery(p: URLSearchParams): BrowseQuery {
  const list = (k: string) => (p.get(k) ? p.get(k)!.split(',').filter(Boolean) : undefined);
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : undefined);
  return {
    search: p.get('search') ?? undefined,
    genres: list('genres'),
    excludedGenres: list('exclude'),
    tags: list('tags'),
    formats: list('formats') as MediaFormat[] | undefined,
    season: (p.get('season') as MediaSeason) ?? undefined,
    year: num('year'),
    status: (p.get('status') as MediaStatus) ?? undefined,
    country: (p.get('country') as BrowseQuery['country']) ?? undefined,
    sourceMaterial: p.get('source') ?? undefined,
    minScore: num('score'),
    minEpisodes: num('minEp'),
    maxEpisodes: num('maxEp'),
    sort: (p.get('sort') as BrowseSort) ?? undefined,
    excludeLibrary: p.get('hideLibrary') === '1' || undefined,
  };
}

const WORDS: Record<string, [param: string, values: Record<string, string>]> = {
  format: ['formats', { tv: 'TV', short: 'TV_SHORT', tvshort: 'TV_SHORT', movie: 'MOVIE', film: 'MOVIE', ova: 'OVA', ona: 'ONA', special: 'SPECIAL', music: 'MUSIC' }],
  status: ['status', { airing: 'RELEASING', releasing: 'RELEASING', finished: 'FINISHED', completed: 'FINISHED', upcoming: 'NOT_YET_RELEASED', hiatus: 'HIATUS', cancelled: 'CANCELLED' }],
  season: ['season', { winter: 'WINTER', spring: 'SPRING', summer: 'SUMMER', fall: 'FALL', autumn: 'FALL' }],
  country: ['country', { jp: 'JP', japan: 'JP', kr: 'KR', korea: 'KR', cn: 'CN', china: 'CN', tw: 'TW', taiwan: 'TW' }],
  sort: ['sort', { popular: 'POPULARITY_DESC', trending: 'TRENDING_DESC', score: 'SCORE_DESC', top: 'SCORE_DESC', new: 'START_DATE_DESC', newest: 'START_DATE_DESC', updated: 'UPDATED_AT_DESC', favourites: 'FAVOURITES_DESC', title: 'TITLE_ROMAJI', episodes: 'EPISODES_DESC' }],
};
type Names = { genres: string[]; tags: string[] } | undefined;
export const plainName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Turns `#isekai -genre:horror year:2024 score:>80 blade` into Browse filters; words that are not a known filter stay in the title. */
export function parseSearch(text: string, known: Names): URLSearchParams {
  const found = new URLSearchParams(), title: string[] = [];
  const add = (key: string, value: string) => found.set(key, [...new Set([...(found.get(key)?.split(',') ?? []), value])].join(','));
  for (const [token, minus, rawKey, hash, rawValue, quoted] of text.matchAll(/(-?)(?:([a-z]+):|(#))?("([^"]*)"|\S+)/gi)) {
    const key = rawKey?.toLowerCase(), value = quoted ?? rawValue, name = plainName(value);
    const [, less, more, low, high] = value.match(/^(<=?)?(>=?)?(\d+(?:\.\d+)?)(?:-(\d+))?$/) ?? [];
    const number = Number(low);
    const words = key && Object.hasOwn(WORDS, key) ? WORDS[key] : undefined, word = words && Object.hasOwn(words[1], name) ? words[1][name] : undefined;
    if (hash || key === 'tag' || key === 'genre' || (minus && !key)) {
      const genre = known?.genres.find(entry => plainName(entry) === name), tag = known?.tags.find(entry => plainName(entry) === name);
      if (genre) add(minus ? 'exclude' : 'genres', genre);
      else if (tag && !minus) add('tags', tag);
      else title.push(token);
    } else if (!minus && words && word) {
      if (key === 'format') add(words[0], word); else found.set(words[0], word);
    }
    else if (!minus && key === 'year' && /^\d{4}$/.test(value)) found.set('year', value);
    else if (!minus && key === 'score' && low && !less) found.set('score', String(Math.min(100, Math.round(number <= 10 ? number * 10 : number))));
    else if (!minus && (key === 'eps' || key === 'episodes') && low) {
      if (!less) found.set('minEp', String(more === '>' ? number + 1 : number));
      if (!more) found.set('maxEp', less === '<' ? String(number - 1) : high ?? low);
    } else title.push(token);
  }
  if (title.length) found.set('search', title.join(' '));
  return found;
}

/** Titles already loaded this session that match, shown while AniList answers. */
export function localMatches(query: string, catalogue: MediaCard[]) {
  return [...new Map(catalogue.map(media => [media.id, media])).values()]
    .map(media => ({ media, score: discoveryScore(query, [media.title.english, media.title.romaji, media.title.native]) }))
    .filter(({ score }) => score >= 0.8).sort((a, b) => b.score - a.score || (b.media.score ?? 0) - (a.media.score ?? 0)).slice(0, 8).map(({ media }) => media);
}

export function searchCatalogue(home: HomeData | undefined) {
  if (!home) return [];
  return [...(home.trending ?? []), ...(home.popularSeason ?? []), ...(home.topRated ?? []),
    ...(home.spotlight ?? []), ...(home.recentlyAired ?? []).map(({ media }) => media)];
}

export function rankSuggestions(
  catalogue: MediaCard[],
  seeds: (MediaCard | undefined)[],
  related: ReadonlyArray<ReadonlyArray<MediaCard>>,
  excluded: ReadonlySet<number>,
  showAdult: boolean,
) {
  const genres = new Map<string, number>(), recommendations = new Map<number, number>();
  for (const [index, seed] of seeds.entries()) {
    if (!seed || (!showAdult && seed.isAdult)) continue;
    const weight = 1 / (1 + index * 0.45);
    for (const genre of new Set(seed.genres)) genres.set(genre, (genres.get(genre) ?? 0) + weight);
    related[index]?.slice(0, 8).forEach(({ id }, position) => {
      recommendations.set(id, (recommendations.get(id) ?? 0) + 2 * weight / (1 + position * 0.25));
    });
  }
  const distinct = new Map<number, MediaCard>();
  const add = (media: MediaCard) => {
    if (!excluded.has(media.id) && !distinct.has(media.id) && (showAdult || !media.isAdult) &&
      media.status !== 'NOT_YET_RELEASED' && media.status !== 'CANCELLED') distinct.set(media.id, media);
  };
  catalogue.forEach(add);
  for (const [index, titles] of related.entries()) {
    if (seeds[index] && (showAdult || !seeds[index]?.isAdult)) titles.slice(0, 8).forEach(add);
  }
  const ranking = [...distinct.values()].map((media, index) => ({
    media,
    index,
    taste: (recommendations.get(media.id) ?? 0) +
      media.genres.reduce((score, genre) => score + (genres.get(genre) ?? 0), 0) / Math.sqrt(Math.max(1, media.genres.length)),
  }));
  ranking.sort((a, b) => b.taste - a.taste || (a.taste ? (b.media.score ?? 0) - (a.media.score ?? 0) : 0) || a.index - b.index);
  return {
    personalized: (ranking[0]?.taste ?? 0) > 0,
    items: ranking.slice(0, 6).map(({ media }) => media),
  };
}

export function completedInLibrary(media: MediaCard, state: MediaLibraryState | null | undefined) {
  if (state?.entry?.status === 'COMPLETED') return true;
  if (!media.episodes || media.status !== 'FINISHED') return false;
  const total = media.episodes;
  const finished = new Set(state?.progress?.filter(row => row.completed && row.episode >= 1 && row.episode <= total).map(row => row.episode));
  return finished.size === total;
}
