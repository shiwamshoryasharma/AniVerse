import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Info, Play, Star } from 'lucide-react';
import type { MediaCard } from '../../../app/shared/types';
import { call } from '../lib/bridge';
import { availableEpisodes, countdown, formatLabel, pendingRelease, seasonLabel, statusLabel, titleOf } from '../lib/format';
import { TagChip } from './TagChip';

/** Detail pane shown beside a highlighted search suggestion: the same facts as the card hover preview. */
export function MediaPeek({ media, lang, spoilerShield, go }: {
  media: MediaCard; lang: Parameters<typeof titleOf>[1]; spoilerShield: boolean; go: (path: string) => void;
}) {
  const { data: extra, isLoading } = useQuery({
    queryKey: ['hover', media.id], queryFn: () => call('meta.hover', { id: media.id }), staleTime: Infinity, retry: false,
  });
  const aired = availableEpisodes(media);
  const release = pendingRelease(media);
  const description = extra?.description ?? media.description;
  return <aside className="desktop-search-detail" aria-label={titleOf(media, lang) + ' details'}>
    <div className="peek-banner" style={{ backgroundImage: `url("${media.banner ?? media.cover}")` }} />
    <div className="peek-body">
      <div className="peek-title clamp-2">{titleOf(media, lang)}</div>
      <div className="row wrap" style={{ gap: 5 }}>
        {media.score ? <span className="chip accent"><Star size={11} fill="currentColor" /> {(media.score / 10).toFixed(1)}</span> : null}
        <span className="chip fmt">{formatLabel(media.format)}</span>
        <span className={media.status === 'RELEASING' ? 'chip ok' : 'chip'}>{statusLabel(media.status)}</span>
        {media.isAdult && <span className="chip err">18+</span>}
      </div>
      {media.genres.length > 0 && <div className="row wrap" style={{ gap: 5 }}>
        {media.genres.slice(0, 5).map(genre => <TagChip key={genre} name={genre} go={go} />)}
      </div>}
      <dl>
        <dt>Episodes</dt>
        <dd>{media.episodes ? media.episodes : aired ? `${aired}+` : '—'}{media.duration ? ` · ${media.duration} min` : ''}
          {media.nextAiring ? ` · EP ${media.nextAiring.episode} in ${countdown(media.nextAiring.airingAt)}` : ''}</dd>
        <dt>Season</dt><dd>{seasonLabel(media.season, media.seasonYear) || '—'}</dd>
        <dt>Studio</dt><dd className="ellipsis">{extra ? extra.studios.join(', ') || '—' : isLoading ? '…' : '—'}</dd>
      </dl>
      {!spoilerShield && description && <p className="peek-desc clamp-4">{description}</p>}
      <div className="row">
        <button type="button" className="btn primary sm grow" onMouseDown={event => event.preventDefault()}
          onClick={() => go(`/watch/${media.id}/1`)}>
          {release?.title ? <><CalendarClock size={13} /> {release.action}</> : <><Play size={13} fill="currentColor" /> Watch</>}
        </button>
        <button type="button" className="btn sm grow" onMouseDown={event => event.preventDefault()}
          onClick={() => go(`/anime/${media.id}`)}><Info size={13} /> Details</button>
      </div>
    </div>
  </aside>;
}
