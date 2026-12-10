import type { HomeData, MediaCard, MediaLibraryState } from '../../../app/shared/types';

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
