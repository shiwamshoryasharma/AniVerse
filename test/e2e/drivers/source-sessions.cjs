const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const { phase, root, origin, run, runtime, profile, artifacts } = JSON.parse(process.env.ANIVERSE_SOURCE_FIXTURE);
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const { SessionManager, CloudflareSolver, Adblocker, RustPolicy, RustWebParser, DEFAULT_SETTINGS } = require(runtime);

const source = { id: 'fixture', name: 'Fixture', kind: 'web', enabled: true, url: origin + '/',
  host: '127.0.0.1', partition: 'persist:src-fixture', autoCloudflare: true, adblock: false };
const checks = [];
const pass = name => { checks.push(name); console.log('[PASS] ' + name); };

app.whenReady().then(async () => {
  let failure = null;
  const normalVerification = new AbortController();
  try {
    let incognito = false;
    const events = [];
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.privacy.autoCloudflare = true;
    settings.privacy.adblock = false;
    const youtube = { ...source, id: 'fixture-feed', kind: 'youtube', partition: 'persist:src-youtube' };
    const sources = [source, youtube];
    const registry = { list: () => sources, get: id => sources.find(source => source.id === id),
      byPartition: partition => sources.find(source => source.partition === partition) ?? null };
    const solver = new CloudflareSolver(() => null, event => events.push(event), false);
    const manager = new SessionManager(registry, new Adblocker(path.join(run, 'blocker.bin'), path.join(run, 'filters.txt'), () => {}),
      solver, () => settings, () => {}, () => {},
      new RustPolicy(readFileSync(path.join(root, 'dist/electron/security.wasm'))),
      new RustWebParser(() => readFileSync(path.join(root, 'dist/electron/web-parser.wasm'))), () => incognito);
    const normal = manager.ensure(source);
    const openLogin = async (ses, location) => {
      const win = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      try { await win.loadURL(origin + location); } finally { win.destroy(); }
    };
    const readProfile = async () => (await manager.get(source.id, origin + '/profile')).text;
    if (phase === 'initial') await openLogin(normal, '/normal-login');
    assert.equal(normal.isPersistent(), true);
    assert.deepEqual(await manager.sessionInfo(source.id), { cookies: 1, signedIn: true });
    assert.equal(await readProfile(), 'normal');
    pass(phase === 'initial' ? 'Browser login is available to source fetching in the persistent profile' : 'Browser login and authenticated source fetching survive an Electron restart');

    if (phase === 'initial') {
      await normal.cookies.flushStore();
      let privateTitlePartition;
      registry.match = async (id, _media, partition) => {
        privateTitlePartition = partition;
        const owned = manager.sourceForPartition(partition);
        const scoped = manager.ensure(owned);
        assert.equal(scoped.isPersistent(), false);
        await assert.rejects(manager.get(source.id, origin + '/profile', { partition }), /session is unavailable/);
        await openLogin(scoped, '/private-login');
        return (await manager.get(id, origin + '/profile', { partition })).text;
      };
      assert.equal(await manager.match(youtube.id, { id: 42 }, true), 'private');
      assert.equal(manager.sourceForPartition(privateTitlePartition), null);
      assert.deepEqual(await manager.sessionInfo(youtube.id), { cookies: 0, signedIn: false });
      pass('Private-title feed fetching is confined to a matching temporary session and leaves no persistent cookies');
      const pendingNormal = solver.solve(source.id, source.name, normal, origin + '/challenge', normalVerification.signal)
        .then(() => null, error => error);
      incognito = true;
      const [issued] = manager.sourceList();
      const isolated = manager.ensure(issued);
      assert.equal(isolated.isPersistent(), false);
      assert.equal(await readProfile(), 'anonymous');
      assert.deepEqual(await manager.sessionInfo(source.id), { cookies: 0, signedIn: false });
      pass('Incognito fetching uses a fresh memory profile without the persistent login');
      await openLogin(isolated, '/private-login');
      assert.equal(await readProfile(), 'private');
      assert.deepEqual(await manager.sessionInfo(source.id), { cookies: 1, signedIn: true });
      pass('Private browser login is available only to private source fetching');

      const privateWork = manager.get(source.id, origin + '/challenge').then(() => null, error => error);
      const deadline = Date.now() + 4000;
      while (events.filter(event => event.state === 'checking').length < 2 && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.equal(events.filter(event => event.state === 'checking').length, 2);
      assert.ok(BrowserWindow.getAllWindows().some(win => win.webContents.session === normal));
      assert.ok(BrowserWindow.getAllWindows().some(win => win.webContents.session === isolated));
      pass('The same source has separate verifying windows in persistent and private sessions');

      await manager.clearPrivate();
      assert.match((await privateWork).message, /session/);
      assert.equal(BrowserWindow.getAllWindows().some(win => win.webContents.session === isolated), false);
      assert.ok(BrowserWindow.getAllWindows().some(win => win.webContents.session === normal));
      assert.equal(await manager.sourceForSession(isolated), null);
      assert.equal(manager.allowAttach(issued.partition, origin), null);
      assert.throws(() => manager.ensure(issued), /session is unavailable/);
      assert.equal((await isolated.cookies.get({})).length, 0);
      pass('Releasing a private lease cancels verification, erases its cookies and revokes its partition');
      normalVerification.abort(new Error('Fixture finished persistent verification.'));
      assert.match((await pendingNormal).message, /session/);
      incognito = false;
      assert.equal(await readProfile(), 'normal');
      assert.deepEqual(await manager.sessionInfo(source.id), { cookies: 1, signedIn: true });
      pass('The persistent login remains after releasing the private profile');
    }
  } catch (error) {
    failure = error.stack ?? String(error);
    console.error(failure);
  } finally {
    normalVerification.abort();
    writeFileSync(path.join(artifacts, 'session-' + phase + '.json'), JSON.stringify({ passed: !failure, checks, failure }, null, 2) + '\n');
    app.exit(failure ? 1 : 0);
  }
});
