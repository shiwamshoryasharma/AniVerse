// Review sheet for scripts/make-chibi.py: 1 silhouettes, 2 finished views with proportion lines, 3 parts and seams, 4 poses, 5 outfits.
// Uses the app's own renderer. Run: node scripts/review-chibi.mjs → test/artifacts/chibi-review.png
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import { _electron } from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..'), folder = path.join(root, 'test/cache/chibi-review');
mkdirSync(folder, { recursive: true }); mkdirSync(path.join(root, 'test/artifacts'), { recursive: true });
const glb = { name: 'glb', setup(b) { b.onResolve({ filter: /\.glb\?url$/ }, a => ({ path: path.resolve(a.resolveDir, a.path.slice(0, -4)), namespace: 'glb' })); b.onLoad({ filter: /./, namespace: 'glb' }, a => ({ contents: 'export default ' + JSON.stringify('data:model/gltf-binary;base64,' + readFileSync(a.path).toString('base64')), loader: 'js' })); } };
const page = `
import { chibi, VIEW, FEET } from './frontend/src/lib/chibi3d';
import { OUTFITS, createMind } from './frontend/src/lib/chibiMind';
import url from './frontend/src/assets/chibi.glb?url';
import { AmbientLight, BufferAttribute, DirectionalLight, MeshLambertMaterial, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
window.sheet = async () => {
  const W = 460, H = 485, top = 34, views = [['Front', 0], ['3/4', -0.7], ['Side', -Math.PI / 2], ['Back', Math.PI]], out = document.createElement('canvas'), c = out.getContext('2d');
  out.width = W * 4; out.height = (H + top) * 7; c.fillStyle = '#eceaf6'; c.fillRect(0, 0, out.width, out.height); c.font = '600 17px sans-serif';
  const label = (text, row, col) => { c.fillStyle = '#2a2750'; c.fillText(text, col * W + 12, row * (H + top) + 23); };
  const canvas = document.createElement('canvas'), me = await chibi(canvas), mind = createMind(null); me.resize(W * 2, H * 2, 1); let time = 1;
  const still = (act, turn, look, outfit = 'casual') => { for (let i = 0; i < 40; i++) { time += 1 / 30; me.render({ act, time, dt: 1 / 30, turn, spin: 0, squash: 0, moved: [0, 0], walked: i * 0.05, speed: 0, outfit, look: { ...mind.look(act, false), x: 0, y: 0, ...look } }); } };
  for (const [i, [name, turn]] of views.entries()) {
    still('idle', turn, {}); const shade = document.createElement('canvas'); shade.width = W; shade.height = H; const s = shade.getContext('2d'); s.drawImage(canvas, 0, 0, W, H); s.globalCompositeOperation = 'source-in'; s.fillStyle = '#23204a'; s.fillRect(0, 0, W, H);
    label('1 Silhouette · ' + name, 0, i); c.drawImage(shade, i * W, top); label('2 Finished · ' + name, 1, i); c.drawImage(canvas, i * W, H + top * 2, W, H);
    for (const [text, z] of [['floor 0', 0], ['stocking .91', 0.91], ['skirt 1.12', 1.12], ['belt 1.39', 1.39], ['chin 2.09', 2.09], ['band 3.17', 3.17]]) { const y = H + top * 2 + H - (z + FEET) / VIEW * H; c.strokeStyle = 'rgba(220,60,110,.55)'; c.setLineDash([6, 5]); c.beginPath(); c.moveTo(i * W, y); c.lineTo(i * W + W, y); c.stroke(); if (!i) { c.fillStyle = '#c02a62'; c.font = '12px sans-serif'; c.fillText(text, 6, y - 3); c.font = '600 17px sans-serif'; } }
  }
  const acts = [['wave', -0.3], ['run', -1.1], ['work', -0.55], ['stomp', 0.2], ['dance', 0.2], ['shy', 0.3], ['sleep', -0.55], ['dizzy', 0]];
  for (const [i, [act, turn]] of acts.entries()) { still(act, turn, {}); label('4 Pose · ' + act, 3 + Math.floor(i / 4), i % 4); c.drawImage(canvas, (i % 4) * W, (3 + Math.floor(i / 4)) * (H + top) + top, W, H); }
  for (const [i, outfit] of OUTFITS.entries()) { still('idle', -0.35, {}, outfit); label('5 Outfit · ' + outfit, 5 + Math.floor(i / 4), i % 4); c.drawImage(canvas, (i % 4) * W, (5 + Math.floor(i / 4)) * (H + top) + top, W, H); }
  me.dispose();
  // Parts: one flat colour per bone block and surface, in the bind pose.
  const { scene } = await new GLTFLoader().loadAsync(url), r = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(W * 2, H * 2, false);
  scene.traverse(m => { if (m.name.startsWith('Prop_')) m.visible = false; }); const stage = new Scene(), camera = new PerspectiveCamera(18, W / H, 1, 30), sun = new DirectionalLight(0xffffff, 2); sun.position.set(-2, 4, 5); stage.add(scene, sun, new AmbientLight(0xffffff, 1.6)); camera.position.set(0, VIEW / 2 - FEET, VIEW / 2 / Math.tan(Math.PI * 9 / 180));
  scene.traverse(m => { if (!m.isSkinnedMesh) return; if (!['Core', 'Headset', 'Ears', 'Casual'].includes(m.name)) { m.visible = false; return; } m.frustumCulled = false; const g = m.geometry, bones = m.skeleton.bones, tint = g.getAttribute('color'), paint = new Float32Array(tint.count * 3);
    for (let v = 0; v < tint.count; v++) { let best = 0; for (let k = 1; k < 4; k++) if (g.attributes.skinWeight.getComponent(v, k) > g.attributes.skinWeight.getComponent(v, best)) best = k; const bone = bones[g.attributes.skinIndex.getComponent(v, best)].name, a = tint.getW(v);
      const block = a < 0.3 ? /ahoge/.test(bone) ? 'f2b8e0' : /hair/.test(bone) ? '9a86e8' : 'c9bdf6' : a > 0.6 && a < 0.8 ? 'ffc9a8' : /ribbon/.test(bone) ? '35b6f2' : /head/.test(bone) ? '5b6ee0' : /spine|chest/.test(bone) ? 'f07a5a' : /arm|fore/.test(bone) ? 'f5b13d' : /hips/.test(bone) ? '43b581' : /foot/.test(bone) ? 'd9466f' : /leg|shin/.test(bone) ? '3f8f9c' : 'ffffff';
      const n = parseInt(block, 16); paint.set([n >> 16, n >> 8 & 255, n & 255].map(x => (x / 255) ** 2.2), v * 3); }
    g.setAttribute('color', new BufferAttribute(paint, 3)); m.material = new MeshLambertMaterial({ vertexColors: true }); });
  for (const [i, [name, turn]] of views.entries()) { scene.rotation.y = turn; r.render(stage, camera); label('3 Parts, A-pose · ' + name, 2, i); c.drawImage(r.domElement, i * W, 2 * (H + top) + top, W, H); }
  return out.toDataURL();
};`;
await build({ stdin: { contents: page, resolveDir: root }, bundle: true, outfile: path.join(folder, 'page.js'), format: 'iife', logLevel: 'error', plugins: [glb] });
writeFileSync(path.join(folder, 'main.js'), "const { app, BrowserWindow } = require('electron'); app.setPath('userData', __dirname + '/data'); app.whenReady().then(() => new BrowserWindow({ show: false }).loadURL('data:text/html,<title>chibi</title>'));");
writeFileSync(path.join(folder, 'package.json'), '{"name":"chibi-review","main":"main.js"}');
const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [folder], timeout: 30000 });
try {
  const window = await app.firstWindow(); await window.addScriptTag({ path: path.join(folder, 'page.js') });
  const target = path.join(root, 'test/artifacts/chibi-review.png'); writeFileSync(target, Buffer.from((await window.evaluate(() => globalThis.sheet())).split(',')[1], 'base64')); console.log('review sheet: ' + target);
} finally { await app.close(); }
