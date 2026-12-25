// 2.9.0 features in the built app: clickable tags, search filters, tabs, history, start menu, styles, themes and the 3D chibi.
import assert from 'node:assert/strict';
import { inApp } from './support/ui-app.mjs';

await inApp('ui-2.9.0', async ({ app, page, hash, at, shot, pass }) => {
  await page.locator('.tag-strip .chip', { hasText: 'Romance' }).click();
  await at('#/browse?genres=Romance');
  pass('A genre pill on Home opens Browse with that genre');

  const input = page.getByRole('combobox', { name: 'Search anime' });
  await input.fill('clockwork');
  const instant = await page.waitForFunction(() => document.querySelector('.desktop-search-list [role=option] strong')?.textContent, null, { polling: 5, timeout: 2000 }).then(handle => handle.jsonValue());
  assert.match(instant, /Clockwork Garden/);
  pass('Loaded titles appear as search results at once');
  await input.fill('#time-travel -genre:horror year:2024 score:>80 moon');
  await page.waitForTimeout(600);
  await shot('search-filters');
  await input.press('Enter');
  await page.waitForFunction(() => location.hash.startsWith('#/browse'));
  const params = Object.fromEntries(new URLSearchParams((await hash()).split('?')[1]));
  assert.deepEqual(params, { tags: 'Time Travel', exclude: 'Horror', year: '2024', score: '80', search: 'moon' });
  await page.locator('.browse .mcard').first().waitFor();
  assert.ok((await app.evaluate(() => globalThis.requests)).some(sent => JSON.stringify(sent).includes('Time Travel') && JSON.stringify(sent).includes('2024')), 'filters must reach AniList');
  pass('Search filters open Browse and reach AniList');
  await input.fill('priv');
  await page.locator('.desktop-search-jumps .chip', { hasText: 'Privacy' }).click();
  await at('#/settings/privacy');
  pass('Search jumps straight to a settings page');

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForFunction(() => location.hash.startsWith('#/browse'));
  await page.getByRole('button', { name: 'Forward', exact: true }).click();
  await at('#/settings/privacy');
  assert.ok(await page.getByRole('button', { name: 'Forward', exact: true }).isDisabled());
  pass('Back and Forward follow the history');

  await page.keyboard.press('Control+1');
  await at('#/');
  const main = page.locator('.main');
  await page.locator('.home-page .grid .mcard').first().waitFor();
  await main.evaluate(el => el.scrollTo({ top: 700, behavior: 'instant' }));
  await page.waitForTimeout(150);
  await page.keyboard.press('Control+2');
  await page.waitForFunction(() => location.hash.startsWith('#/browse'));
  await page.keyboard.press('Alt+ArrowLeft');
  await at('#/');
  await page.waitForFunction(() => Math.abs(document.querySelector('.main').scrollTop - 700) < 3, null, { timeout: 2000 });
  pass('Going back returns to the same scroll position');

  await main.evaluate(el => el.scrollTo({ top: 0, behavior: 'instant' }));
  await page.locator('section', { hasText: 'Popular this' }).locator('.grid .mcard').first().click({ button: 'middle' });
  await page.locator('.page-tab').nth(1).waitFor();
  assert.equal(await page.locator('.page-tab').count(), 2);
  assert.equal(await hash(), '#/');
  await page.keyboard.press('Control+Tab');
  await page.waitForFunction(() => /^#\/anime\/\d+/.test(location.hash));
  await page.locator('.details-title').waitFor();
  await page.waitForTimeout(400);
  await shot('tabs-details');
  await page.locator('.details-body .chip.tag', { hasText: 'Isekai' }).click();
  await at('#/browse?tags=Isekai');
  await page.keyboard.press('Control+t');
  await at('#/');
  assert.equal(await page.locator('.page-tab').count(), 3);
  await page.keyboard.press('Control+w');
  await at('#/browse?tags=Isekai');
  await page.keyboard.press('Control+w');
  await at('#/');
  assert.equal(await page.locator('.page-tab').count(), 0);
  await page.keyboard.press('Control+w');
  assert.equal(await hash(), '#/');
  pass('Tabs open, switch and close from mouse and keyboard; the last one stays');

  await page.keyboard.press('Control+j');
  await page.locator('.start-menu[open]').waitFor();
  await page.waitForTimeout(450);
  await shot('start-menu');
  await page.locator('.start-tile', { hasText: 'Interface themes' }).click();
  await at('#/settings/themes');
  pass('The start menu opens pages and settings');

  for (const [name, id] of [['Sakura Night', 'sakura'], ['Neo-Tokyo', 'neon'], ['Golden Hour', 'sunset'], ['Deep Sea', 'abyss']]) {
    await page.getByRole('button', { name, exact: true }).click();
    const tokens = await page.evaluate(() => { const style = getComputedStyle(document.documentElement); return ['--bg', '--surface', '--text', '--text-3', '--accent', '--accent-ink'].map(key => style.getPropertyValue(key).trim()); });
    const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const [bg, surface, text, faint, accent, ink] = tokens;
    assert.equal(await page.evaluate(() => document.documentElement.dataset.aniverse2Theme), id);
    for (const [front, back] of [[text, bg], [text, surface], [faint, surface], [accent, surface], [ink, accent]]) assert.ok(ratio(front, back) >= 4.5, `${id}: ${front} on ${back} is ${ratio(front, back).toFixed(2)}`);
    await page.keyboard.press('Control+1'); await page.locator('.home-page .grid .mcard').first().waitFor(); await page.waitForTimeout(600); await shot('theme-' + id);
    await page.keyboard.press('Alt+ArrowLeft'); await at('#/settings/themes'); await page.getByRole('button', { name, exact: true }).waitFor();
  }
  pass('Four new themes apply with readable contrast');

  for (const style of ['Manga ink', '3D depth']) {
    await page.getByRole('button', { name: style, exact: true }).click();
    await page.waitForTimeout(250);
    if (style === 'Manga ink') await shot('style-manga-settings');
    await page.keyboard.press('Control+1');
    const card = page.locator('.home-page .grid .mcard').first();
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.2);
    await page.waitForTimeout(350);
    await shot(style === 'Manga ink' ? 'style-manga' : 'style-depth');
    if (style === '3D depth') assert.match(await card.evaluate(el => getComputedStyle(el).transform), /^matrix3d/);
    await page.mouse.move(5, 400);
    await page.keyboard.press('Alt+ArrowLeft'); await at('#/settings/themes');
  }
  pass('Interface styles apply and cards tilt in 3D');

  const mascot = page.locator('.mascot'), chibi = page.getByRole('button', { name: 'Chibi companion' });
  await page.locator('.mascot[data-ready]').waitFor();
  const pixels = await mascot.locator('canvas').evaluate(view => { const probe = document.createElement('canvas'); [probe.width, probe.height] = [view.width, view.height]; const ctx = probe.getContext('2d', { willReadFrequently: true }); return new Promise(done => requestAnimationFrame(function look(now, tries = 0) { ctx.clearRect(0, 0, view.width, view.height); ctx.drawImage(view, 0, 0); const n = ctx.getImageData(0, 0, view.width, view.height).data.filter((value, i) => i % 4 === 3 && value > 200).length; if (n > 4000 || tries > 120) done(n); else requestAnimationFrame(time => look(time, tries + 1)); })); });
  assert.ok(pixels > 4000, 'the character must be drawn, opaque pixels: ' + pixels);
  const mood = () => mascot.getAttribute('data-mood'), said = new Set();
  const poke = async () => { const box = await chibi.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + 55); await page.waitForTimeout(140); said.add(await page.locator('.mascot-says').textContent().catch(() => '')); };
  await poke(); await page.waitForTimeout(250); await shot('chibi-poke');
  for (let i = 0; i < 7; i++) await poke();
  assert.equal(await mood(), 'angry', 'poking again and again must make her angry');
  assert.ok(said.size >= 6, 'she must not repeat herself: ' + [...said].join(' | '));
  await page.waitForTimeout(250); await shot('chibi-angry');
  for (let i = 0; i < 4; i++) { const box = await chibi.boundingBox(); for (let k = 0; k < 12; k++) await page.mouse.move(box.x + 45 + (k % 2 ? 24 : -24), box.y + 40, { steps: 2 }); await page.waitForTimeout(60); }
  assert.ok(['happy', 'excited', 'calm'].includes(await mood()), 'patting must calm her: ' + await mood());
  await page.waitForTimeout(250); await shot('chibi-pat');
  const grip = await chibi.boundingBox();
  await page.mouse.move(grip.x + 45, grip.y + 50); await page.mouse.down(); await page.mouse.move(700, 260, { steps: 12 });
  await page.waitForTimeout(250); assert.equal(await mascot.getAttribute('data-act'), 'held'); await shot('chibi-held');
  await page.mouse.move(560, 120, { steps: 3 }); await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.mascot').dataset.act === 'fall');
  await page.waitForFunction(() => !/fall|held/.test(document.querySelector('.mascot').dataset.act), null, { timeout: 6000 });
  await page.waitForTimeout(300); await shot('chibi-landed');
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('aniverse2.mascot-mind')).bond > 0.3), 'she must remember being patted');
  await page.evaluate(() => { location.hash = '#/watch/100/1'; });
  await page.waitForTimeout(500);
  assert.equal(await mascot.count(), 0);
  await page.evaluate(() => { location.hash = '#/settings/themes'; });
  await page.getByRole('switch', { name: '3D chibi companion' }).click();
  await mascot.waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('switch', { name: '3D chibi companion' }).waitFor();
  assert.equal(await mascot.count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.uiStyle), 'depth');
  pass('The 3D chibi is drawn, gets angry, calms down, falls and lands, remembers, hides while watching and stays off when switched off');

  await page.setViewportSize({ width: 1000, height: 640 });
  await page.keyboard.press('Control+1');
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => [...document.querySelectorAll('.topbar > *')].filter(el => { const box = el.getBoundingClientRect(); return box.width && box.right > innerWidth - 138; }).map(el => `${el.className || el.tagName} ends at ${Math.round(el.getBoundingClientRect().right)} of ${innerWidth}`));
  assert.deepEqual(overflow, [], 'top bar controls must stay clear of the window buttons');
  await shot('small-window');
  pass('The top bar fits the smallest window');
});
