/**
 * Download fallback: when the source the user is watching cannot be saved (for example it encrypts its
 * playlists and only its own player can decode them), try the user's other configured sources for the same
 * episode, one at a time, until one provides a clear stream that the normal downloader accepts.
 *
 * The orchestration is separate from Electron so it can be unit tested. Nothing here bypasses protection: a
 * source whose stream the downloader refuses is simply skipped.
 */
export interface FallbackSource { id: string; name: string }
export type Notify = (level: 'info' | 'warn' | 'error', message: string) => void;

export const MAX_FALLBACK_SOURCES = 6;
/** No new source is started after this long, so a switch never keeps the user waiting for many minutes. */
export const FALLBACK_BUDGET_MS = 6 * 60_000;

/** Whether an error means "this source's stream cannot be saved" (worth trying another source). */
export function isUnsavable(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (/already in progress|already exists|exceeds the .* limit|Choose a filename|Choose a new filename/i.test(message)) return false;
  return true;
}

export const PROTECTED_MESSAGE = 'This source protects its video, so it cannot be saved from here.';

/** Replaces the downloader's technical "unsupported media" wording with a plain explanation. */
export function friendlyError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return /not supported MP4, WebM, HLS, or DASH|could not be safely identified|manifest is unreadable/i.test(message) ? new Error(PROTECTED_MESSAGE) : error instanceof Error ? error : new Error(message);
}

/**
 * Tries each source in order. `tryOne` resolves true when the file was saved, false when this source cannot
 * provide the episode, and may throw. A cancelled run (`cancelled()`) stops quietly. Returns the source that
 * saved the file, or null.
 */
export async function saveFromAlternatives<S extends FallbackSource>(
  sources: readonly S[],
  tryOne: (source: S) => Promise<boolean>,
  notify: Notify,
  cancelled: () => boolean = () => false,
  now: () => number = Date.now,
  budgetMs: number = FALLBACK_BUDGET_MS,
): Promise<S | null> {
  const list = sources.slice(0, MAX_FALLBACK_SOURCES);
  const deadline = now() + budgetMs;
  for (const [index, source] of list.entries()) {
    if (cancelled() || now() > deadline) return null;
    notify('info', `Trying ${source.name} for this episode (${index + 1} of ${list.length})…`);
    try {
      if (await tryOne(source)) return source;
    } catch (error) {
      if (!isUnsavable(error)) throw error;
    }
  }
  return null;
}
