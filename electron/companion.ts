import { BrowserWindow, ipcMain, screen, type IpcMainEvent, type Rectangle } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { COMPANION_CHANNEL, type DesktopView } from '../app/shared/companion';
import type { CompanionArrival } from '../app/shared/rpc';
import { companionArrival } from './ipc';

const word = z.discriminatedUnion('type', [z.object({ type: z.literal('ready') }), z.object({ type: z.literal('hover'), over: z.boolean() }), z.object({ type: z.literal('home'), at: companionArrival })]);
const report = z.object({ full: z.boolean(), edges: z.array(z.tuple([z.string().max(24), z.number().int(), z.number().int(), z.number().int(), z.number().int(), z.number().int()])).max(400) });
interface Options { preload: string; url: () => string; worker: string; headless: boolean; emit: (state: { outside: boolean; at?: CompanionArrival }) => void }

/**
 * Lets the companion out onto the desktop: a see-through window over the work area that ignores the mouse except on
 * her, and a native helper that reports the edges of the visible windows. Both exist only while she is outside.
 */
export class Companion {
  private main: BrowserWindow | null = null;
  private window: BrowserWindow | null = null;
  private watcher: ChildProcess | null = null;
  private view: DesktopView | null = null;
  private allowed = false;
  private hidden = false;

  constructor(private options: Options) {
    ipcMain.on(COMPANION_CHANNEL, (event, message) => this.hear(event, message));
  }

  /** She follows this window: out when it is minimised, home when it comes back, gone when it closes. */
  attach(main: BrowserWindow) {
    this.main = main;
    main.on('minimize', () => { if (this.allowed && !this.window) { this.hidden = true; const [width] = main.getContentSize(); this.leave({ x: width / 2, y: 0, vx: 0, vy: 0 }); } });
    main.on('restore', () => { if (this.hidden) this.recall({ x: main.getContentSize()[0] - 160, y: 200, vx: 0, vy: 0 }); });
    main.on('enter-full-screen', () => this.recall());
    main.once('closed', () => { this.main = null; this.close(); });
  }

  roam({ on, at }: { on: boolean; at?: CompanionArrival }) {
    this.allowed = on;
    if (!on) this.close();
    else if (at && !this.window) this.leave(at);
    return { outside: !!this.window };
  }

  private leave(at: CompanionArrival) {
    const main = this.main;
    if (!main || main.isDestroyed()) return;
    const origin = main.isMinimized() ? main.getNormalBounds() : main.getContentBounds(), { workArea: area } = screen.getDisplayMatching(origin);
    const window = this.window = new BrowserWindow({
      ...area, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'AniVerse companion',
      webPreferences: { preload: this.options.preload, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false, backgroundThrottling: !this.options.headless },
    });
    window.setIgnoreMouseEvents(true, { forward: !this.options.headless });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('render-process-gone', () => this.recall());
    window.once('closed', () => { if (this.window === window) { this.window = null; this.unwatch(); } });
    window.once('ready-to-show', () => { if (this.options.headless) window.setOpacity(0); window.showInactive(); });
    this.view = { width: area.width, height: area.height, ledges: [], at: { ...at, x: origin.x + at.x - area.x, y: origin.y + at.y - area.y } };
    this.options.emit({ outside: true });
    void window.loadURL(this.options.url()).catch(() => this.recall());
  }

  private hear(event: IpcMainEvent, message: unknown) {
    const window = this.window, parsed = word.safeParse(message);
    if (!window || event.sender !== window.webContents || event.senderFrame?.parent !== null || !parsed.success) return;
    if (parsed.data.type === 'ready') { this.send(); this.watch(window); }
    else if (parsed.data.type === 'hover') { if (parsed.data.over) window.setIgnoreMouseEvents(false); else window.setIgnoreMouseEvents(true, { forward: !this.options.headless }); }
    else {
      const { at } = parsed.data, area = window.getBounds(), inside = this.main?.getContentBounds();
      this.recall(inside && { ...at, x: Math.min(inside.width - 60, Math.max(60, at.x + area.x - inside.x)), y: Math.min(inside.height, Math.max(200, at.y + area.y - inside.y)) });
    }
  }

  private send() {
    if (this.view && this.window) this.window.webContents.send(COMPANION_CHANNEL, this.view);
  }

  private watch(window: BrowserWindow) {
    if (this.watcher || process.platform !== 'win32') return;
    const child = this.watcher = spawn(this.options.worker, ['window-edges'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child.on('error', () => undefined); // without the helper she simply has the floor to walk on
    child.stdin.on('error', () => undefined);
    createInterface({ input: child.stdout }).on('line', line => {
      let parsed; try { parsed = report.safeParse(JSON.parse(line)); } catch { return; }
      if (!parsed.success || this.window !== window || window.isDestroyed()) return;
      const { full, edges } = parsed.data, area = window.getBounds(), own = this.main && !this.main.isDestroyed() ? this.main.getNativeWindowHandle().readBigUInt64LE().toString() : '';
      if (!this.options.headless && full === window.isVisible()) { if (full) window.hide(); else window.showInactive(); } // never over a game or a film
      const ledges = edges.map(([id, part, left, top, right, bottom]) => {
        const box = screen.screenToDipRect(null, { x: left, y: top, width: right - left, height: bottom - top });
        return { id: id === own ? (part ? `home-${part}` : 'home') : `${id}-${part}`, left: box.x - area.x, right: box.x + box.width - area.x, top: box.y - area.y, bottom: box.y + box.height - area.y };
      }).filter(({ left, right, top }) => right > 60 && left < area.width - 60 && top > 60 && top < area.height - 30);
      this.view = { width: area.width, height: area.height, ledges, home: this.home(area) };
      this.send();
    });
  }

  private home(area: Rectangle) {
    if (!this.main || this.main.isDestroyed() || this.main.isMinimized() || !this.main.isVisible()) return undefined;
    const { x, y, width, height } = this.main.getBounds();
    return { left: x - area.x, right: x + width - area.x, top: y - area.y, bottom: y + height - area.y };
  }

  private unwatch() {
    const child = this.watcher;
    this.watcher = null;
    child?.stdin?.end();
    child?.kill();
  }

  private recall(at?: CompanionArrival) {
    if (!this.window) return;
    this.close();
    this.options.emit({ outside: false, at });
  }

  private close() {
    const window = this.window;
    this.window = null;
    this.hidden = false;
    this.unwatch();
    if (window && !window.isDestroyed()) window.destroy();
  }
}
