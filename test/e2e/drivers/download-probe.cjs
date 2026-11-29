// Download probe driver: for each selected web source, opens the episode through the site navigator, then asks
// the app to save the playing video (the save dialog is answered with a scratch path) and records whether the
// transfer starts, which error it fails with, and how many bytes arrive in the first seconds. The transfer is then
// cancelled (leaving the page) and the scratch file deleted, so no full episode is downloaded.
// Launch with test/e2e/download-probe.mjs. Output: test/artifacts/download-probe.json
const { mkdirSync, writeFileSync, rmSync, existsSync, statSync } = require('node:fs');
const path = require('node:path');
const { dialog } = require('electron');

const root = path.resolve(__dirname, '..', '..', '..');
const artifacts = path.join(root, 'test', 'artifacts');
const scratch = path.join(root, 'test', 'cache', 'download-probe');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async function probe({ window, webContents }) {
  mkdirSync(artifacts, { recursive: true });
  mkdirSync(scratch, { recursive: true });
  const only = new Set((process.env.PROBE_SOURCES ?? '').split(',').filter(Boolean));
  const MEDIA_ID = Number(process.env.PROBE_ID ?? 204389);
  const EPISODE = Number(process.env.PROBE_EP ?? 4);
  const OPEN_MS = Number(process.env.PROBE_OPEN_MS ?? 90000);
  const WATCH_MS = Number(process.env.PROBE_WATCH_MS ?? 25000);
  const ui = (code) => window.webContents.executeJavaScript(code, true);
  const rpc = (method, input) => ui(`window.aniverse.invoke(${JSON.stringify(method)}, ${input === undefined ? 'undefined' : JSON.stringify(input)}).catch(e => ({ __error: String(e && e.message || e) }))`);
  const until = async (code, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) {
      const value = await ui(code).catch(() => null);
      if (value) return value;
    }
    return null;
  };

  let target = '';
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });

  await until(`!!document.querySelector('.app')`, 30000);
  const details = await rpc('meta.details', { id: MEDIA_ID });
  const titles = [...new Set([details.title.english, details.title.romaji, ...(details.synonyms ?? []).slice(0, 2)].filter(Boolean))];
  const sources = (await rpc('sources.list')).filter((s) => s.kind === 'web' && s.enabled && (!only.size || only.has(s.id)));
  console.log(`Download probe: "${titles[0]}" episode ${EPISODE} on ${sources.length} sources`);

  const report = [];
  for (const source of sources) {
    const entry = { id: source.id, host: source.host };
    const started = Date.now();
    try {
      await ui(`location.hash = '#/sources'`);
      await until(`!document.querySelector('webview')`, 10000);
      await ui(`location.hash = ${JSON.stringify('#/sources/' + source.id)}`);
      const wcId = await until(`(() => { try { return document.querySelector('webview')?.getWebContentsId() || 0 } catch { return 0 } })()`, 30000);
      const wc = wcId && webContents.fromId(wcId);
      if (!wc) throw new Error('site view did not open');
      await sleep(2500);
      const opened = await Promise.race([
        rpc('site.openEpisode', { webContentsId: wcId, sourceId: source.id, mediaId: MEDIA_ID, titles, episode: EPISODE, focus: true }),
        sleep(OPEN_MS).then(() => ({ timeout: true })),
      ]);
      entry.open = opened?.ok ? 'ok' : opened?.timeout ? 'timeout' : (opened?.message ?? opened?.__error ?? 'failed');
      if (!opened?.ok) throw new Error('episode did not open: ' + entry.open);

      // Wait for a playing video in any frame, so the downloader has something to inspect.
      let playing = false;
      for (const end = Date.now() + 40000; Date.now() < end && !playing; await sleep(1000)) {
        for (const frame of wc.mainFrame.framesInSubtree) {
          playing = await frame.executeJavaScript(`!!([...document.querySelectorAll('video')].find(v => v.readyState >= 2 && v.videoWidth))`).catch(() => false);
          if (playing) break;
        }
      }
      entry.playing = playing;

      if (process.env.PROBE_DEBUG) {
        entry.debug = [];
        for (const frame of wc.mainFrame.framesInSubtree) {
          const found = await frame.executeJavaScript(`(async () => {
            const names = performance.getEntriesByType('resource').map(e => e.name);
            const playlists = names.filter(n => n.includes('.m3u8') || n.includes('.mpd') || /playlist|master|index/i.test(n)).slice(-4);
            const out = { frame: location.host, total: names.length, sample: names.slice(-4), playlists: [] };
            for (const url of playlists) {
              try { const r = await fetch(url, { credentials: 'omit' }); const b = new Uint8Array(await r.arrayBuffer()); out.playlists.push({ url: url.slice(0, 160), status: r.status, type: r.headers.get('content-type'), bytes: b.length, head: Array.from(b.slice(0, 48)).map(x => x.toString(16).padStart(2, '0')).join(' '), text: new TextDecoder().decode(b.slice(0, 300)) }); } catch (e) { out.playlists.push({ url: url.slice(0, 160), error: String(e) }); }
            }
            return out;
          })()`).catch((e) => ({ error: String(e) }));
          entry.debug.push(found);
        }
      }

      target = path.join(scratch, `${source.id}.mp4`);
      rmSync(target, { force: true });
      let received = 0;
      await ui(`window.__dl = 0; window.__off?.(); window.__off = window.aniverse.on('mp4.progress', e => { window.__dl = e.received; }); true`);
      const result = await Promise.race([
        rpc('player.saveSiteMp4', { webContentsId: wcId, maxHeight: 360 }),
        sleep(WATCH_MS).then(() => ({ __running: true })),
      ]);
      received = await ui('window.__dl');
      if (result?.__running) {
        entry.download = received > 0 ? 'streaming' : 'started-no-bytes';
        entry.bytesAfterWait = received;
      } else if (result?.__error) {
        entry.download = 'error';
        entry.error = result.__error;
      } else {
        entry.download = result === true ? 'completed' : 'declined';
      }
      // Leave the page: this cancels a running transfer.
      await ui(`location.hash = '#/sources'`);
      await sleep(2500);
    } catch (error) {
      entry.error = String(error?.message ?? error).split('\n')[0];
    }
    try { if (existsSync(target)) { entry.fileBytes = statSync(target).size; rmSync(target, { force: true }); } } catch { /* scratch only */ }
    entry.ms = Date.now() - started;
    report.push(entry);
    console.log(`${(entry.download ?? 'no-download').padEnd(16)} ${source.id.padEnd(14)} open=${entry.open ?? '-'} playing=${entry.playing ?? '-'} ${entry.error ?? ''}`);
  }
  writeFileSync(path.join(artifacts, 'download-probe.json'), JSON.stringify({ titles, episode: EPISODE, report }, null, 2));
};
