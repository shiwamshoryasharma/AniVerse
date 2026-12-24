import { ArrowUpRight, BadgeCheck, Hash, Search, Sparkles, TrendingUp, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { HomeData, MediaCard, Page } from '../../../app/shared/types';
import { onEvent } from '../lib/bridge';
import { cx, formatLabel, titleOf } from '../lib/format';
import { usePrivacy } from '../lib/privacy';
import { keys, useBrowse, useGenres, useSearch, useSettings } from '../lib/queries';
import { PAGES } from '../lib/pages';
import { localMatches, parseSearch, plainName, readQuery, searchCatalogue, SEARCH_HELP } from '../lib/searchDiscovery';
import { useCompletedResults, useSearchDiscovery } from '../lib/useSearchDiscovery';
import { Spinner } from './common';
import { MediaPeek } from './MediaPeek';
import '../styles/desktop-search.css';
import { coverSize } from '../lib/images';

export function DesktopSearch() {
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listbox = useId();
  const navigate = useNavigate();
  const { titleLanguage: lang, showAdult, spoilerShield } = useSettings().appearance;
  const { data: privacy } = usePrivacy();
  const viewedId = Number(useLocation().pathname.match(/^\/(?:anime|watch)\/(\d+)(?:\/|$)/)?.[1]);
  const context = privacy?.privateMediaIds.includes(viewedId) ? { ...privacy, incognito: true } : privacy;
  const term = text.trim();
  const typing = term.length >= 2;
  const qc = useQueryClient();
  const known = useGenres(open).data;
  const filters = parseSearch(term, known), filtered = [...filters.keys()].some(key => key !== 'search');
  const settled = open && typing && term === debounced;
  const search = useSearch(settled && !filtered ? debounced : '');
  const browse = useBrowse(readQuery(filters), settled && filtered);
  const found = !settled ? undefined : filtered ? browse.data?.pages[0]?.items.slice(0, 10) : search.data;
  const cached = () => [...searchCatalogue(qc.getQueryData<HomeData>(keys.home)),
    ...qc.getQueriesData<InfiniteData<Page<MediaCard>>>({ queryKey: ['browse'] }).flatMap(([, data]) => data?.pages.flatMap(page => page.items) ?? [])];
  const results = !open || !typing ? [] : found ?? (filtered ? [] : localMatches(term, cached()));
  const needle = plainName(term.replace(/^(#|tag:|genre:|>)/i, ''));
  const starts = (name: string) => needle.length >= 2 && plainName(name).startsWith(needle);
  const jumps = !open || !term ? [] : [
    ...PAGES.filter(page => starts(page.label) || page.keys.split(' ').some(starts)).slice(0, 4).map(({ to, label, icon }) => ({ to, label, icon })),
    ...[['genres', known?.genres], ['tags', known?.tags]].flatMap(([param, names]) => (names as string[] | undefined ?? []).filter(starts).slice(0, 5)
      .map(label => ({ to: `/browse?${param as string}=${encodeURIComponent(label)}`, label, icon: Hash }))),
  ];
  const discovery = useSearchDiscovery(open && !term, context, showAdult);
  const completed = useCompletedResults(results, context);
  const items = typing ? results : term ? [] : discovery.items;
  const pending = typing ? (term !== debounced || search.isFetching || browse.isFetching) : !term && discovery.pending;
  const selection = active === null ? (typing ? 0 : -1) : active;
  const selected = items[selection];
  const Icon = discovery.personalized ? Sparkles : TrendingUp;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term), 220);
    return () => window.clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setOpen(true);
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('keydown', shortcut);
    const clearPrivate = onEvent('privacy.changed', () => {
      setText('');
      setDebounced('');
      setActive(null);
      setOpen(false);
    });
    return () => { window.removeEventListener('keydown', shortcut); clearPrivate(); };
  }, []);

  const close = () => { setOpen(false); setActive(null); };
  const viewAll = '/browse?' + filters.toString();
  const go = (path: string) => { close(); input.current?.blur(); navigate(path); };
  const handleKeys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!items.length) return;
      event.preventDefault();
      const next = Math.max(-1, Math.min(items.length - 1, selection + (event.key === 'ArrowDown' ? 1 : -1)));
      setActive(next);
      document.getElementById(listbox + '-' + next)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      const exact = active === null && jumps.find(jump => plainName(jump.label) === needle);
      if (exact) go(exact.to);
      else if (filtered && active === null) go(viewAll);
      else if (selected) go('/anime/' + selected.id);
      else if (term) go(viewAll);
    }
  };

  return <div className="search desktop-search" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
    <Search size={17} aria-hidden="true" />
    <input ref={input} className="input" placeholder="Search anime, #tags, pages…" title={SEARCH_HELP} value={text} role="combobox"
      aria-label="Search anime" aria-controls={open ? listbox : undefined} aria-expanded={open} aria-autocomplete="list"
      aria-activedescendant={open && selected ? listbox + '-' + selection : undefined}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={handleKeys}
      onChange={event => { setText(event.target.value); setActive(null); setOpen(true); }}
    />
    {text ? <button type="button" className="desktop-search-clear icon-btn" aria-label="Clear search"
      onClick={() => { setText(''); setDebounced(''); setActive(null); input.current?.focus(); }}><X size={14} /></button> : <kbd>Ctrl K</kbd>}
    {open && <div className="suggest desktop-search-popover">
      <div className="desktop-search-list">
      <div className="desktop-search-heading">
        {term ? <Search size={16} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}
        <strong>{term ? 'Search results' : discovery.personalized ? 'For you' : 'Trending anime'}</strong>
        {pending && <Spinner size="sm" />}
      </div>
      {jumps.length > 0 && <div className="row wrap desktop-search-jumps" role="group" aria-label="Go to">
        {jumps.map(({ to, label, icon: JumpIcon }) => <button type="button" className="chip" key={to} onMouseDown={event => event.preventDefault()} onClick={() => go(to)}><JumpIcon size={12} aria-hidden="true" /> {label}</button>)}
      </div>}
      <div id={listbox} role="listbox" aria-label={term ? 'Search results' : 'Anime suggestions'} aria-busy={pending}>
        {items.map((media, index) => {
          const title = titleOf(media, lang);
          const alternate = [media.title.romaji, media.title.english, media.title.native].find(name => name && name !== title);
          const info = typing ? [alternate, formatLabel(media.format), media.seasonYear, media.episodes ? media.episodes + ' eps' : null]
            : [(media.genres ?? []).slice(0, 2).join(' · ') || formatLabel(media.format), media.seasonYear];
          return <div key={media.id} id={listbox + '-' + index} role="option" aria-selected={selection === index}
            className={cx('suggest-item', selection === index && 'active')}
            onMouseEnter={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => go('/anime/' + media.id)}>
            {media.cover && <img src={coverSize(media.cover, 'medium')} loading="lazy" decoding="async" width={36} height={50} alt="" />}
            <div className="desktop-search-text">
              <strong className="ellipsis">{title}</strong>
              <span className="ellipsis faint">{info.filter(Boolean).join(' · ')}</span>
            </div>
            {completed.has(media.id) && <span className="chip ok desktop-search-completed"><BadgeCheck size={12} aria-hidden="true" /> Completed</span>}
          </div>;
        })}
      </div>
      {!pending && items.length === 0 && <div className="desktop-search-empty" role="status">
        {typing ? search.isError || browse.isError ? 'Search is temporarily unavailable.' : 'No matching titles.' : term ? 'Type at least two characters.' :
          discovery.unavailable ? 'Suggestions are temporarily unavailable.' : 'No suggestions available. Search for an anime by title.'}
      </div>}
      {typing && <button type="button" className="suggest-foot desktop-search-all" onClick={() => go(viewAll)}>View all results<ArrowUpRight size={13} aria-hidden="true" /></button>}
      </div>
      {selected && <MediaPeek key={selected.id} media={selected} lang={lang} spoilerShield={spoilerShield} go={go} />}
    </div>}
  </div>;
}
