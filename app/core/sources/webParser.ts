import type { AiringSlot, ForecastSlot, MediaCard, MediaDetails } from '../../shared/types';
import type { PlannerCandidate, WatchPlan } from '../../shared/workspace';
import type { ReconcileInput, ReconcileResult } from '../sync/reconcile';
import { AppError } from '../util';
import { normalizeTitle, seriesMarkers } from './text';
import type { SearchDiscovery } from './web';

const MAX_DOCUMENT = 8 * 1024 * 1024;
const MAX_BASE = 4096;
const MAX_MEMORY = 64 * 1024 * 1024;
const MAX_RESULT = 1024 * 1024;

interface Exports {
  abi_version(): number;
  source_body_limit(): number;
  prepare_input(length: number): number;
  parse_document(operation: number, baseLength: number): number;
  output_ptr(): number;
  memory: WebAssembly.Memory;
}

interface Discovery {
  openSearch: string | null;
  template: string | null;
  via: 'form' | 'jsonld' | null;
}

interface Channel {
  channelId: string;
  title: string | null;
}

interface FeedVideo {
  videoId: string;
  title: string;
  thumbnail: string | null;
  published: string | null;
}

export interface VideoMatch {
  /** The title with its entities decoded. */
  title: string;
  score: number;
  episode: number | null;
}

type ResponseDisposition = 'ok' | 'challenge' | 'not-found' | 'network';

type SessionRequest =
  | { operation: 'issue'; lease: string; sourceId: string }
  | { operation: 'resolve'; requested: string; issued: boolean; incognito: boolean; incognitoPartition: string | null };

interface SourceRoute {
  key: string;
  episode: number | null;
  slug: string | null;
  catalogue: boolean;
}

interface NavigationPlan {
  current: boolean;
  cached: string | null;
  derived: string | null;
}

/** Main-process transport for the sandboxed Rust parser. It does no fetching or DOM execution. */
export class RustWebParser {
  private module?: WebAssembly.Module;
  private instance?: Exports;

  constructor(private load: () => Uint8Array) {}

  discover(html: string, base: string): { openSearch: string | null; fallback: SearchDiscovery | null } {
    const result = this.parse<Discovery>(0, html, base);
    return {
      openSearch: result?.openSearch ?? null,
      fallback: result?.template && result.via ? { template: result.template, via: result.via } : null,
    };
  }

  openSearch(xml: string): string | null {
    return this.parse<string>(1, xml);
  }

  youtubeChannel(html: string): Channel | null {
    return this.parse<Channel>(2, html);
  }

  youtubeFeed(xml: string): FeedVideo[] {
    return this.parse<FeedVideo[]>(3, xml) ?? [];
  }

  sourceRoute(url: string): SourceRoute {
    return this.parse<SourceRoute>(4, url) ?? { key: url, episode: null, slug: null, catalogue: false };
  }

  navigationPlan(current: string, links: Record<number, string>, episode: number): NavigationPlan {
    return this.parse<NavigationPlan>(5, JSON.stringify({ current, links, episode })) ??
      { current: Boolean(links[episode] && links[episode] === current), cached: links[episode] || null, derived: null };
  }

  searchQueries(titles: string[]): string[] {
    const lead = seriesMarkers(titles[0] ?? '');
    const seasonless = lead.season === null ? null : lead.title;
    return this.parse<string[]>(6, JSON.stringify({ titles, seasonless })) ?? [];
  }

  sourceBodyLimit(): number {
    return this.getInstance().source_body_limit();
  }

  sourceResponse(status: number, headers: Record<string, string>, text: string): ResponseDisposition {
    let mitigated: string | undefined, server: string | undefined, hasRay = false;
    for (const [key, value] of Object.entries(headers)) {
      switch (key.toLowerCase()) {
        case 'cf-mitigated': mitigated = value; break;
        case 'server': server = value; break;
        case 'cf-ray': hasRay = true; break;
      }
    }
    return this.parse<ResponseDisposition>(7, JSON.stringify({
      status, mitigated, server, hasRay, prefix: text.slice(0, 20000),
    })) ?? 'network';
  }

  sourcePartition(request: SessionRequest): string | null {
    return this.parse<string>(8, JSON.stringify(request));
  }

  sourceSignedIn(cookies: readonly { name: string; httpOnly?: boolean; expirationDate?: number }[]): boolean {
    // Cookie values and other credentials never enter the Rust module.
    return this.parse<boolean>(9, JSON.stringify({ cookies: cookies.map(({ name, httpOnly, expirationDate }) => ({ name, httpOnly: Boolean(httpOnly), expirationDate })), nowMs: Date.now() })) ?? false;
  }

  metadataCards(raw: readonly unknown[]): MediaCard[] {
    return this.metadata<MediaCard[]>(10, raw);
  }

  metadataDetails(raw: unknown): MediaDetails {
    if (!raw) throw new AppError('not-found', 'AniList: not found.');
    return this.metadata<MediaDetails>(11, raw);
  }

  metadataSearch(query: string, candidates: readonly (readonly (string | null | undefined)[])[] = []): { broader: string | null; scores: number[]; order: number[] } {
    return this.metadata(12, { query: normalizeTitle(query), candidates: candidates.map(aliases => aliases.map(alias => normalizeTitle(alias ?? ''))) });
  }

  metadataForecast(next: AiringSlot, total: number | null, recent: readonly AiringSlot[], upcoming: readonly AiringSlot[]): ForecastSlot[] {
    return this.metadata(13, { next, total, recent, upcoming });
  }

  videoMatches(titles: string[], videos: string[]): VideoMatch[] {
    return videos.length ? this.required(14, { titles, videos }) : [];
  }

  /** Any comment source as the Markdown dialect frontend/src/lib/richText.ts renders. */
  commentMarkdown(kind: 'html' | 'bbcode' | 'anilist', text: string): string {
    return this.required(15, { kind, text });
  }

  /** Index of the discussion thread for one episode; `titles` also requires a matching series name. */
  episodeThread(threads: string[], episode: number, titles?: string[]): number | null {
    return this.parse(16, JSON.stringify({ threads, episode, titles }));
  }

  localFilename(name: string): { query: string; episode: number | null } {
    return this.parse(17, name) ?? { query: name, episode: null };
  }

  reconcile(input: ReconcileInput): ReconcileResult {
    return this.required(18, input);
  }

  watchPlan(candidates: PlannerCandidate[], budget: number, startDate: string): WatchPlan {
    const plan = this.required<WatchPlan | { error: string }>(19, { candidates, budget, startDate });
    if ('error' in plan) throw new AppError('invalid-input', plan.error);
    return plan;
  }

  private metadata<T>(operation: number, input: unknown): T {
    return this.required(operation, input, 'Could not process the metadata response.');
  }

  private required<T>(operation: number, input: unknown, message = 'Could not process this content.'): T {
    const result = this.parse<T>(operation, JSON.stringify(input));
    if (result === null) throw new AppError('network', message);
    return result;
  }

  private getInstance() {
    if (this.instance) return this.instance;
    if (!this.module) {
      const module = new WebAssembly.Module(this.load() as BufferSource);
      if (WebAssembly.Module.imports(module).length) throw new Error('The web parser must have no host imports.');
      this.module = module;
    }
    const instance = new WebAssembly.Instance(this.module).exports as unknown as Exports;
    if (instance.abi_version() !== 5 || !(instance.memory instanceof WebAssembly.Memory) ||
      instance.memory.buffer.byteLength > MAX_MEMORY) throw new Error('Unsupported native web parser.');
    return this.instance = instance;
  }

  private parse<T>(operation: number, document: string, base = ''): T | null {
    const baseLength = Buffer.byteLength(base), documentLength = Buffer.byteLength(document);
    if (baseLength > MAX_BASE || documentLength > MAX_DOCUMENT) return null;
    const engine = this.getInstance();
    try {
      const length = baseLength + documentLength;
      const pointer = engine.prepare_input(length);
      if (!pointer) return null;
      const input = Buffer.from(engine.memory.buffer, pointer, length);
      input.write(base, 0, baseLength, 'utf8');
      input.write(document, baseLength, documentLength, 'utf8');
      const size = engine.parse_document(operation, baseLength);
      if (size <= 0 || size > MAX_RESULT) return null;
      return JSON.parse(Buffer.from(engine.memory.buffer, engine.output_ptr(), size).toString('utf8')) as T;
    } catch (error) {
      this.instance = undefined;
      if (error instanceof WebAssembly.RuntimeError) return null;
      throw error;
    } finally {
      // WASM memory can only grow. Release exceptional high-water allocations after a large page.
      if (engine.memory.buffer.byteLength > 16 * 1024 * 1024) this.instance = undefined;
    }
  }
}
