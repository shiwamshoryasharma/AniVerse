import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cache = path.join(root, 'test/cache/source-sessions');
const artifacts = path.join(root, 'test/artifacts/source-sessions');
mkdirSync(cache, { recursive: true });
mkdirSync(artifacts, { recursive: true });
const run = mkdtempSync(path.join(cache, 'run-'));
const profile = path.join(run, 'profile');
const temp = path.join(run, 'temp');
for (const folder of [profile, temp]) mkdirSync(folder);
const runtime = path.join(run, 'runtime.cjs');
await build({
  stdin: { contents: [
    "export { SessionManager } from './electron/sessions';",
    "export { CloudflareSolver } from './electron/cloudflare';",
    "export { Adblocker } from './electron/adblock';",
    "export { RustWebParser } from './app/core/sources/webParser';",
    "export { RustPolicy } from './app/core/security/rustPolicy';",
    "export { DEFAULT_SETTINGS } from './app/core/settings';",
  ].join('\n'), resolveDir: root },
  outfile: runtime, bundle: true, platform: 'node', format: 'cjs', external: ['electron', '@ghostery/*'], logLevel: 'warning',
});

const server = createServer((request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  response.setHeader('Connection', 'close');
  if (pathname === '/challenge') {
    response.writeHead(503, { 'Content-Type': 'text/html', 'cf-mitigated': 'challenge' });
    response.end('<title>Just a moment</title>');
    return;
  }
  if (pathname === '/normal-login' || pathname === '/private-login') {
    const kind = pathname === '/normal-login' ? 'normal' : 'private';
    response.setHeader('Set-Cookie', kind + '_auth=fixture; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800');
  }
  const names = (request.headers.cookie ?? '').split(';').map(cookie => cookie.trim().split('=')[0]);
  response.setHeader('Content-Type', 'text/plain');
  response.end(names.includes('normal_auth') ? 'normal' : names.includes('private_auth') ? 'private' : 'anonymous');
});

await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const executable = createRequire(import.meta.url)('electron');
try {
  for (const phase of ['initial', 'restart']) {
    await new Promise((resolve, reject) => {
      const child = spawn(executable, [path.join(root, 'test/e2e/drivers/source-sessions.cjs')], {
        cwd: root, windowsHide: true, stdio: 'inherit',
        env: { ...process.env, ANIVERSE_SOURCE_FIXTURE: JSON.stringify({ phase, root, origin, run, runtime, profile, artifacts }),
          ANIVERSE_HEADLESS: '1', TEMP: temp, TMP: temp, TMPDIR: temp },
      });
      const watchdog = setTimeout(() => child.kill(), 45_000);
      child.once('error', error => { clearTimeout(watchdog); reject(error); });
      child.once('exit', code => {
        clearTimeout(watchdog);
        if (code === 0) resolve();
        else reject(new Error('Source session fixture failed during ' + phase));
      });
    });
  }
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
