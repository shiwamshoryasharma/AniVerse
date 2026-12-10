import type { WebContents } from 'electron';
import { readFileSync, statSync } from 'node:fs';
import type { Store } from '../app/core/db/store';
import { isChallengeTitle } from '../app/core/net/cloudflare';
import { parseRecipes, recipeFor, type RecipeBook, type SiteRecipe } from '../app/core/sources/recipes';
import type { SourceRegistry } from '../app/core/sources/registry';
import { episodeFromUrl, isSourceCatalogueUrl, seriesMarkers } from '../app/core/sources/text';
import { buildSearchUrl, siteDomain } from '../app/core/sources/web';
import { sleep } from '../app/core/util';
import { desktopAudioOptions } from './desktopSiteAudio';
import type { OpenEpisodeRequest, OpenEpisodeResult, ProbeResult, SiteOption, SiteOptions, SiteStatusEvent, SourceInfo, SiteEpisodeCard } from '../app/shared/types';
import { FOCUS_CSS, pageScript, recipeSelector, SCROLLBAR_CSS, type PageOp, type PickResult, type RawSiteOption } from './sitePage';

const WORLD = 1017;
const INSPECT_AUDIO = 'data-aniverse-inspect-audio';
// These rules can be suspended for a synchronous native-control read/click. The page is
// restored in the same task, before Chromium can paint the rest of the source website.
const SCAN_AUDIO = pageScript({ op: 'siteOptions' });
const visibleFocus = ':root:not([' + INSPECT_AUDIO + '])';
const DESKTOP_FOCUS_CSS = FOCUS_CSS.replace(/([^{}]+)\{/g, (_rule, selectors: string) =>
  ':is(' + selectors.trim() + '):where(' + visibleFocus + ', ' + visibleFocus + ' *) {',
);
const PENDING_FOCUS_CSS =
  'html[data-aniverse-player-only]:not([data-aniverse-inspect-audio]):not(:has(body[data-aniverse-chain] [data-aniverse-player]))::after,' +
  'html[data-aniverse-player-only]:not([data-aniverse-inspect-audio]):has(body :not([data-aniverse-chain]) > [data-aniverse-player])::after' +
  '{content:"" !important;position:fixed !important;inset:0 !important;display:block !important;background:#000 !important;z-index:2147483647 !important}';
const EMPTY_OPTIONS: SiteOptions = { types: [], servers: [] };

/** Removes episode markers so pages of the same title compare equal. */
export function titleKey(url: string): string {
  try {
    const u = new URL(url);
    for (const k of ['ep', 'episode', 'e', 'lang', 'server']) u.searchParams.delete(k);
    const path = u.pathname
      .replace(/\/(?:episode|ep)[-_]?\d{1,4}\/?$/i, '')
      .replace(/[-_](?:episode|ep)[-_]?\d{1,4}\/?$/i, '')
      .replace(/(\/watch\/[^/]+)\/\d{1,4}\/?$/i, '$1')
      .replace(/\/+$/, '');
    return `${u.host.replace(/^www\./, '')}${path}?${u.searchParams.toString()}`;
  } catch {
    return url;
  }
}

/** Builds episode N's URL from a known episode URL that carries its number. */
export function deriveEpisodeUrl(known: Record<number, string>, n: number): string | null {
  for (const [key, url] of Object.entries(known)) {
    const m = Number(key);
    if (!m || m === n) continue;
    try {
      const u = new URL(url);
      if (episodeFromUrl(url) !== m) continue;
      for (const k of ['ep', 'episode', 'e']) {
        if (u.searchParams.get(k) === String(m)) {
          u.searchParams.set(k, String(n));
          return u.toString();
        }
      }
      const path = u.pathname.replace(new RegExp(`((?:episode|ep)[-_/]?)0*${m}(?=/|$|-|\\.)`, 'i'), `$1${n}`);
      if (path !== u.pathname) {
        u.pathname = path;
        return u.toString();
      }
      const watch = u.pathname.replace(new RegExp(`(/watch/[^/]+/)0*${m}(/?)$`, 'i'), `$1${n}$2`);
      if (watch !== u.pathname) {
        u.pathname = watch;
        return u.toString();
      }
    } catch {
      // ignore malformed entries
    }
  }
  return null;
}

/**
 * Search terms that site search boxes match reliably: punctuation stripped
 * (curly apostrophes break many sites), then the short head of the title
 * ("Frieren" for "Frieren: Beyond Journey’s End"), then the romaji title.
 * Results are still matched against the full titles.
 */
export function searchQueries(titles: string[]): string[] {
  const clean = (t: string) =>
    t
      .replace(/[’'`´]/g, '')
      .replace(/[“”"!?.,;:()[\]{}~|/\\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const out: string[] = [];
  const add = (q: string) => {
    if (q.length >= 3 && !out.some((x) => x.toLowerCase() === q.toLowerCase())) out.push(q);
  };
  if (titles[0]) {
    const lead = titles[0];
    add(clean(lead));
    const markers = seriesMarkers(lead);
    if (markers.season !== null) {
      add(markers.title.replace(/[’´]/g, "'").trim());
      add(clean(markers.title));
    }
  }
  for (const title of titles.slice(1,5)) add(clean(title));
  const head = titles[0]?.split(/\s*[:–—]\s*|\s+-\s+/)[0] ?? '';
  if (head.length >= 4) add(clean(head));
  return out.slice(0, 6);
}

/** Path segment that identifies the title on the site (`/anime/<slug>` → slug). */
function slugOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const seg = parts.find((p, i) => i > 0 && !/^(?:ep|episode)[-_]?\d+$/i.test(p) && !/^\d+$/.test(p)) ?? parts[0];
    return seg && seg.length >= 4 ? seg : null;
  } catch {
    return null;
  }
}

/** Groups raw page options for the renderer (servers of the active audio type first). */
export function toSiteOptions(raw: RawSiteOption[] | null): SiteOptions {
  if (!raw?.length) return EMPTY_OPTIONS;
  const map = (o: RawSiteOption): SiteOption => ({ kind: o.kind, label: o.label, value: o.value, active: o.active, group: o.group });
  const types = raw.filter((o) => o.kind === 'type').map(map);
  const activeType = types.find((t) => t.active)?.value ?? null;
  let servers = raw.filter((o) => o.kind === 'server').map(map);
  if (activeType && servers.some((s) => s.group)) servers = servers.filter((s) => !s.group || s.group === activeType);
  return { types, servers };
}

interface NavigationMethod {
  version: 1;
  origin: string;
  at: number;
  searchOpener?: string;
  searchInput?: string;
  titleLink?: string;
  watchLink?: string;
  episodeLink?: string;
  episodeStage?: 'direct' | 'episodesTab' | 'watchLink';
}

interface SitePreference {
  type?: string;
  server?: string;
}

/**
 * Drives a source webview to a title's episode page using the site's own
 * search, links and buttons (in an isolated world), then isolates the site's
 * player and exposes its SUB/DUB and server switches. It never extracts media
 * URLs — the site's own player plays.
 */
export class SiteNavigator {
  private jobs = new Map<number, number>();
  private redirects = new WeakMap<WebContents, { source: SourceInfo; blocked: boolean; destination?: string }>();

  navigationBlocked(wc: WebContents, destination?: string) {
    const request = this.redirects.get(wc);
    if (!request) return false;
    if (!request.blocked) Object.assign(request, { blocked: true, destination });
    return true;
  }
  private pageGeneration = new Map<number, number>();
  private episodeContexts = new Map<number, {sourceId: string; mediaId: number; episode: number; slug: string | null; pageKey: string; url: string; generation: number; job: number}>();
  private focusCss = new Map<number, string>();
  private focusWanted = new Map<number, boolean>();
  private focusGen = new Map<number, number>();
  private recipes: RecipeBook = {};
  private recipesMtime = -1;

  constructor(
    private store: Store,
    private registry: SourceRegistry,
    private recipesFile: string,
    private emit: (e: SiteStatusEvent) => void,
    private probe: (wc: WebContents) => Promise<ProbeResult | null>,
    private autoplay: () => boolean,
    private control?: (wc: WebContents, action: 'seek' | 'play' | 'pause', value?: number) => Promise<boolean>,
    private artwork?:(wc:WebContents,url:string)=>string|null,
    private observeAudio?:(sourceId:string,mediaId:number,cards:SiteEpisodeCard[])=>void,
    private allowNavigate?: (wc: WebContents, source: SourceInfo, url: string) => boolean,
  ) {}

  /** Recipes are re-read when the file changes (cheap mtime check). */
  book(): RecipeBook {
    try {
      const mtime = statSync(this.recipesFile).mtimeMs;
      if (mtime !== this.recipesMtime) {
        const parsed = parseRecipes(readFileSync(this.recipesFile, 'utf8'));
        for (const w of parsed.warnings) console.warn(`[recipes] ${w}`);
        this.recipes = parsed.recipes;
        this.recipesMtime = mtime;
      }
    } catch {
      this.recipes = {};
    }
    return this.recipes;
  }

  private navigationMethod(source: SourceInfo, mediaId: number, recipe: SiteRecipe | null): NavigationMethod | null {
    if (!source.partition.startsWith('persist:') || this.store.isPrivate(mediaId) || recipe?.cacheLinks === false) return null;
    const origin = new URL(source.url).origin;
    const saved = this.store.getKv<Partial<NavigationMethod> | null>(`site-method:${source.id}`, null);
    const method: NavigationMethod = { version: 1, origin, at: Date.now() };
    if (!saved || saved.version !== 1 || saved.origin !== origin || typeof saved.at !== 'number' ||
      !Number.isFinite(saved.at) || saved.at > Date.now() || Date.now() - saved.at > 30 * 86400000) return method;
    for (const key of ['searchOpener', 'searchInput', 'titleLink', 'watchLink', 'episodeLink'] as const) {
      const selector = saved[key];
      if (typeof selector === 'string' && selector.length > 0 && selector.length <= 300) method[key] = selector;
    }
    if (saved.episodeStage === 'direct' || saved.episodeStage === 'episodesTab' || saved.episodeStage === 'watchLink') method.episodeStage = saved.episodeStage;
    return method;
  }

  /** Applies app scrollbars and re-applies focus mode after every page load. */
  attach(wc: WebContents) {
    const restyle = () => {
      if (wc.isDestroyed()) return;
      void wc.insertCSS(SCROLLBAR_CSS).catch(() => undefined);
      if (this.focusWanted.get(wc.id)) setTimeout(() => void this.focus(wc, true, null), 1200);
    };
    wc.on('did-start-navigation', details => {
      if (!details.isMainFrame) return;
      this.pageGeneration.set(wc.id, (this.pageGeneration.get(wc.id) ?? 0) + 1);
      if (!details.isSameDocument) {
        this.focusCss.delete(wc.id);
        this.focusGen.set(wc.id, (this.focusGen.get(wc.id) ?? 0) + 1);
      }
    });
    wc.on('dom-ready', restyle);
    wc.on('did-frame-finish-load',(_event,isMainFrame)=>{if(!isMainFrame&&this.focusWanted.get(wc.id))void this.focusChildren(wc,true);});
    wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
      if (isMainFrame) this.pageGeneration.set(wc.id, (this.pageGeneration.get(wc.id) ?? 0) + 1);
      if (isMainFrame && this.focusWanted.get(wc.id)) setTimeout(() => void this.focus(wc, true, null), 1200);
    });
    wc.once('destroyed', () => {
      this.jobs.delete(wc.id);
      this.pageGeneration.delete(wc.id);
      this.episodeContexts.delete(wc.id);
      this.focusCss.delete(wc.id);
      this.focusWanted.delete(wc.id);
      this.focusGen.delete(wc.id);
    });
  }

  /** Player documents inside cross-origin embeds need their own layout repair. No media URLs or source data leave the frame. */
  private async focusChildren(wc:WebContents,on:boolean) {
    if(wc.isDestroyed())return;
    let root:WebContents['mainFrame'],frames:WebContents['mainFrame'][];
    try{root=wc.mainFrame;frames=root.framesInSubtree;}catch{return;}
    for(const frame of frames){
      try{
      if(frame===root||frame.detached||/recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com/i.test(frame.url))continue;
      if(wc.isDestroyed()||this.focusWanted.get(wc.id)!==on)return;
      const code=on
        ?'(()=>{const result='+pageScript({op:'markPlayer',keep:true,sticky:true})+';if(!result?.found)return;let style=document.getElementById("aniverse-frame-focus");if(!style){style=document.createElement("style");style.id="aniverse-frame-focus";document.documentElement.append(style);}style.textContent='+JSON.stringify(FOCUS_CSS + PENDING_FOCUS_CSS)+';})()'
        :pageScript({op:'releasePlayer'})+';document.getElementById("aniverse-frame-focus")?.remove();';
      await frame.executeJavaScript(code);
      }catch{/* Sites routinely replace or dispose nested player frames during navigation. */}
    }
  }

  private page<T>(wc: WebContents, op: PageOp): Promise<T | null> {
    return this.runPage<T>(wc, op.op, pageScript(op));
  }

  private async runPage<T>(wc: WebContents, operation: string, code: string): Promise<T | null> {
    if (wc.isDestroyed()) return null;
    try {
      return (await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }], true)) as T;
    } catch (err) {
      // Navigations abort scripts routinely; anything else is a bug in a page op worth seeing.
      const message = err instanceof Error ? err.message : String(err);
      if (!/destroyed|navigat|context|frame/i.test(message)) console.warn('[site] '+operation+' failed: '+message);
      return null;
    }
  }

  private async settle(wc: WebContents, alive: () => boolean, extraMs = 900, status?: (m: string) => void) {
    const deadline = Date.now() + 20000;
    while (alive() && wc.isLoading() && Date.now() < deadline) await sleep(150);
    // Wait out a Cloudflare interstitial (the user may need to complete it).
    const cfDeadline = Date.now() + 90000;
    while (alive() && isChallengeTitle(wc.getTitle()) && Date.now() < cfDeadline) {
      status?.('Waiting for the site’s security check…');
      await sleep(500);
    }
    if (extraMs > 0 && alive()) await sleep(extraMs);
  }

  private async load(wc: WebContents, url: string, alive: () => boolean, status?: (m: string) => void) {
    if (!alive()) return;
    const request = this.redirects.get(wc);
    if (request && this.allowNavigate && !this.allowNavigate(wc, request.source, url)) {
      this.navigationBlocked(wc);
      return;
    }
    await wc.loadURL(url).catch(error => {
      if (alive() && !String(error).includes('ERR_ABORTED')) throw Error('This source page could not load.');
    });
    await this.settle(wc, alive, 0, status);
  }

  private async poll<T>(fn: () => Promise<T | null>, alive: () => boolean, timeoutMs: number): Promise<T | null> {
    const deadline = Date.now() + timeoutMs;
    while (alive() && Date.now() < deadline) {
      const r = await fn();
      if (r && (!Array.isArray(r) || r.length)) return r;
      await sleep(450);
    }
    return null;
  }

  private onSite(source: SourceInfo, url: string) {
    try {
      return siteDomain(new URL(url).hostname) === siteDomain(source.host);
    } catch {
      return false;
    }
  }

  async openEpisode(wc: WebContents, source: SourceInfo, req: OpenEpisodeRequest): Promise<OpenEpisodeResult> {
    const token = (this.jobs.get(wc.id) ?? 0) + 1;
    this.jobs.set(wc.id, token);
    this.episodeContexts.delete(wc.id);
    const redirect: { source: SourceInfo; blocked: boolean; destination?: string } = { source, blocked: false };
    const currentJob = () => this.jobs.get(wc.id) === token && !wc.isDestroyed();
    const alive = () => currentJob() && !redirect.blocked;
    const status = (message: string | null) => {
      if (alive()) this.emit({ webContentsId: wc.id, sourceId: source.id, message });
    };
    const N = req.episode;
    const season = req.titles.map(title => seriesMarkers(title).season).find(value => value !== null) ?? 1;
    const titleCheck = () => this.page<{ score: number; checked: number; conflict?: boolean }>(wc, { op: 'titleCheck', titles: req.titles, season });
    const wrongPage = async () => isSourceCatalogueUrl(wc.getURL()) || !!(await titleCheck())?.conflict;
    const recipe = recipeFor(this.book(), source.host);
    const cache = recipe?.cacheLinks !== false;
    const method = this.navigationMethod(source, req.mediaId, recipe);
    const links = cache ? this.store.getSiteLinks(source.id, req.mediaId) : {};
    const pinned = this.store.getPin(source.id, req.mediaId);
    let titlePage: string | null = pinned ?? links[0] ?? null;
    const episodeCards=new Map<number,SiteEpisodeCard>();
    const readCards=async()=>{
      if(!alive())return;
      const cards=await this.page<SiteEpisodeCard[]>(wc,{op:'episodeCards',slug:slugOf(titlePage)});
      if (!alive()) return;
      for(const card of cards??[]){
        const prior=episodeCards.get(card.episode);
        episodeCards.set(card.episode,{...card,thumbnail:prior?.thumbnail??(card.thumbnail?this.artwork?.(wc,card.thumbnail)??null:null),audio:[...new Set([...(prior?.audio??[]),...card.audio])]});
      }
    };
    // Keep the site quiet while AniVerse works behind the loading screen.
    if (!req.adopt) wc.setAudioMuted(true);

    const finish = async (ok: boolean, via: OpenEpisodeResult['via'], message: string | null): Promise<OpenEpisodeResult> => {
      if (!alive()) return fail(null, via);
      const url = wc.getURL();
      if (ok && await wrongPage()) return fail('The source opened a catalogue or a different season.', via, 'not-found');
      if(ok&&alive()&&(await this.page<{missing:boolean}>(wc,{op:'availability'}))?.missing)return fail('This source no longer has the requested page.',via,'not-found');
      if (!alive()) return fail(null, via);
      if (ok && cache && this.onSite(source, url)) {
        this.store.setSiteLink(source.id, req.mediaId, N, url);
        if (!links[0] && !pinned && titlePage) this.store.setSiteLink(source.id, req.mediaId, 0, titlePage);
        if (method && !this.store.isPrivate(req.mediaId) && source.partition.startsWith('persist:')) this.store.setKv(`site-method:${source.id}`, { ...method, at: Date.now() });
      }
      let focused = false;
      let options = EMPTY_OPTIONS;
      if (ok && alive()) {
        await readCards();
        if(alive()&&!this.store.isPrivate(req.mediaId))this.observeAudio?.(source.id,req.mediaId,[...episodeCards.values()]);
        status('Getting the player ready…');
        options = await this.applyPreferences(wc, source, alive);
        await readCards();
        if (!alive()) return fail(null, via);
        const resolvedUrl = wc.getURL();
        this.episodeContexts.set(wc.id, {
          sourceId: source.id, mediaId: req.mediaId, episode: N, slug: slugOf(titlePage),
          pageKey: titleKey(resolvedUrl), url: resolvedUrl, generation: this.pageGeneration.get(wc.id) ?? 0, job: token,
        });
        if (req.focus ?? true) focused = await this.focus(wc, true, recipe);
        if (alive()) wc.setAudioMuted(false);
        if (focused && alive() && !req.adopt) await this.kickPlayback(wc, alive);
      } else if (alive()) {
        wc.setAudioMuted(false);
      }
      if (!alive()) return fail(null, via);
      status(null);
      return { ok, url, via, focused, message, options,episodes:ok?[...episodeCards.values()]:[] };
    };
    const fail = (message: string | null, via: OpenEpisodeResult['via'] = null, failure: OpenEpisodeResult['failure'] = 'unavailable'): OpenEpisodeResult => {
      if (!currentJob()) failure = 'cancelled';
      else {
        if (redirect.blocked) {
          failure = redirect.destination ? 'redirect' : 'unavailable';
          message = 'This source redirected outside its configured site.';
        } else if (isChallengeTitle(wc.getTitle())) {
          failure = 'blocked';
          message = 'Complete this source’s security check, then retry the episode.';
        }
        wc.setAudioMuted(false);
        this.emit({ webContentsId: wc.id, sourceId: source.id, message: null });
      }
      return { ok: false, failure, destinationSourceId: redirect.destination, url: wc.isDestroyed() ? '' : wc.getURL(), via, focused: false, message, options: EMPTY_OPTIONS };
    };

    this.redirects.set(wc, redirect);
    try {
      const current = wc.getURL();
      const known = Object.entries(links)
        .filter(([k]) => Number(k) > 0)
        .map(([, u]) => u);

      // 0. The site already shows this episode.
      if (req.adopt || (links[N] && links[N] === current)) return await finish(true, 'current', null);
      if (episodeFromUrl(current) === N && known.some((u) => titleKey(u) === titleKey(current))) return await finish(true, 'current', null);

      // 1. Learned episode page, or one derived from a sibling episode's URL pattern.
      if (links[N]) {
        status(`Loading episode ${N}…`);
        await this.load(wc, links[N], alive, status);
        if (!alive()) return fail(null);
        if (!await wrongPage()) return await finish(true, 'cache', null);
        if (cache) this.store.clearSiteLinks(source.id, req.mediaId);
        titlePage = pinned ?? null;
      }
      const derived = links[N] ? null : deriveEpisodeUrl(links, N);
      if (derived) {
        status(`Loading episode ${N}…`);
        await this.load(wc, derived, alive, status);
        if (episodeFromUrl(wc.getURL()) === N) return await finish(true, 'derived', null);
      }

      // 2. Title page: pinned/learned, or found through the site's search.
      if (titlePage) {
        status('Opening the series…');
        await this.load(wc, titlePage, alive, status);
      } else {
        titlePage = await this.searchTitle(wc, source, recipe, req, alive, status, method);
        if (!alive()) return fail(null);
        if (!titlePage) return fail(`Couldn’t find this title on ${source.name}.`, null, 'not-found');
      }

      await readCards();
      // 3. Title links that already point at an episode (`/watch/<id>/1`): derive N directly.
      const here = wc.getURL();
      const hereEp = episodeFromUrl(here);
      if (hereEp !== null) {
        if (hereEp === N) return await finish(true, 'search', null);
        const direct = deriveEpisodeUrl({ [hereEp]: here }, N);
        if (direct) {
          status(`Loading episode ${N}…`);
          await this.load(wc, direct, alive, status);
          if (episodeFromUrl(wc.getURL()) === N) return await finish(true, 'derived', null);
        }
      }

      // 4. Episode N on the title page (or its watch page).
      const found = await this.openEpisodeOnPage(wc, recipe, N, slugOf(titlePage), alive, status, method);
      if (!alive()) return fail(null);
      if (!found) return fail(`Opened the series on ${source.name}, but couldn’t find episode ${N}.`, 'title', 'not-found');
      return await finish(true, 'search', null);
    } catch (err) {
      if(alive()&&(await this.page<{missing:boolean}>(wc,{op:'availability'}))?.missing)return fail('This source no longer has the requested page.',null,'not-found');
      return fail((err as Error).message);
    } finally {
      if (this.redirects.get(wc) === redirect) this.redirects.delete(wc);
    }
  }


  /** The media and episode this guest was last verified on (used to look the same episode up elsewhere). */
  episodeOf(wc: WebContents): { sourceId: string; mediaId: number; episode: number } | null {
    const context = this.episodeContexts.get(wc.id);
    return context ? { sourceId: context.sourceId, mediaId: context.mediaId, episode: context.episode } : null;
  }

  /** Captures the verified owned episode so a queued Save As cannot follow a source change. */
  currentEpisodeScope(wc: WebContents, sourceId: string): (() => boolean) | null {
    const context = this.episodeContexts.get(wc.id);
    if (!context || context.sourceId !== sourceId) return null;
    const current = () => !wc.isDestroyed() && !wc.isLoadingMainFrame() && !this.store.isPrivate(context.mediaId) &&
      /^https?:\/\//.test(context.url) && wc.getURL() === context.url &&
      this.episodeContexts.get(wc.id) === context && this.jobs.get(wc.id) === context.job &&
      (this.pageGeneration.get(wc.id) ?? 0) === context.generation;
    return current() ? current : null;
  }

  /** A bounded follow-up read for SPA episode lists that hydrate after cached navigation. */
  async episodeCards(wc:WebContents):Promise<SiteEpisodeCard[]> {
    const context=this.episodeContexts.get(wc.id);
    if(!context||wc.isDestroyed()||context.pageKey!==titleKey(wc.getURL()))return [];
    const raw=await this.page<SiteEpisodeCard[]>(wc,{op:'episodeCards',slug:context.slug});
    if(this.episodeContexts.get(wc.id)!==context||wc.isDestroyed())return [];
    const cards=(raw??[]).map(card=>({...card,thumbnail:card.thumbnail?this.artwork?.(wc,card.thumbnail)??null:null}));
    if(!this.store.isPrivate(context.mediaId))this.observeAudio?.(context.sourceId,context.mediaId,cards);
    return cards;
  }

  private async searchTitle(wc: WebContents, source: SourceInfo, recipe: SiteRecipe | null, req: OpenEpisodeRequest, alive: () => boolean, status: (m: string | null) => void, method: NavigationMethod | null): Promise<string | null> {
    const season = req.titles.map(title => seriesMarkers(title).season).find(value => value !== null) ?? 1;
    const titleSelector = recipeSelector(recipe, 'titleLink');
    // Make sure discovery (OpenSearch / GET form / SearchAction) has had a chance first.
    if (!this.registry.get(source.id).searchTemplate && !this.store.isPrivate(req.mediaId)) await this.registry.discover(source.id).catch(() => null);

    for (const query of searchQueries(req.titles)) {
      if (!alive()) return null;
      status('Searching for the series…');
      const template = this.registry.get(source.id).searchTemplate;
      if (template) await this.load(wc, buildSearchUrl(template, query), alive, status);
      else if (!(await this.searchWithSiteBox(wc, source, query, alive, status, method))) continue;

      if (!alive()) return null;
      const findHits = () => this.page<PickResult[]>(wc, { op: 'findTitle', titles: req.titles, season, selector: titleSelector });
      let hits = !titleSelector && method?.titleLink ? await this.poll(() => this.page<PickResult[]>(wc, { op: 'findTitle', titles: req.titles, season, selector: method.titleLink }), alive, 1200) : null;
      if (!hits) {
        if (method) delete method.titleLink;
        hits = await this.poll(findHits, alive, 7000);
      }
      if (alive() && !hits && (await this.page<{ clicked: boolean }>(wc, { op: 'viewAll' }))?.clicked) {
        await this.settle(wc, alive, 1500, status);
        this.learnFromUrl(source, wc.getURL(), query);
        hits = await this.poll(findHits, alive, 6000);
      }
      if (!hits) continue;

      // Try the best candidates; keep the first page whose heading matches the requested title/season.
      const results = wc.getURL();
      for (const hit of hits) {
        if (!alive()) return null;
        status('Opening the series…');
        if (hit.href) await this.load(wc, hit.href, alive, status);
        else {
          await this.page(wc, { op: 'click', pick: hit.pick! });
          await this.settle(wc, alive, 1800, status);
        }
        if (!alive()) return null;
        const check = await this.page<{ score: number; checked: number; conflict?: boolean }>(wc, { op: 'titleCheck', titles: req.titles, season });
        if (!isSourceCatalogueUrl(wc.getURL()) && !check?.conflict && (!check || check.checked === 0 || check.score >= 0.6)) {
          if (method && hit.selector) method.titleLink = hit.selector;
          return wc.getURL();
        }
        if (hit !== hits[hits.length - 1]) await this.load(wc, results, alive, status);
      }
    }
    return null;
  }

  /** Uses the site's own search box (SPA sites without a search URL), learning the URL it produces. */
  private async searchWithSiteBox(wc: WebContents, source: SourceInfo, query: string, alive: () => boolean, status: (m: string | null) => void, method: NavigationMethod | null): Promise<boolean> {
    if (!this.onSite(source, wc.getURL())) await this.load(wc, source.url, alive, status);
    type Opened = { input: boolean; clicked: boolean; more: boolean; selector?: string };
    if (!alive()) return false;
    const hasInput = async () => (await this.page<Opened>(wc, { op: 'openSearch', attempt: -1 }))?.input ?? false;
    // Single-page apps render their header after load: give the search box a moment to appear.
    let ready = await hasInput();
    if (!ready && method?.searchOpener) {
      const opened = await this.page<Opened>(wc, { op: 'openSearch', attempt: 0, selector: method.searchOpener });
      if (opened?.clicked) ready = !!(await this.poll(async () => (await hasInput()) || null, alive, 1200));
      if (!ready) delete method.searchOpener;
    }
    if (!ready) ready = !!(await this.poll(async () => ((await hasInput()) ? true : null), alive, 3500));
    for (let attempt = 0; !ready && attempt < 4 && alive(); attempt++) {
      const r = await this.page<Opened>(wc, { op: 'openSearch', attempt });
      if (!r?.clicked) break;
      if (method && r.selector) method.searchOpener = r.selector;
      await sleep(900);
      ready = await hasInput();
      if (!ready && !r.more) break;
    }
    // Common keyboard shortcuts for search overlays: "/" and Ctrl+K.
    for (const shortcut of [{ keyCode: '/', modifiers: [] }, { keyCode: 'K', modifiers: ['control'] }] as const) {
      if (ready || !alive()) break;
      wc.focus();
      wc.sendInputEvent({ type: 'keyDown', keyCode: shortcut.keyCode, modifiers: [...shortcut.modifiers] });
      if (!shortcut.modifiers.length) wc.sendInputEvent({ type: 'char', keyCode: shortcut.keyCode });
      wc.sendInputEvent({ type: 'keyUp', keyCode: shortcut.keyCode, modifiers: [...shortcut.modifiers] });
      await sleep(900);
      ready = await hasInput();
    }
    if (!ready) return false;
    const filled = await this.page<{ ok: boolean; selector?: string }>(wc, { op: 'fillSearch', query, selector: method?.searchInput });
    if (!filled?.ok) return false;
    if (method && filled.selector) method.searchInput = filled.selector;
    await sleep(700);
    const before = wc.getURL();
    for (const type of ['keyDown', 'char', 'keyUp'] as const) wc.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : 'Enter' });
    await sleep(1200);
    await this.settle(wc, alive, 900, status);
    if (wc.getURL() !== before) this.learnFromUrl(source, wc.getURL(), query);
    return true;
  }

  private learnFromUrl(source: SourceInfo, url: string, query: string) {
    if (!source.partition.startsWith('persist:') || !this.onSite(source, url)) return;
    const variants = [encodeURIComponent(query), encodeURIComponent(query).replace(/%20/g, '+'), query.replace(/ /g, '+'), query];
    for (const v of variants) {
      if (url.includes(v)) {
        this.registry.learnSearch(source.id, url.replace(v, '{query}'));
        return;
      }
    }
  }

  private async openEpisodeOnPage(wc: WebContents, recipe: SiteRecipe | null, n: number, slug: string | null, alive: () => boolean, status: (m: string | null) => void, method: NavigationMethod | null): Promise<boolean> {
    const selector = () => recipeSelector(recipe, 'episodeLink', n) ?? method?.episodeLink?.replace(/\{n\}/g, String(n));
    const find = () => this.page<PickResult>(wc, { op: 'findEpisode', episode: n, slug, selector: selector() });
    status(`Finding episode ${n}…`);
    let ep: PickResult | null = null;
    if (method?.episodeStage === 'episodesTab') {
      const opened = await this.page<{ clicked: boolean }>(wc, { op: 'episodesTab' });
      if (opened?.clicked) ep = await this.poll(find, alive, 5000);
      if (!ep) { delete method.episodeStage; delete method.episodeLink; }
    } else if (method?.episodeStage === 'watchLink') {
      const watch = await this.page<PickResult>(wc, { op: 'watchLink', slug, selector: recipeSelector(recipe, 'watchLink') ?? method.watchLink });
      if (watch?.href) {
        await this.load(wc, watch.href, alive, status);
        if (episodeFromUrl(wc.getURL()) === n) return true;
        ep = await this.poll(find, alive, 5000);
      }
      if (!ep) { delete method.episodeStage; delete method.episodeLink; delete method.watchLink; }
    }
    if (!ep && method?.episodeLink && !recipe?.episodeLink) {
      ep = await this.poll(find, alive, 1200);
      if (!ep) delete method.episodeLink;
    }
    if (!ep) ep = await this.poll(find, alive, 6000);
    if (!ep && (await this.page<{ clicked: boolean }>(wc, { op: 'episodesTab' }))?.clicked) {
      await this.settle(wc, alive, 0, status);
      ep = await this.poll(find, alive, 5000);
      if (ep && method) method.episodeStage = 'episodesTab';
    }
    if (!ep) {
      // Info pages often link to a separate watch page that lists the episodes.
      const watch = await this.page<PickResult>(wc, { op: 'watchLink', slug, selector: recipeSelector(recipe, 'watchLink') });
      if (watch?.href) {
        await this.load(wc, watch.href, alive, status);
        if (method) { method.episodeStage = 'watchLink'; if (watch.selector) method.watchLink = watch.selector; }
        if (episodeFromUrl(wc.getURL()) === n) return true;
        ep = await this.poll(find, alive, 8000);
      }
    }
    if (!ep) return false;
    if (method) { method.episodeStage ??= 'direct'; if (ep.selector) method.episodeLink = ep.selector; }
    status(`Loading episode ${n}…`);
    if (ep.href) {
      if (ep.href !== wc.getURL()) await this.load(wc, ep.href, alive, status);
    } else {
      await this.page(wc, { op: 'click', pick: ep.pick! });
      await this.settle(wc, alive, 1500, status);
    }
    return true;
  }

  // ---------------------------------------------------------------- SUB/DUB & servers

  private async readOptions(wc: WebContents, selection?: {kind: 'type' | 'server'; value: string}) {
    const code = `(() => {
      const root = document.documentElement, attr = ${JSON.stringify(INSPECT_AUDIO)};
      const had = root.hasAttribute(attr);
      root.setAttribute(attr, '');
      try {
        const raw = (${desktopAudioOptions.toString()})(${SCAN_AUDIO});
        const choice = ${JSON.stringify(selection ?? null)};
        const group = raw.find(o => o.kind === 'type' && o.active)?.value;
        const target = choice && raw.find(o => o.kind === choice.kind && o.value === choice.value &&
          (o.kind === 'type' || !o.group || !group || o.group === group));
        const el = target && !target.active && document.querySelector('[data-aniverse-pick="' + target.pick + '"]');
        if (el) { el.scrollIntoView({ block: 'center' }); el.click(); }
        return { raw, clicked: !!el };
      } finally { root.toggleAttribute(attr, had); }
    })()`;
    return await this.runPage<{raw: RawSiteOption[]; clicked: boolean}>(wc, 'siteOptions', code)
      ?? { raw: [], clicked: false };
  }

  async options(wc: WebContents): Promise<SiteOptions> {
    return toSiteOptions((await this.readOptions(wc)).raw);
  }

  /** Clicks a SUB/DUB toggle or server on the site, remembers it for this site, and re-isolates the player. */
  async choose(wc: WebContents, source: SourceInfo, kind: 'type' | 'server', value: string): Promise<{ options: SiteOptions; focused: boolean }> {
    const job = (this.jobs.get(wc.id) ?? 0) + 1;
    this.jobs.set(wc.id, job);
    const alive = () => !wc.isDestroyed() && this.jobs.get(wc.id) === job;
    const wasFocused = this.focusWanted.get(wc.id) ?? false;
    const previousEpisode = this.episodeContexts.get(wc.id);
    const restoreScope = async () => {
      if (!previousEpisode || previousEpisode.sourceId !== source.id || !alive()) return;
      const url = wc.getURL(), generation = this.pageGeneration.get(wc.id) ?? 0;
      if ((url === previousEpisode.url && generation === previousEpisode.generation) ||
          (titleKey(url) === previousEpisode.pageKey && (await this.page<{matches: boolean}>(wc, {op:'episodeCheck',episode:previousEpisode.episode}))?.matches)) {
        if (alive() && wc.getURL() === url && (this.pageGeneration.get(wc.id) ?? 0) === generation) this.episodeContexts.set(wc.id, {...previousEpisode,url,generation,job});
      }
    };
    const playback = await this.probe(wc).catch(() => null);
    if (!alive()) return { options: EMPTY_OPTIONS, focused: false };
    const { raw, clicked } = await this.readOptions(wc, { kind, value });
    if (!clicked) {
      await restoreScope();
      return { options: toSiteOptions(raw), focused: wasFocused && alive() };
    }
    await this.settle(wc, alive, 0);
    // Wait for the site's selection marker, including controls that hydrate after a switch.
    const options = await this.poll(async () => {
      const next = await this.options(wc);
      return next[kind === 'type' ? 'types' : 'servers'].some(o => o.value === value && o.active) ? next : null;
    }, alive, 4500);
    if (!alive()) return { options: EMPTY_OPTIONS, focused: false };
    if (options && source.partition.startsWith('persist:')) {
      const pref = this.store.getKv<SitePreference>(`site-pref:${source.id}`, {});
      this.store.setKv(`site-pref:${source.id}`, { ...pref, [kind]: value });
    }
    const focused = wasFocused && alive() ? await this.focus(wc, true, null) : false;
    if (options && playback && !playback.ended && playback.currentTime > 1 && this.control) {
      for (const end = Date.now() + 10000; alive() && Date.now() < end; await sleep(400)) {
        const next = await this.probe(wc).catch(() => null);
        if (!next || (next.video?.readyState ?? 0) < 2) continue;
        if (Math.abs(next.duration - playback.duration) <= Math.max(60, playback.duration * 0.1)) {
          await this.control(wc, 'seek', playback.currentTime);
          await this.control(wc, playback.paused ? 'pause' : 'play');
        }
        break;
      }
    }
    if (options) await restoreScope();
    return { options: alive() ? await this.options(wc) : EMPTY_OPTIONS, focused: alive() && focused };
  }


  /** Re-applies the user's preferred audio type and server for this site. */
  private async applyPreferences(wc: WebContents, source: SourceInfo, alive: () => boolean): Promise<SiteOptions> {
    const pref = this.store.getKv<SitePreference>(`site-pref:${source.id}`, {});
    // Watch already retries late control reads. Wait here only to apply an actual preference.
    if (!pref.type && !pref.server) return this.options(wc);
    let raw: RawSiteOption[] = [];
    for (const end = Date.now() + 5000; alive() && Date.now() < end; await sleep(400)) {
      raw = (await this.readOptions(wc)).raw;
      if (raw.length) break;
    }
    for (const kind of ['type', 'server'] as const) {
      const wanted = kind === 'type' ? pref.type : pref.server;
      if (!wanted || !alive()) continue;
      const option = toSiteOptions(raw)[kind === 'type' ? 'types' : 'servers'].find((o) => o.value === wanted);
      if (option && !option.active && (await this.readOptions(wc, { kind, value: wanted })).clicked) {
        await this.settle(wc, alive, 1400);
        raw = (await this.readOptions(wc)).raw;
      }
    }
    return toSiteOptions(raw);
  }

  /** Some site players wait for a click ("tap to load server"); give one if nothing is playing. */
  private async kickPlayback(wc: WebContents, alive: () => boolean) {
    if (!this.autoplay()) return;
    const playing = await this.probe(wc).catch(() => null);
    if (playing && !playing.paused) return;
    await sleep(2500);
    if (!alive()) return;
    const p = await this.probe(wc).catch(() => null);
    if (p && !p.paused) return;
    const info = await this.page<{ width: number; height: number }>(wc, { op: 'pageInfo' });
    if (!info || !alive()) return;
    const x = Math.round(info.width / 2);
    const y = Math.round(info.height / 2);
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  }

  /** Shows only the site's player (or restores the full page). Returns whether a player was found. */
  async focus(wc: WebContents, on: boolean, recipe: SiteRecipe | null, waitMs = 9000): Promise<boolean> {
    if (wc.isDestroyed()) return false;
    // Only the latest request may insert CSS, so toggling off always wins over a pending retry.
    const gen = (this.focusGen.get(wc.id) ?? 0) + 1;
    this.focusGen.set(wc.id, gen);
    const current = () => this.focusGen.get(wc.id) === gen && !wc.isDestroyed();
    this.focusWanted.set(wc.id, on);
    const previous = this.focusCss.get(wc.id);
    if (!on && previous) {
      await wc.removeInsertedCSS(previous).catch(() => undefined);
      this.focusCss.delete(wc.id);
    }
    if (!on) {
      await this.page(wc, { op: 'releasePlayer' });
      await this.focusChildren(wc,false);
      return false;
    }
    let resolved = recipe;
    try {
      resolved ??= recipeFor(this.book(), new URL(wc.getURL()).hostname);
    } catch {
      // about:blank etc.
    }
    if (!previous) {
      const key = await wc.insertCSS(DESKTOP_FOCUS_CSS + PENDING_FOCUS_CSS).catch(() => null);
      if (!key || !current()) {
        if (key) await wc.removeInsertedCSS(key).catch(() => undefined);
        return false;
      }
      this.focusCss.set(wc.id, key);
    }
    const deadline = Date.now() + waitMs;
    while (current() && Date.now() < deadline) {
      const r = await this.page<{ found: boolean }>(wc, { op: 'markPlayer', selector: recipeSelector(resolved, 'player'), keep: true, sticky: true });
      if (!current()) return false;
      if (r?.found) {
        if(current())await this.focusChildren(wc,true);
        return current();
      }
      await sleep(600);
    }
    return false;
  }
}
