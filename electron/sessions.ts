import { observeSourceNetwork } from './ownedPlayerFrame';
import type {RustPolicy} from '../app/core/security/rustPolicy';
import {SourceNetworkGuard} from './sourceNetwork';
import { randomUUID } from 'node:crypto';
import { app, Menu, session, shell, webContents, type Session, type WebContents } from 'electron';
import { isChallengeTitle } from '../app/core/net/cloudflare';
import type { SourceRegistry } from '../app/core/sources/registry';
import type { SiteFetcher, SiteFetchOptions, SiteResponse } from '../app/core/sources/types';
import { siteDomain } from '../app/core/sources/web';
import type { RustWebParser } from '../app/core/sources/webParser';
import { AppError } from '../app/core/util';
import type { AppNotice, CloudflareEvent, MediaRef, Settings, SourceInfo } from '../app/shared/types';
import type { Adblocker } from './adblock';
import type { CloudflareSolver } from './cloudflare';
import { SourceMp4Download } from './sourceMp4Download';

/** Identity providers a site may legitimately send the user to for sign-in. */
const SIGN_IN_HOSTS = [
  'accounts.google.com',
  'accounts.youtube.com',
  'consent.youtube.com',
  'consent.google.com',
  'discord.com',
  'github.com',
  'appleid.apple.com',
  'www.facebook.com',
  'x.com',
  'twitter.com',
  'api.twitter.com',
  'challenges.cloudflare.com',
];

const YOUTUBE_DOMAINS = ['youtube.com', 'youtube-nocookie.com', 'youtu.be', 'google.com', 'gstatic.com', 'ytimg.com'];

/** Chromium UA without the Electron/app tokens, so sites see the real engine. */
export function browserUserAgent(): string {
  return app.userAgentFallback.replace(/\s(aniverse|AniVerse|Electron)\/\S+/g, '');
}

interface SourceSession {
  session: Session;
  lifetime: AbortController;
}

export class SessionManager implements SiteFetcher {
  private configured = new Map<string, SourceSession>();
  private networkGuards=new Map<string,SourceNetworkGuard>();
  private guests = new Map<number, string>();
  private challengeTimers = new Map<number, NodeJS.Timeout>();
  private privateLeases=new Map<string,SourceInfo[]>();
  private incognitoLease:string|null=null;
  private issuedSources(){return [...this.privateLeases.values()].flat();}
  private currentIssued(source:SourceInfo):SourceInfo|null {
    try{return {...this.registry.get(source.id),partition:source.partition};}catch{return null;}
  }
  privateLease(entries = this.registry.list()) {
    const leaseId = randomUUID();
    const sources = entries.map(source => {
      const partition = this.webParser.sourcePartition({ operation: 'issue', lease: leaseId, sourceId: source.id });
      if (!partition) throw new AppError('internal', 'Could not create a private source partition.');
      return { ...source, partition };
    });
    this.privateLeases.set(leaseId,sources);return {leaseId,sources};
  }
  sourceList():SourceInfo[]{
    if(!this.privateSessionActive())return this.registry.list();
    if(!this.incognitoLease||!this.privateLeases.has(this.incognitoLease))this.incognitoLease=this.privateLease().leaseId;
    return this.privateLeases.get(this.incognitoLease)!.map(source=>this.currentIssued(source)).filter((source):source is SourceInfo=>!!source);
  }
  closeGuests(){for(const id of this.guests.keys()){const guest=webContents.fromId(id);if(guest&&!guest.isDestroyed())guest.close({waitForBeforeUnload:false});}}
  async releasePrivate(leaseId: string) {
    const sources = this.privateLeases.get(leaseId);
    if (!sources) return;
    this.privateLeases.delete(leaseId);
    if (this.incognitoLease === leaseId) this.incognitoLease = null;

    const released = new Set<Session>();
    for (const { partition } of sources) {
      const scope = this.configured.get(partition);
      if (!scope) continue;
      this.configured.delete(partition);
      this.networkGuards.delete(partition);
      scope.lifetime.abort(new Error('Private source session ended.'));
      released.add(scope.session);
    }
    for (const id of this.guests.keys()) {
      const guest = webContents.fromId(id);
      if (guest && !guest.isDestroyed() && released.has(guest.session)) {
        this.guests.delete(id);
        guest.close({ waitForBeforeUnload: false });
      }
    }
    await Promise.all([...released].map(async ses => {
      try {
        await ses.closeAllConnections().catch(() => undefined);
        await Promise.all([ses.clearStorageData(), ses.clearCache()]);
      } finally {
        this.adblock.detach(ses);
      }
    }));
  }
  async clearPrivate(){await Promise.all([...this.privateLeases.keys()].map(id=>this.releasePrivate(id)));}

  constructor(
    private registry: SourceRegistry,
    private adblock: Adblocker,
    private cloudflare: CloudflareSolver,
    private settings: () => Settings,
    private notify: (n: AppNotice) => void,
    private emitCloudflare: (e: CloudflareEvent) => void,
    private security:RustPolicy,
    private webParser: Pick<RustWebParser, 'sourceBodyLimit' | 'sourceResponse' | 'sourcePartition' | 'sourceSignedIn'>,
    private privateSessionActive:()=>boolean=()=>false,
    private navigationBlocked?: (guest: WebContents, destination?: string) => boolean,
    private downloadFolder: () => string | null = () => null,
    private mp4?: SourceMp4Download,
  ) {}

  /** Creates/configures the isolated session for a source (idempotent). */
  ensure(source: SourceInfo): Session {
    return this.ensureScope(source).session;
  }

  private ensureScope(source: SourceInfo): SourceSession {
    const incognito = this.privateSessionActive();
    const replacement = incognito && source.partition.startsWith('persist:')
      ? this.sourceList().find(candidate => candidate.id === source.id) : undefined;
    const issued = source.partition.startsWith('private-') && this.sourceForPartition(source.partition)?.id === source.id;
    const partition = this.webParser.sourcePartition({
      operation: 'resolve', requested: source.partition, issued, incognito, incognitoPartition: replacement?.partition ?? null,
    });
    if (partition === null) throw new AppError('unauthorised', 'This source session is unavailable.');
    source = replacement ?? source;
    let scope = this.configured.get(partition);
    const ses = scope?.session ?? session.fromPartition(partition, { cache: partition.startsWith('persist:') });
    if (!scope) {
      scope = { session: ses, lifetime: new AbortController() };
      this.configured.set(partition, scope);
      ses.setUserAgent(browserUserAgent());
      ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'fullscreen' || permission === 'clipboard-sanitized-write'));
      ses.setPermissionCheckHandler((_wc, permission) => permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
      ses.setDevicePermissionHandler(() => false);
      ses.on('will-download', (event, item) => {
        // Source pages cannot start downloads. The app offers an explicit native MP4 action.
        event.preventDefault();
        this.notify({ level: 'warn', message: `Blocked a download from ${source.name}: ${item.getFilename()}`, sourceId: source.id });
      });
      if (this.mp4 && source.kind === 'web' && source.partition.startsWith('persist:')) {
        const managedGuest = (details: { webContents?: WebContents; webContentsId?: number }) => {
          const guest = details.webContents ??
            (details.webContentsId === undefined ? undefined : webContents.fromId(details.webContentsId));
          return guest && !guest.isDestroyed() && guest.session === ses && this.guests.get(guest.id) === source.id
            ? guest : undefined;
        };
        ses.webRequest.onSendHeaders({ urls: ['<all_urls>'] }, details => {
          const guest = managedGuest(details);
          if (guest) this.mp4?.capture.request(guest, details);
        });
        ses.webRequest.onResponseStarted({ urls: ['<all_urls>'] }, details => {
          const guest = managedGuest(details);
          if (guest) this.mp4?.capture.response(guest, details);
        });
      }
    }
    this.applyAdblock(source, ses);
    return scope;
  }

  private applyAdblock(source: SourceInfo, ses: Session) {
    const enabled = this.settings().privacy.adblock && source.adblock;
    let guard=this.networkGuards.get(source.partition);
    if(!guard){guard=new SourceNetworkGuard(this.security,ses,()=>this.registry.get(source.id).url);this.networkGuards.set(source.partition,guard);}
    this.adblock.attach(ses,source.id,enabled,details=>guard.check(details));
  }

  /** Re-applies per-source settings after config or settings changes. */
  refresh() {
    for (const source of [...this.registry.list(),...this.issuedSources()]) {
      const scope = this.configured.get(source.partition);
      if (scope) this.applyAdblock(source, scope.session);
    }
    this.adblock.setEnabled(this.settings().privacy.adblock);
  }

  sourceForPartition(partition: string): SourceInfo | null {
    const issued=this.issuedSources().find(s=>s.partition===partition);
    return issued?this.currentIssued(issued):this.registry.byPartition(partition);
  }

  sourceForSession(ses: Session): SourceInfo | null {
    for (const [partition, scope] of this.configured) {
      if (scope.session === ses) return this.sourceForPartition(partition);
    }
    return null;
  }

  // ---------------------------------------------------------------- webviews

  /** Validates a webview before it attaches (called from will-attach-webview). */
  allowAttach(partition: string, src: string): SourceInfo | null {
    if(this.privateSessionActive()&&partition.startsWith('persist:'))return null;
    const source = this.sourceForPartition(partition);
    if (!source || !source.enabled) return null;
    if (!this.isAllowedUrl(source, src)|| (src!=='about:blank'&&!this.security.decide({context:'navigate',url:src,source:source.url}).allowed)) return null;
    this.ensure(source);
    return source;
  }

  /** Applies navigation, popup and Cloudflare policies to a source webview. */
  manageGuest(guest: WebContents, source: SourceInfo) {
    this.guests.set(guest.id, source.id);
    if (this.mp4 && source.kind === 'web' && source.partition.startsWith('persist:')) {
      this.mp4.capture.manage(guest);
      observeSourceNetwork(guest);
    }
    guest.once('destroyed', () => {
      this.guests.delete(guest.id);
      clearTimeout(this.challengeTimers.get(guest.id));
      this.challengeTimers.delete(guest.id);
    });

    guest.setWindowOpenHandler(({ url, disposition }) => {
      const current = this.registry.list().find((s) => s.id === source.id) ?? source;
      if (this.settings().privacy.blockPopups) {
        this.adblock.countPopup(source.id);
        return { action: 'deny' };
      }
      if(!this.security.decide({context:'external',url,source:current.url}).allowed){this.adblock.countPopup(source.id);return {action:'deny'};}
      if (this.isAllowedUrl(current, url) && disposition !== 'background-tab' && !this.isSignInUrl(url)) {
        // Same-site "open in new tab" links stay inside the source session.
        setImmediate(() => !guest.isDestroyed() && guest.loadURL(url));
      } else if (this.settings().privacy.blockPopups || !/^https?:/i.test(url)) {
        this.adblock.countPopup(source.id);
      } else {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    if (process.platform === 'win32' && source.kind === 'web') guest.on('context-menu', (_event, params) => {
      if (guest.isDestroyed() || this.isGuestOf(guest) !== source.id) return;
      const current = this.sourceForSession(guest.session);
      if (!current?.enabled) return;
      const url = [params.linkURL, params.mediaType === 'video' ? params.srcURL : '']
        .find(url => url && this.security.decide({ context: 'mp4', url, source: current.url }).allowed);
      if (!url) return;
      Menu.buildFromTemplate([{
        label: 'Save MP4 as…',
        click: () => {
          if (guest.isDestroyed() || this.sourceForSession(guest.session)?.url !== current.url) return;
          this.mp4 ??= new SourceMp4Download(this.security, this.downloadFolder);
          void this.mp4.save(guest, url).then(saved => {
            if (saved) this.notify({ level: 'info', message: 'MP4 saved.' });
          }).catch(error => this.notify({ level: 'error', message: error instanceof Error ? error.message : 'MP4 download failed.' }));
        },
      }]).popup({ frame: params.frame ?? undefined });
    });

    const guardNavigation = (event: Electron.Event, url: string, redirect = false) => {
      if (!this.allowGuestNavigation(guest, source, url, redirect)) event.preventDefault();
    };
    guest.on('will-navigate', (event, url) => guardNavigation(event, event.url ?? url));
    guest.on('will-redirect', (event, url, _inPlace, isMainFrame) => {
      if (event.isMainFrame ?? isMainFrame) guardNavigation(event, event.url ?? url, true);
    });

    guest.on('page-title-updated', (_e, title) => this.onTitle(guest, source, title));
  }

  allowGuestNavigation(guest: WebContents, source: SourceInfo, url: string, notifyNavigator = true) {
    const sources = this.registry.list();
    const current = sources.find(s => s.id === source.id);
    if (!current || current.enabled === false) return false;
    if (url === 'about:blank' || this.security.decide({
      context: 'navigate', url, source: current.url,
      allowed_origins: SIGN_IN_HOSTS.map(host => 'https://' + host),
    }).allowed) return true;

    const destination = current.kind === 'web' ? sources.find(candidate =>
      candidate.id !== source.id && candidate.enabled && candidate.kind === 'web' &&
      this.security.decide({ context: 'handoff', url, source: candidate.url }).allowed,
    ) : undefined;
    const handled = (notifyNavigator || destination) && this.navigationBlocked?.(guest, destination?.id);
    if (destination && handled) return false;
    if (destination && notifyNavigator) {
      this.notify({ level: 'info', message: 'This source redirected to ' + destination.name + '. Opening its session.',
        sourceId: source.id, destinationSourceId: destination.id });
      return false;
    }
    if (this.settings().privacy.blockPopups) {
      this.adblock.countPopup(source.id);
      const external = this.security.decide({ context: 'external', url }).allowed ? url : undefined;
      this.notify({ level: 'info', message: `Blocked a redirect from ${source.name} to ${safeHost(url)}.`, sourceId: source.id, url: external });
    }
    return false;
  }

  private onTitle(guest: WebContents, source: SourceInfo, title: string) {
    const existing = this.challengeTimers.get(guest.id);
    if (isChallengeTitle(title)) {
      if (existing) return;
      this.emitCloudflare({ sourceId: source.id, state: 'checking', message: `Cloudflare is checking ${source.name}…` });
      this.challengeTimers.set(
        guest.id,
        setTimeout(() => {
          if (!guest.isDestroyed() && isChallengeTitle(guest.getTitle())) {
            this.emitCloudflare({ sourceId: source.id, state: 'needs-user', message: `Complete the Cloudflare check shown in the ${source.name} page.` });
          }
        }, 7000),
      );
    } else if (existing) {
      clearTimeout(existing);
      this.challengeTimers.delete(guest.id);
      this.emitCloudflare({ sourceId: source.id, state: 'cleared', message: `${source.name} verified.` });
    }
  }

  isGuestOf(guest: WebContents): string | null {
    return this.guests.get(guest.id) ?? null;
  }

  private isAllowedUrl(source: SourceInfo, url: string): boolean {
    let host: string;
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return u.protocol === 'about:';
      host = u.hostname.toLowerCase();
    } catch {
      return false;
    }
    const domain = siteDomain(host);
    if (source.kind === 'youtube') return YOUTUBE_DOMAINS.includes(domain);
    return domain === siteDomain(source.host);
  }

  private isSignInUrl(url: string): boolean {
    try {
      return SIGN_IN_HOSTS.includes(new URL(url).hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------- SiteFetcher

  async match(sourceId: string, media: MediaRef, privateTitle: boolean) {
    const source = this.registry.get(sourceId);
    if (!privateTitle || source.kind !== 'youtube') return this.registry.match(sourceId, media);
    if (this.privateSessionActive()) {
      const scoped = this.sourceList().find(source => source.id === sourceId);
      if (!scoped) throw new AppError('unauthorised', 'This source session is unavailable.');
      return this.registry.match(sourceId, media, scoped.partition);
    }
    const { leaseId, sources: [scoped] } = this.privateLease([source]);
    try {
      return await this.registry.match(sourceId, media, scoped.partition);
    } finally {
      await this.releasePrivate(leaseId);
    }
  }

  async get(sourceId: string, url: string, opts: SiteFetchOptions = {}): Promise<SiteResponse> {
    const source = opts.partition ? this.sourceForPartition(opts.partition) : this.registry.get(sourceId);
    if (source?.id !== sourceId) throw new AppError('unauthorised', 'This source session is unavailable.');
    const { session: ses, lifetime } = this.ensureScope(source);
    let res = await this.fetchOnce(ses, url, opts, lifetime.signal);
    let result = this.webParser.sourceResponse(res.status, res.headers, res.text);
    if (result === 'challenge') {
      if (!this.settings().privacy.autoCloudflare || !source.autoCloudflare) {
        throw new AppError('cloudflare', `${source.name} is behind a Cloudflare check. Open it from Sources to verify, or enable automatic verification.`);
      }
      await this.cloudflare.solve(source.id, source.name, ses, url, lifetime.signal);
      res = await this.fetchOnce(ses, url, opts, lifetime.signal);
      result = this.webParser.sourceResponse(res.status, res.headers, res.text);
      if (result === 'challenge') {
        throw new AppError('cloudflare', `${source.name} still shows a Cloudflare check after verification.`);
      }
    }
    if (result !== 'ok') throw new AppError(result, `${source.name} responded ${res.status}.`);
    return res;
  }

  /** Only text metadata uses this path; player/media responses stay in Chromium. */
  private async responseText(response: Response): Promise<string> {
    const limit = this.webParser.sourceBodyLimit();
    if (Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Source response exceeds the allowed size.');
    }
    const reader = response.body?.getReader();
    if (!reader) return '';
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > limit) throw new Error('Source response exceeds the allowed size.');
        chunks.push(value);
      }
      return Buffer.concat(chunks, bytes).toString('utf8');
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  private async fetchOnce(ses: Session, url: string, opts: SiteFetchOptions, lifetime: AbortSignal): Promise<SiteResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20000);
    const signal = AbortSignal.any([controller.signal, lifetime]);
    try {
      signal.throwIfAborted();
      const res = await ses.fetch(url, {
        headers: { Accept: opts.accept ?? 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', 'User-Agent': browserUserAgent() },
        signal,
        redirect: 'follow',
      });
      const headers: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        headers[key] = value;
      });
      const text = await this.responseText(res);
      signal.throwIfAborted();
      return { status: res.status, url: res.url || url, text, headers };
    } catch (err) {
      throw new AppError('network', `Could not reach ${safeHost(url)}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async sessionInfo(sourceId: string): Promise<{ cookies: number; signedIn: boolean }> {
    const ses = this.ensure(this.registry.get(sourceId));
    const cookies = await ses.cookies.get({});
    return { cookies: cookies.length, signedIn: this.webParser.sourceSignedIn(cookies) };
  }

  async clear(sourceId: string) {
    const ses = this.ensure(this.registry.get(sourceId));
    await ses.clearStorageData();
    await ses.clearCache();
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'another site';
  }
}
