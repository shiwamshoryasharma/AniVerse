import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, LayoutGrid, Plus, X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { call, onEvent } from '../lib/bridge';
import { cx, titleOf } from '../lib/format';
import { NAV, PAGES } from '../lib/pages';
import { keys, useSettings } from '../lib/queries';

/** The compiler caches calls by their arguments, so the location key keeps this fresh. */
const historyIndex = (_key: string) => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/** Back, forward and the start menu, beside the logo. */
export function NavButtons() {
  const navigate = useNavigate(), location = useLocation(), type = useNavigationType();
  const menu = useRef<HTMLDialogElement>(null);
  const index = historyIndex(location.key);
  const [trail, setTrail] = useState({ key: location.key, last: index });
  if (trail.key !== location.key) setTrail({ key: location.key, last: type === 'PUSH' ? index : Math.max(trail.last, index) });
  const open = (path: string) => { menu.current?.close(); navigate(path); };

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey) return;
      const page = NAV[Number(event.key) - 1];
      if (event.key.toLowerCase() === 'j') { if (menu.current?.open) menu.current.close(); else menu.current?.showModal(); }
      else if (page) { menu.current?.close(); navigate(page.to); }
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [navigate]);

  const tiles = (settings: boolean) => PAGES.filter(page => page.settings === settings).map(({ to, label, icon: Icon }) =>
    <button type="button" key={to} className="start-tile" onClick={() => open(to)}><Icon size={24} aria-hidden="true" /><span>{label}</span></button>);
  return <div className="nav-buttons">
    <button type="button" className="icon-btn" aria-label="Back" title="Back (Alt+Left)" disabled={index === 0} onClick={() => navigate(-1)}><ArrowLeft size={17} /></button>
    <button type="button" className="icon-btn" aria-label="Forward" title="Forward (Alt+Right)" disabled={index >= trail.last} onClick={() => navigate(1)}><ArrowRight size={17} /></button>
    <button type="button" className="icon-btn" aria-label="Start menu" title="Start menu (Ctrl+J)" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}><LayoutGrid size={17} /></button>
    <dialog ref={menu} className="start-menu" aria-label="Start menu" onClick={event => event.target === event.currentTarget && menu.current?.close()}>
      <div className="start-body">
        <h3>Pages</h3><div className="start-grid">{tiles(false)}</div>
        <h3>Settings</h3><div className="start-grid">{tiles(true)}</div>
        <p className="faint"><kbd>Ctrl 1–8</kbd> pages · <kbd>Ctrl T</kbd> new tab · <kbd>Ctrl Tab</kbd> next tab · <kbd>Ctrl W</kbd> close tab · <kbd>Ctrl K</kbd> search</p>
      </div>
    </dialog>
  </div>;
}

function TabLabel({ path }: { path: string }) {
  const lang = useSettings().appearance.titleLanguage;
  const [, id, episode] = path.match(/^\/(?:anime|watch)\/(\d+)(?:\/(\d+))?/) ?? [];
  // Reads the title the page already loaded; it never fetches on its own.
  const { data } = useQuery({ queryKey: keys.details(Number(id)), queryFn: () => call('meta.details', { id: Number(id) }), enabled: false });
  const base = path.split('?')[0];
  if (id) return <>{data ? titleOf(data, lang) : 'Anime'}{episode ? ` · EP ${episode}` : ''}</>;
  return <>{(PAGES.find(page => page.to === base) ?? PAGES.find(page => page.to !== '/' && base.startsWith(page.to)))?.label ?? (base.startsWith('/settings') ? 'Settings' : 'AniVerse')}</>;
}

/**
 * Page tabs. They live in memory only, so a private title leaves no trace.
 * shortcut: a background tab keeps its address and scroll position, not a live page; keep pages mounted if playback must go on behind other tabs.
 */
export function PageTabs() {
  const navigate = useNavigate(), location = useLocation();
  const here = location.pathname + location.search;
  const [tabs, setTabs] = useState([{ id: 0, path: here }]);
  const [active, setActive] = useState(0);
  // The address bar is ahead of React while a page is still loading.
  const stored = () => tabs.map(tab => tab.id === active ? { ...tab, path: window.location.hash.slice(1) || '/' } : tab);
  const show = (tab: { id: number; path: string }) => { setActive(tab.id); navigate(tab.path, { state: { restore: true } }); };
  const add = (path: string, front: boolean) => {
    if (tabs.length >= 12) return;
    const tab = { id: Math.max(...tabs.map(({ id }) => id)) + 1, path };
    setTabs([...stored(), tab]);
    if (front) show(tab);
  };
  const close = (id: number) => {
    if (tabs.length < 2) return;
    const all = stored(), at = all.findIndex(tab => tab.id === id), rest = all.filter(tab => tab.id !== id);
    setTabs(rest);
    if (id === active) show(rest[Math.min(at, rest.length - 1)]);
  };
  const pick = (id: number) => { if (id === active) return; const all = stored(); setTabs(all); show(all.find(tab => tab.id === id)!); };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 't') add('/', true);
    else if (key === 'w') close(active);
    else if (key === 'tab') pick(tabs[(tabs.findIndex(({ id }) => id === active) + (event.shiftKey ? tabs.length - 1 : 1)) % tabs.length].id);
    else return;
    event.preventDefault();
  });
  const onOpen = useEffectEvent((event: Event) => add((event as CustomEvent<string>).detail, false));
  const forget = useEffectEvent(() => setTabs([{ id: active, path: here }]));
  useEffect(() => {
    const key = (event: KeyboardEvent) => onKey(event), open = (event: Event) => onOpen(event);
    window.addEventListener('keydown', key);
    window.addEventListener('aniverse:tab', open);
    const off = onEvent('privacy.changed', () => forget());
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('aniverse:tab', open); off(); };
  }, []);

  if (tabs.length < 2) return null;
  return <div className="page-tabs" role="group" aria-label="Open tabs">
    {tabs.map(tab => <span key={tab.id} className={cx('page-tab', tab.id === active && 'active')} onAuxClick={event => event.button === 1 && close(tab.id)}>
      <button type="button" className="ellipsis" aria-current={tab.id === active ? 'page' : undefined} onClick={() => pick(tab.id)}><TabLabel path={tab.id === active ? here : tab.path} /></button>
      <button type="button" className="icon-btn" aria-label="Close tab" title="Close tab (Ctrl+W)" onClick={() => close(tab.id)}><X size={12} /></button>
    </span>)}
    <button type="button" className="icon-btn" aria-label="New tab" title="New tab (Ctrl+T)" onClick={() => add('/', true)}><Plus size={15} /></button>
  </div>;
}
