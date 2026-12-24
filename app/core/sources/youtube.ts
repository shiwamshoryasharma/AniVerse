import type { CommentItem, MediaRef, SourceEpisode, SourceInfo, SourceMatch, Stream } from '../../shared/types';
import type { SiteEntry } from '../config/sitesConfig';
import type { Store } from '../db/store';
import { type FetchFn, requestJson } from '../net/http';
import { AppError } from '../util';
import type { SiteFetcher, SourceAdapter } from './types';
import type { RustWebParser } from './webParser';

const API = 'https://www.googleapis.com/youtube/v3';
const MATCH_THRESHOLD = 0.6;

interface ChannelInfo {
  channelId: string;
  title: string | null;
}

interface VideoCandidate {
  videoId: string;
  title: string;
  thumbnail: string | null;
  publishedAt: number | null;
}

/**
 * Official anime channels on YouTube (Muse Asia, Ani-One, …). Episodes come from
 * the YouTube Data API when the user supplies a key, otherwise from the
 * channel's public RSS feed (latest uploads only). Playback uses YouTube's
 * official embed player.
 */
export class YouTubeAdapter implements SourceAdapter {
  readonly kind = 'youtube' as const;

  constructor(
    private fetchFn: FetchFn,
    private site: SiteFetcher,
    private store: Store,
    private apiKey: () => string,
    private parser: Pick<RustWebParser, 'youtubeChannel' | 'youtubeFeed' | 'videoMatches' | 'commentMarkdown'>,
  ) {}

  capabilities() {
    return { search: true, episodes: true, streams: true, comments: !!this.apiKey(), login: true };
  }

  async match(source: SourceInfo, entry: SiteEntry, media: MediaRef): Promise<SourceMatch> {
    const cacheContext=this.store.cacheContext();
    const partition = source.partition.startsWith('private-') ? source.partition : undefined;
    const channel = await this.resolveChannel(source.id, entry, partition);
    const cacheKey = `yt:eps:${channel.channelId}:${media.id}:${this.apiKey() ? 'api' : 'rss'}`;
    const cached = partition ? null : this.store.cacheGet<{ episodes: SourceEpisode[]; note: string | null }>(cacheKey);
    const result = cached ?? (this.apiKey() ? await this.episodesViaApi(channel, media) : await this.episodesViaRss(source.id, channel, media, partition));
    if (!cached && !partition) this.store.cacheSet(cacheKey, result, result.episodes.length ? 6 * 3600 : 1800, cacheContext);
    return {
      sourceId: source.id,
      mode: 'episodes',
      pageUrl: `https://www.youtube.com/channel/${channel.channelId}`,
      pinned: false,
      titleUrl: null,
      episodeUrls: {},
      episodes: result.episodes,
      note: result.note,
    };
  }

  async streams(_source: SourceInfo, _entry: SiteEntry, ref: string): Promise<Stream[]> {
    if (!/^[\w-]{11}$/.test(ref)) throw new AppError('invalid-input', 'Invalid YouTube video id.');
    return [{ type: 'youtube', videoId: ref, label: 'YouTube · official embed' }];
  }

  async comments(videoId: string): Promise<CommentItem[]> {
    const key = this.apiKey();
    if (!key) return [];
    const res = await requestJson<{ items: YtCommentThread[] }>(this.fetchFn, {
      url: `${API}/commentThreads?part=snippet&maxResults=40&order=relevance&textFormat=html&videoId=${encodeURIComponent(videoId)}&key=${encodeURIComponent(key)}`,
    });
    return (res.items ?? []).map((t) => {
      const s = t.snippet.topLevelComment.snippet;
      return {
        id: `yt-${t.id}`,
        provider: 'youtube' as const,
        author: { name: s.authorDisplayName, avatar: s.authorProfileImageUrl ?? null, url: s.authorChannelUrl ?? null },
        // textDisplay is HTML (<br>, links, entities) — normalise it like every other comment source
        body: this.parser.commentMarkdown('html', s.textDisplay),
        createdAt: Math.floor(Date.parse(s.publishedAt) / 1000),
        likes: s.likeCount ?? null,
        url: `https://www.youtube.com/watch?v=${videoId}&lc=${t.id}`,
      };
    });
  }

  private async resolveChannel(sourceId: string, entry: SiteEntry, partition?: string): Promise<ChannelInfo> {
    const yt = entry.youtube;
    if (!yt) throw new AppError('config', `${entry.url} is not a YouTube channel URL.`);
    if (yt.channelId) return { channelId: yt.channelId, title: null };
    const kvKey = `yt:channel:${yt.handle!.toLowerCase()}`;
    const known = this.store.getKv<ChannelInfo | null>(kvKey, null);
    if (known) return known;

    let info: ChannelInfo | null = null;
    const key = this.apiKey();
    if (key) {
      const res = await requestJson<{ items?: { id: string; snippet: { title: string } }[] }>(this.fetchFn, {
        url: `${API}/channels?part=id,snippet&forHandle=${encodeURIComponent(yt.handle!)}&key=${encodeURIComponent(key)}`,
      });
      const item = res.items?.[0];
      if (item) info = { channelId: item.id, title: item.snippet.title };
    } else {
      // One-time lookup of the public channel page to read its canonical channel id.
      const page = await this.site.get(sourceId, `https://www.youtube.com/${yt.handle}`, partition ? { partition } : undefined);
      info = this.parser.youtubeChannel(page.text);
    }
    if (!info) throw new AppError('not-found', `Could not resolve YouTube channel ${yt.handle}.`);
    if (!partition) this.store.setKv(kvKey, info);
    return info;
  }

  private async episodesViaApi(channel: ChannelInfo, media: MediaRef): Promise<{ episodes: SourceEpisode[]; note: string | null }> {
    const key = encodeURIComponent(this.apiKey());
    const query = encodeURIComponent(media.titles[0] ?? '');
    const playlists = await requestJson<{ items?: { id: { playlistId: string }; snippet: { title: string } }[] }>(this.fetchFn, {
      url: `${API}/search?part=snippet&type=playlist&maxResults=10&channelId=${channel.channelId}&q=${query}&key=${key}`,
    });
    const lists = playlists.items ?? [];
    const best = this.parser.videoMatches(media.titles, lists.map((p) => p.snippet.title))
      .map(({ score }, i) => ({ id: lists[i].id.playlistId, score }))
      .sort((a, b) => b.score - a.score)[0];

    let videos: VideoCandidate[] = [];
    // Everything in a matching playlist belongs to the title; search results are checked one by one.
    let threshold = 0;
    if (best && best.score >= MATCH_THRESHOLD) {
      let pageToken = '';
      for (let i = 0; i < 6; i++) {
        const page = await requestJson<{ nextPageToken?: string; items?: YtPlaylistItem[] }>(this.fetchFn, {
          url: `${API}/playlistItems?part=snippet&maxResults=50&playlistId=${best.id}&key=${key}${pageToken ? `&pageToken=${pageToken}` : ''}`,
        });
        for (const item of page.items ?? []) {
          const vid = item.snippet.resourceId?.videoId;
          if (!vid || item.snippet.title === 'Private video' || item.snippet.title === 'Deleted video') continue;
          videos.push({
            videoId: vid,
            title: item.snippet.title,
            thumbnail: item.snippet.thumbnails?.medium?.url ?? item.snippet.thumbnails?.default?.url ?? null,
            publishedAt: item.snippet.publishedAt ? Math.floor(Date.parse(item.snippet.publishedAt) / 1000) : null,
          });
        }
        if (!page.nextPageToken) break;
        pageToken = page.nextPageToken;
      }
    } else {
      const search = await requestJson<{ items?: { id: { videoId: string }; snippet: YtSnippet }[] }>(this.fetchFn, {
        url: `${API}/search?part=snippet&type=video&maxResults=50&order=date&channelId=${channel.channelId}&q=${query}&key=${key}`,
      });
      threshold = MATCH_THRESHOLD;
      videos = (search.items ?? []).map((v) => ({
        videoId: v.id.videoId,
        title: v.snippet.title,
        thumbnail: v.snippet.thumbnails?.medium?.url ?? null,
        publishedAt: v.snippet.publishedAt ? Math.floor(Date.parse(v.snippet.publishedAt) / 1000) : null,
      }));
    }
    const episodes = toEpisodes(this.parser, videos, media.titles, threshold);
    return { episodes, note: episodes.length ? null : 'No official uploads matched this title on this channel.' };
  }

  private async episodesViaRss(sourceId: string, channel: ChannelInfo, media: MediaRef, partition?: string): Promise<{ episodes: SourceEpisode[]; note: string | null }> {
    const feed = await this.site.get(sourceId, `https://www.youtube.com/feeds/videos.xml?channel_id=${channel.channelId}`, { accept: 'application/atom+xml', ...(partition ? { partition } : {}) });
    const episodes = toEpisodes(this.parser, parseYouTubeFeed(this.parser, feed.text), media.titles, MATCH_THRESHOLD);
    return {
      episodes,
      note: 'Showing recent uploads only. Add a YouTube Data API key in Settings → Accounts to search the whole channel.',
    };
  }
}

export function parseYouTubeFeed(parser: Pick<RustWebParser, 'youtubeFeed'>, xml: string): VideoCandidate[] {
  return parser.youtubeFeed(xml).map(({ published, ...video }) => ({
    ...video, publishedAt: published ? Math.floor(Date.parse(published) / 1000) : null,
  }));
}

/** One entry per episode number, from the videos that match `titles` well enough. */
export function toEpisodes(parser: Pick<RustWebParser, 'videoMatches'>, videos: VideoCandidate[], titles: string[], threshold: number): SourceEpisode[] {
  const byNumber = new Map<number, SourceEpisode>();
  for (const [i, { title, score, episode }] of parser.videoMatches(titles, videos.map((v) => v.title)).entries()) {
    if (score < threshold || episode === null || byNumber.has(episode)) continue;
    byNumber.set(episode, { number: episode, title, thumbnail: videos[i].thumbnail, ref: videos[i].videoId, publishedAt: videos[i].publishedAt });
  }
  return [...byNumber.values()].sort((a, b) => a.number - b.number);
}

interface YtSnippet {
  title: string;
  publishedAt?: string;
  thumbnails?: Record<string, { url: string } | undefined>;
}

interface YtPlaylistItem {
  snippet: YtSnippet & { resourceId?: { videoId?: string } };
}

interface YtCommentThread {
  id: string;
  snippet: {
    topLevelComment: {
      snippet: {
        authorDisplayName: string;
        authorProfileImageUrl?: string;
        authorChannelUrl?: string;
        textDisplay: string;
        likeCount?: number;
        publishedAt: string;
      };
    };
  };
}
