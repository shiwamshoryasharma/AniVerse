import type { ListStatus, Provider } from '../../shared/types';

/** One list entry as AniVerse and the services see it (score 0–10, null = not scored). */
export interface EntryState {
  status: ListStatus;
  progress: number;
  score: number | null;
}

/** An entry and when it was last edited. `state: null` = removed from the list (tombstone) or never added (updatedAt 0). */
export interface Timed {
  state: EntryState | null;
  updatedAt: number;
}

export interface ReconcileInput {
  local: Timed;
  /** Entries currently on each service (absent = not on that service's list). */
  remotes: Partial<Record<Provider, { state: EntryState; updatedAt: number }>>;
  /** Services taking part (connected, pulled successfully, able to hold this title). */
  targets: Provider[];
  /** When each service was last reconciled; null = never. */
  lastSyncAt: Partial<Record<Provider, number | null>>;
  /** AniVerse has an unsent change for this title. */
  pendingLocal: boolean;
}

export interface ReconcileResult {
  /** Write this service entry into AniVerse. */
  apply: { from: Provider; state: EntryState; updatedAt: number } | null;
  /** Services whose entry must be made to match AniVerse (queued push; no local entry = remove). */
  push: Provider[];
  /** Services whose queued push is stale because their own newer edit won. */
  drop: Provider[];
  /** AniVerse and a service had both changed; the newer edit won. */
  conflict: boolean;
}
