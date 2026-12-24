import type { MediaSnapshot } from './types';

export interface SceneBookmark {
  id: number;
  media: MediaSnapshot;
  episode: number;
  position: number;
  duration: number;
  sourceId: string | null;
  note: string;
  tags: string[];
  createdAt: number;
}
export type BookmarkInput = Omit<SceneBookmark, 'id' | 'createdAt'> & { id?: number };
export interface SkipRange {
  mediaId: number;
  kind: 'intro' | 'outro';
  start: number;
  end: number;
  enabled: boolean;
  sourceId: string | null;
  duration: number;
}
export interface PlannerCandidate {
  media: MediaSnapshot;
  progress: number;
  available: number;
  minutes: number;
  estimated: boolean;
}
export interface PlanItem {
  media: MediaSnapshot;
  episode: number;
  minutes: number;
  estimated: boolean;
}
export interface WatchPlan {
  budget: number;
  days: { date: string; minutes: number; items: PlanItem[] }[];
  unscheduled: number;
}
export interface LocalMedia {
  id: number;
  name: string;
  bytes: number;
  query: string;
  episode: number | null;
  media: MediaSnapshot | null;
  missing: boolean;
}
export interface PlaybackPoint {
  sessionId: string;
  mediaId: number;
  episode: number;
  sourceId: string | null;
  position: number;
  duration: number;
  paused: boolean;
  totalFrames?: number | null;
  droppedFrames?: number | null;
}
export interface WatchInsights {
  watchedSeconds: number;
  episodes: number;
  daily: { date: string; seconds: number }[];
  sources: { sourceId: string | null; seconds: number; samples: number; dropPercent: number | null }[];
  titles: { title: string; seconds: number }[];
}

export function canAutoSkip(range: SkipRange, duration: number, sourceId: string | null): boolean {
  return (
    Number.isFinite(duration) && range.sourceId === sourceId && range.duration > 0 && Math.abs(range.duration - duration) <= Math.max(5, range.duration * 0.02)
  );
}

export function hideEpisode(episode: number, current: number, watched: Set<number>, enabled: boolean): boolean {
  return enabled && episode > current && !watched.has(episode);
}
