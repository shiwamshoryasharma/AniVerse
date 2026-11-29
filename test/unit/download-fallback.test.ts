import { describe, expect, it, vi } from 'vitest';
import { FALLBACK_BUDGET_MS, MAX_FALLBACK_SOURCES, PROTECTED_MESSAGE, friendlyError, isUnsavable, saveFromAlternatives } from '../../electron/downloadFallback';

const source = (id: string) => ({ id, name: id.toUpperCase() });

describe('download fallback across sources', () => {
  it('stops at the first source that saves the file', async () => {
    const tried: string[] = [];
    const notify = vi.fn();
    const result = await saveFromAlternatives([source('a'), source('b'), source('c')], async s => { tried.push(s.id); return s.id === 'b'; }, notify);
    expect(result?.id).toBe('b');
    expect(tried).toEqual(['a', 'b']);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('skips sources that throw an unsavable error and returns null when none work', async () => {
    const result = await saveFromAlternatives([source('a'), source('b')], async s => {
      if (s.id === 'a') throw new Error('The selected response is not supported MP4, WebM, HLS, or DASH media.');
      return false;
    }, vi.fn());
    expect(result).toBeNull();
  });

  it('rethrows errors that another source cannot fix', async () => {
    await expect(saveFromAlternatives([source('a'), source('b')], async () => { throw new Error('That file already exists. Choose a new filename.'); }, vi.fn()))
      .rejects.toThrow('already exists');
  });

  it('stops when cancelled, after the time budget, and caps the number of sources', async () => {
    const many = Array.from({ length: 20 }, (_, i) => source('s' + i));
    const tried = vi.fn(async () => false);
    await saveFromAlternatives(many, tried, vi.fn());
    expect(tried).toHaveBeenCalledTimes(MAX_FALLBACK_SOURCES);

    const cancelled = vi.fn(async () => false);
    await saveFromAlternatives(many, cancelled, vi.fn(), () => true);
    expect(cancelled).not.toHaveBeenCalled();

    let clock = 0;
    const slow = vi.fn(async () => { clock += FALLBACK_BUDGET_MS + 1; return false; });
    await saveFromAlternatives(many, slow, vi.fn(), () => false, () => clock);
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('explains protected streams in plain words and keeps other errors', () => {
    expect(friendlyError(new Error('The selected response is not supported MP4, WebM, HLS, or DASH media.')).message).toBe(PROTECTED_MESSAGE);
    expect(friendlyError(new Error('Disk is full')).message).toBe('Disk is full');
    expect(isUnsavable(new Error('An MP4 download is already in progress.'))).toBe(false);
    expect(isUnsavable(new Error('Play a supported video before saving.'))).toBe(true);
  });
});
