import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

const isPrivate = (address: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
const adapters = () => Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
  (entries ?? []).filter(entry => entry.family === 'IPv4' && !entry.internal && isPrivate(entry.address))
    .map(({ address, netmask }) => ({ name, address, netmask })));

export const vlcAddresses = () => adapters().map(({ name, address }) => ({ name, address }));

export class LanStream {
  private active: { id: string; child: ChildProcess } | null = null;

  constructor(private worker: string) {}

  async start(address: string, feed: { file: string; live?: boolean }, id: string = randomUUID()) {
    const adapter = adapters().find(entry => entry.address === address);
    if (!adapter) throw new Error('Choose a local IPv4 network adapter.');
    if (this.active) throw new Error('Stop the active VLC stream first.');
    const token = randomBytes(24).toString('hex');
    const child = spawn(this.worker, ['vlc-serve'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.active = { id, child };
    try {
      const port = await new Promise<number>((resolve, reject) => {
        const lines = createInterface({ input: child.stdout });
        const unavailable = () => reject(new Error('The native VLC server could not start.'));
        const timeout = setTimeout(unavailable, 5000);
        const closed = () => {
          if (this.active?.child === child) this.active = null;
          unavailable();
        };
        child.once('error', closed).once('close', closed);
        child.stdin.on('error', unavailable);
        lines.once('line', line => {
          try {
            const result = JSON.parse(line) as { port?: number; error?: string };
            if (!Number.isInteger(result.port) || result.port! < 1 || result.port! > 65535) throw new Error(result.error ?? 'Invalid native VLC server response.');
            resolve(result.port!);
          } catch (error) { reject(error); }
        });
        lines.once('close', () => { clearTimeout(timeout); unavailable(); });
        child.stdin.write(JSON.stringify({ address, netmask: adapter.netmask, token, live: false, ...feed }) + '\n');
        child.stdout.once('data', () => clearTimeout(timeout));
      });
      if (this.active?.child !== child) throw new Error('The stream was stopped.');
      return { id, url: 'http://' + address + ':' + port + '/vlc/' + token + (feed.live ? '/video.ts' : '/video') };
    } catch (error) {
      this.stop(id);
      throw error;
    }
  }

  stop(id?: string) {
    if (!this.active || (id && id !== this.active.id)) return;
    const { child } = this.active;
    this.active = null;
    child.stdin?.end();
    child.kill();
  }
}
