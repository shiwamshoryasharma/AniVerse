import { describe, expect, it, vi } from 'vitest';
import { schemas } from '../../electron/ipc';

vi.mock('electron', () => ({ ipcMain: {} }));

describe('VLC stream boundaries', () => {
  it('only accepts opaque local media URLs and numeric local-player identifiers', () => {
    const address = '192.168.1.4';
    expect(schemas['vlc.openFile'].safeParse({ url: `media://local/${'a'.repeat(32)}.mp4`, address }).success).toBe(true);
    expect(schemas['vlc.openFile'].safeParse({ url: 'https://source.test/video.mp4', address }).success).toBe(false);
    expect(schemas['vlc.prepare'].safeParse({ webContentsId: 4, address: 'source.test' }).success).toBe(false);
  });
});
