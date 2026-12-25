// 2.9.1 in the built app: the companion's forms, her movement over the page, and her trips to the desktop.
import assert from 'node:assert/strict';
import { inApp } from './support/ui-app.mjs';

const KEY = 'aniverse2.mascot-mind', HABITS = ['wander', 'sneak', 'chase', 'bike', 'drive', 'jetpack', 'broom', 'perch', 'visit', 'knock', 'shove', 'swing', 'wave', 'dance', 'ball', 'sit', 'drink', 'phone', 'work', 'read', 'magic', 'fence', 'train', 'rounds', 'sleep', 'stretch', 'think', 'explore'];
await inApp('ui-2.9.1', async ({ app, page, hash, shot, pass }) => {
  const mascot = page.locator('.mascot'), ready = page.locator('.mascot[data-ready][data-act]'), state = () => mascot.evaluate(item => ({ ...item.dataset, box: item.getBoundingClientRect().toJSON() }));
  /** Starts her again with a memory that makes some habits likely. */
  const wake = async (likes, more = {}) => {
    await ready.waitFor(); await page.evaluate(([key, note]) => { addEventListener('pagehide', () => localStorage.setItem(key, note)); }, [KEY, JSON.stringify({ bond: 0.5, taste: Object.fromEntries(HABITS.map(name => [name, likes.includes(name) ? 2 : 0.4])), ...more })]);
    await page.reload(); await ready.waitFor({ timeout: 15000 });
  };
  const until = (test, arg, timeout = 30000) => page.waitForFunction(test, arg, { timeout, polling: 40 });

  await wake([], { wear: 'casual', stay: 9, levels: { casual: 0, hacker: 0, mage: 0, sword: 0, doctor: 0, witch: 1, martial: 0 } });
  assert.equal((await state()).outfit, 'casual');
  await until(() => document.querySelector('.mascot').dataset.act === 'shift'); await shot('changing');
  await until(() => document.querySelector('.mascot').dataset.outfit === 'witch'); await page.waitForTimeout(900); await shot('witch');
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).wear, KEY), 'witch', 'the new form must be remembered');
  pass('She changes into another form when her temper has clearly shifted, and remembers it');

  await wake(['perch', 'jetpack', 'visit'], { wear: 'casual', levels: { casual: 1 } });
  await until(() => document.querySelector('.mascot').dataset.act === 'perch' && document.querySelector('.mascot').dataset.on !== 'floor', null, 45000); await page.waitForTimeout(700);
  const seat = await state(); await shot('perch');
  const edges = await page.evaluate(() => [...document.querySelectorAll('.mcard, .card, .hero, .list-row')].map(item => item.getBoundingClientRect().top));
  const sole = seat.box.bottom - 0.34 * 57.3, high = sole - 1.1 * 57.3; assert.ok(edges.some(top => Math.abs(top - high) < 8), `she must sit on an edge: ${high} of ${edges.map(Math.round)}`);
  const before = seat.box.top; await page.locator('.main').evaluate(item => item.scrollBy(0, 60)); await page.waitForTimeout(250);
  assert.ok(Math.abs((await state()).box.top - (before - 60)) < 8, 'she must move with the card she sits on');
  await page.evaluate(() => { location.hash = '#/settings/themes'; }); await until(() => document.querySelector('.mascot').dataset.on === 'floor' && !/fall|perch/.test(document.querySelector('.mascot').dataset.act)); await shot('fell');
  await page.evaluate(() => { location.hash = '#/'; });
  pass('She finds a way up to a card, sits on its edge, moves with it, and falls to the floor when it goes away');

  await wake(['knock', 'shove', 'swing', 'visit'], { wear: 'casual', levels: { casual: 1 } });
  const start = await hash(); await page.evaluate(() => { globalThis.clicks = 0; addEventListener('click', () => { globalThis.clicks += 1; }, true); const animate = Element.prototype.animate; globalThis.moved = 0; Element.prototype.animate = function (...input) { if (!this.closest('.mascot')) globalThis.moved += 1; return animate.apply(this, input); }; });
  await until(() => /poke|push|hang/.test(document.querySelector('.mascot').dataset.act), null, 45000); await page.waitForTimeout(700); await shot('playing');
  await until(() => globalThis.moved > 0); assert.equal(await page.evaluate(() => globalThis.clicks), 0); assert.equal(await hash(), start);
  pass('She knocks on, pushes or swings from page elements; they move, and nothing is ever clicked');

  const outside = async () => { for (let i = 0; i < 80; i++) { const found = app.windows().find(item => item.url().includes('companion.html')); if (found) return found; await page.waitForTimeout(100); } throw new Error('no desktop window'); };
  const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(item => item.webContents.getURL().includes('companion.html')).map(item => ({ opacity: item.getOpacity(), focusable: item.isFocusable(), top: item.isAlwaysOnTop() })));
  const drag = async () => { const box = await page.getByRole('button', { name: 'Chibi companion' }).boundingBox(); await page.mouse.move(box.x + 50, box.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 60, 500, { steps: 4 }); await page.mouse.move(1420, 420, { steps: 6 }); await page.mouse.up(); };
  await drag(); const desktop = await outside(); await desktop.locator('.mascot[data-ready][data-act]').waitFor({ timeout: 15000 });
  await mascot.waitFor({ state: 'detached' }); assert.deepEqual(await windows(), [{ opacity: 0, focusable: false, top: true }]);
  await desktop.waitForFunction(() => document.querySelector('.mascot-says')?.textContent.includes('big out here'), null, { timeout: 10000 }); await desktop.screenshot({ path: 'test/artifacts/ui-2.9.1/desktop.png', omitBackground: true });
  assert.equal(await desktop.evaluate(() => typeof window.aniverse), 'undefined', 'the desktop window must not reach the app');
  await desktop.evaluate(() => { for (const word of [null, { type: 'home', at: { x: NaN, y: 1, vx: 0, vy: 0 } }, { type: 'open', url: 'https://example.test' }, { type: 'hover', over: 'yes' }]) window.companion.say(word); }); await page.waitForTimeout(300);
  assert.equal((await windows()).length, 1, 'nonsense from the desktop window must be ignored');
  await desktop.evaluate(() => window.companion.say({ type: 'home', at: { x: 500, y: 300, vx: 0, vy: 0 } })); await ready.waitFor({ timeout: 15000 }); assert.equal((await windows()).length, 0);
  await until(() => document.querySelector('.mascot-says')?.textContent.includes('home'), null, 10000);
  pass('Dragged out of the window she lives on the desktop in a click-through window, and comes home');

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize()); await outside(); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(item => !item.webContents.getURL().includes('companion.html')).restore());
  await ready.waitFor({ timeout: 15000 }); assert.equal((await windows()).length, 0);
  await page.evaluate(() => { location.hash = '#/settings/themes'; }); await page.getByRole('switch', { name: 'Let her explore the desktop' }).click(); await page.waitForTimeout(300);
  await drag(); await page.waitForTimeout(900); assert.equal((await windows()).length, 0, 'switched off, she must stay in the window');
  await assert.rejects(page.evaluate(() => window.aniverse.invoke('companion.roam', { on: true, at: { x: 'left', y: 0, vx: 0, vy: 0 } })));
  pass('She comes out when the app is minimised, goes back with it, and stays in when the switch is off');

  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.reload(); await ready.waitFor({ timeout: 15000 }); await page.waitForTimeout(2500); const calm = await state(); await page.waitForTimeout(4000); assert.equal((await state()).box.left, calm.box.left);
  pass('With reduced motion she stands still');
});
