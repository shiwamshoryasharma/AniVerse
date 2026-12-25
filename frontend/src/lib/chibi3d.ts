import { BackSide, CanvasTexture, Euler, FrontSide, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, SkinnedMesh, SRGBColorSpace, Vector3, WebGLRenderer, type Bone, type BufferGeometry } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import model from '../assets/chibi.glb?url';
import { growHair } from './chibiHair';
import type { Act, Look, Outfit } from './chibiMind';
import { GRIP, pose, type Reach, type V3 } from './chibiPose';

/* Draws the chibi made by scripts/make-chibi.py: cel shading with an ink outline, a painted face, seven outfits and
   their props, limbs that bend to reach what chibiPose asks for, and hair, ribbons and coat tails with real inertia. */

/** The model's corner alpha says what a surface is: hair, cloth, skin or glowing trim. */
const TOON = {
  vertexShader: `attribute vec4 tint; attribute vec2 lay; varying vec4 paint; varying vec2 strand; varying vec3 n, eye; uniform float ink;
#include <common>
#include <skinning_pars_vertex>
void main() {
  paint = tint; strand = lay;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  n = normalize(transformedNormal); eye = -mvPosition.xyz;
  if (ink > 0.) { n = -n; gl_Position.xy += normalize(n.xy + 1e-5) * ink * (tint.a > .6 && tint.a < .8 ? .6 : 1.) * gl_Position.w * min(1., length(n.xy) * 1.6); }
}`,
  fragmentShader: `varying vec4 paint; varying vec2 strand; varying vec3 n, eye; uniform float ink; uniform vec3 mood, first, second;
float hash(float a) { return fract(sin(a * 91.7) * 4375.5); }
/* Fine strand lines and a jagged band of light, drawn from the strand's own coordinates so they stay sharp. */
vec3 comb(vec3 c) {
  float id = floor(strand.x), u = fract(strand.x) * 2., v = 1. - strand.y, soft = fwidth(u) * 1.2; if (u > 1. || v > 5.) return c;
  for (float k = 0.; k < 5.; k++) {
    float at = (k + .5 + (hash(id * 3.1 + k) - .5) * .7) / 5., from = hash(id + k * 7.3) * .5 - .4;
    c = mix(c, c * vec3(.8, .77, .94), smoothstep(.016 + soft, .012, abs(u - at)) * smoothstep(from, from + .12, v) * .85);
  }
  float teeth = abs(fract(u * 4.5 + hash(id)) - .5) * 2., d = v + (teeth - .5) * .07 * (1. + hash(floor(u * 4.5 + hash(id)) + id)), px = fwidth(d);
  float band = smoothstep(.042 + px, .042, abs(d)) + .7 * smoothstep(.009 + px, .009, abs(d - .075));
  c = mix(c, vec3(1.), min(1., band) * smoothstep(.0, .14, u) * smoothstep(1., .86, u) * .95);
  return c * mix(vec3(.92, .9, .98), vec3(1.), smoothstep(.0, .1, u) * smoothstep(1., .9, u));
}
void main() {
  bool hair = paint.a < .3, skin = paint.a > .6 && paint.a < .8, glow = paint.a > .9; vec3 c = paint.rgb;
  if (ink > 0.) { gl_FragColor = vec4(skin ? vec3(.45, .2, .26) : hair ? mix(vec3(.2, .17, .36), c * .35, .3) : vec3(.035, .035, .1), 1.); return; }
  if (glow && max(c.b, max(c.r, c.g)) - min(c.b, min(c.r, c.g)) > .3) c = mix(first, second, smoothstep(.78, .46, c.g)); // each outfit has its own two lights
  if (hair) c = comb(c); vec3 N = normalize(n), E = normalize(eye), L = normalize(vec3(-.42, .72, .62));
  float light = dot(N, L), edge = 1. - max(0., dot(N, E));
  vec3 shade = skin ? vec3(1., .82, .81) : hair ? vec3(.8, .76, .97) : glow ? vec3(.62, .72, .98) : vec3(.62, .6, .8);
  float lit = smoothstep(skin ? -.32 : .02, skin ? -.2 : .12, light); if (skin) lit = min(lit, 1. - .8 * smoothstep(.44, .56, 1. - strand.y));
  c *= mix(shade, vec3(1.), lit); if (hair) c *= mix(vec3(.9, .87, 1.), vec3(1.), smoothstep(-.5, -.38, light));
  
  if (!skin && !hair && !glow) c += vec3(.12, .13, .22) * smoothstep(.86, .92, dot(N, normalize(L + E)));
  c += (skin ? vec3(.06, .03, .03) : vec3(.12, .2, .32)) * smoothstep(.62, .74, edge) * smoothstep(.1, .5, N.x * .7 + N.y * .5);
  gl_FragColor = vec4(skin ? c * mood : c, 1.);
}`,
};
const toon = (ink = 0) => new ShaderMaterial({ ...TOON, side: ink ? BackSide : FrontSide, uniforms: { ink: { value: ink }, mood: { value: new Vector3(1, 1, 1) }, first: { value: new Vector3() }, second: { value: new Vector3() } } });
/** What she wears besides her outfit, its two lights, and whether a hat covers her cowlick. */
const WEAR: Record<Outfit, { with: string[]; first: V3; second: V3; hat?: boolean }> = {
  casual: { with: ['Casual', 'Headset', 'Ears'], first: [0.05, 0.82, 1], second: [0.1, 0.42, 0.98] }, hacker: { with: ['Hacker', 'Headset', 'Ears'], first: [0.2, 1, 0.45], second: [0.05, 0.66, 0.42] },
  mage: { with: ['Mage'], first: [0.35, 0.8, 1], second: [0.38, 0.4, 1] }, sword: { with: ['Sword'], first: [1, 0.36, 0.34], second: [0.86, 0.12, 0.26] }, doctor: { with: ['Doctor'], first: [0.25, 0.86, 0.8], second: [1, 0.45, 0.62] },
  witch: { with: ['Witch'], first: [0.76, 0.5, 1], second: [0.55, 0.2, 0.92], hat: true }, martial: { with: ['Martial'], first: [1, 0.66, 0.2], second: [1, 0.36, 0.16] },
};

type Spring = { bone: Bone; rest: Quaternion; axis: Vector3; length: number; stiff: number; now: Vector3; was: Vector3 };
type Joint = { bone: Bone; rest: Quaternion; space: Quaternion; back: Quaternion; now: Vector3 };
/** A two-bone limb: how long its halves are, and the place, pole and hold it is moving to. */
type Limb = { bones: Bone[]; a: number; b: number; at: Vector3; pole: Vector3; hold: Quaternion; grip: number; firm: number; twist: number };
const REST: V3 = [0, 0, 0], SIDES = ['L', 'R'], POP = 9;

const W = 768, H = 538;
/** Paints eyes, brows, cheeks and mouth. Every value is eased by the caller, so expressions melt into each other. */
function face(c: CanvasRenderingContext2D, f: Look & { t: number }) {
  const ink = '#1c1430'; c.clearRect(0, 0, W, H); c.lineCap = c.lineJoin = 'round';
  const curve = (...p: number[]) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 6) c.bezierCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5]); };
  for (const s of [-1, 1]) {
    c.save(); c.translate(W / 2 + s * 181, 312); c.scale(s * 1.32, 1.06); // +x now points to the outer corner
    const glow = c.createRadialGradient(34, 122, 4, 34, 122, 74); glow.addColorStop(0, `rgba(255,112,128,${0.28 + f.blush * 0.5})`); glow.addColorStop(1, 'rgba(255,112,128,0)');
    c.save(); c.scale(1.25, 1); c.fillStyle = glow; c.fillRect(-60, 40, 190, 170); c.restore();
    if (f.blush > 0.3) { c.strokeStyle = `rgba(225,70,100,${f.blush * 0.7})`; c.lineWidth = 5; for (const x of [18, 40, 62]) curve(x + 6, 108, x + 4, 114, x, 122, x - 3, 130), c.stroke(); }
    const shut = s < 0 ? f.wink : 0, open = Math.max(0, f.open * (1 - shut)), smile = Math.max(f.smile, shut);
    c.strokeStyle = c.fillStyle = ink;
    if (f.eyes === 'spiral') { c.lineWidth = 10; c.beginPath(); for (let a = 0; a < 17; a += 0.2) c.lineTo(Math.cos(a + f.t * 6 * s) * a * 4.4, Math.sin(a + f.t * 6 * s) * a * 4.9 + 6); c.stroke(); }
    else if (open < 0.16) { const k = smile > 0.4 ? -1 : 1; c.lineWidth = 15; curve(-72, 34 - k * 12, -44, 34 + k * 30, 44, 34 + k * 30, 78, 30 - k * 16); c.stroke(); c.lineWidth = 9; curve(70, 28 - k * 10, 84, 24 - k * 8, 92, 16 - k * 6, 98, 8); c.stroke(); }
    else {
      const top = 104 - 206 * open, tilt = f.anger * 74, sad = f.sad * 34, eye = () => curve(-78, 40, -84, top + 20 + tilt - sad * -0.2, -34, top + tilt * 0.7 - sad, 8, top, 56, top + sad * 0.4, 88, top + 48 + sad, 82, 42, 74, 92, 40, 110, 2, 110, -40, 110, -72, 88, -78, 40);
      c.save(); eye(); c.fillStyle = '#fdfbff'; c.fill(); c.clip();
      const gx = f.x * 13 * s, gy = 6 - f.y * 12, size = 1 + f.wide * -0.22; c.save(); c.translate(gx, gy); c.scale(size, size);
      const iris = c.createLinearGradient(0, -100, 0, 104); iris.addColorStop(0, '#0a1147'); iris.addColorStop(0.35, '#153fb8'); iris.addColorStop(0.68, '#1b8df0'); iris.addColorStop(1, '#7df0ff');
      const disc = (rx: number, ry: number, y = 0) => { c.beginPath(); c.ellipse(0, y, rx, ry, 0, 0, 7); };
      c.fillStyle = iris; disc(66, 98); c.fill(); c.save(); c.clip();
      for (let k = 0; k < 44; k++) { const a = k * Math.PI / 22, near = 0.5 + (k * 7 % 5) * 0.05, far = 0.8 + (k * 11 % 4) * 0.05; c.strokeStyle = Math.sin(a) > -0.2 ? 'rgba(190,250,255,.34)' : 'rgba(4,10,60,.3)'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(Math.cos(a) * 66 * near, Math.sin(a) * 98 * near); c.lineTo(Math.cos(a) * 66 * far, Math.sin(a) * 98 * far); c.stroke(); }
      const pool = c.createRadialGradient(0, 70, 4, 0, 62, 62); pool.addColorStop(0, 'rgba(215,255,255,.95)'); pool.addColorStop(1, 'rgba(90,225,255,0)'); c.fillStyle = pool; c.fillRect(-70, 0, 140, 110);
      c.restore(); c.lineWidth = 8; c.strokeStyle = '#0a1450'; disc(66, 98); c.stroke(); c.lineWidth = 3.5; c.strokeStyle = 'rgba(110,225,255,.7)'; c.beginPath(); c.ellipse(0, 0, 58, 89, 0, 0.35, 2.8); c.stroke();
      const core = c.createLinearGradient(0, -50, 0, 34); core.addColorStop(0, '#040829'); core.addColorStop(1, '#122a8c'); c.fillStyle = core; disc(27, 42, -8); c.fill(); c.strokeStyle = 'rgba(80,190,255,.6)'; c.lineWidth = 3; disc(33, 49, -8); c.stroke();
      c.restore();
      c.fillStyle = 'rgba(30,20,90,.28)'; c.beginPath(); c.ellipse(0, top + 4, 104, 34, 0, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.save(); c.scale(s, 1); // highlights sit on the same side of both eyes
      if (f.eyes === 'star') { for (const [x, y, r] of [[-14, -22, 40], [22, 46, 20]]) { c.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, q = k % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.fill(); } }
      else { c.beginPath(); c.ellipse(-22, -42, 23, 29, -0.3, 0, 7); c.fill(); c.beginPath(); c.ellipse(26, 40, 11, 14, 0, 0, 7); c.fill(); c.beginPath(); c.arc(-30, 30, 6, 0, 7); c.arc(38, 14, 4, 0, 7); c.fill(); c.fillStyle = 'rgba(200,240,255,.75)'; c.beginPath(); c.ellipse(-16, 62, 13, 7, 0.5, 0, 7); c.fill(); }
      if (f.sad > 0.45) { c.fillStyle = 'rgba(190,240,255,.85)'; c.beginPath(); c.ellipse(0, 100, 62, 20 + Math.sin(f.t * 9) * 4, 0, 0, 7); c.fill(); }
      c.restore(); c.restore();
      c.fillStyle = c.strokeStyle = ink; // upper lashes: a tapered stroke with two outer flicks
      c.beginPath(); c.moveTo(-84, 34 + tilt * 0.5); c.bezierCurveTo(-88, top + 6 + tilt, -38, top - 20 + tilt * 0.7 - sad, 8, top - 21); c.bezierCurveTo(58, top - 21 + sad * 0.4, 92, top + 30 + sad, 118, top + 34 + sad); c.bezierCurveTo(106, top + 48 + sad, 100, top + 50 + sad, 92, top + 52 + sad); c.bezierCurveTo(108, top + 62 + sad, 112, top + 64 + sad, 120, top + 66 + sad); c.bezierCurveTo(100, top + 80 + sad, 92, top + 78 + sad, 85, top + 74 + sad); c.bezierCurveTo(72, top + 26 + sad, 46, top + 13 + sad * 0.4, 8, top + 13); c.bezierCurveTo(-32, top + 13 + tilt * 0.7 - sad, -70, top + 32 + tilt, -84, 34 + tilt * 0.5); c.fill();
      for (const [x, y, dx, dy] of [[56, -10, 22, -24], [84, 14, 27, -15], [22, -18, 9, -20]]) { c.beginPath(); c.moveTo(x - 9, top + y + 6 + sad); c.quadraticCurveTo(x + dx * 0.3, top + y + sad, x + dx, top + y + dy + sad); c.quadraticCurveTo(x + dx * 0.7, top + y + 4 + sad, x + 9, top + y + 12 + sad); c.fill(); }
      c.lineWidth = 6; curve(34, 109, 58, 103, 74, 84, 80, 60); c.stroke(); c.strokeStyle = 'rgba(60,34,70,.8)'; c.lineWidth = 3.4; for (const [x, y] of [[50, 104], [65, 94], [76, 78]]) curve(x, y, x + 5, y + 5, x + 9, y + 9, x + 15, y + 10), c.stroke();
      c.strokeStyle = 'rgba(190,80,100,.7)'; c.lineWidth = 5; curve(-60, 92, -36, 108, -8, 112, 20, 111); c.stroke(); c.strokeStyle = ink;
      if (open > 0.7) { c.strokeStyle = 'rgba(120,60,90,.55)'; c.lineWidth = 5; curve(-46, top - 26 + tilt * 0.6, -14, top - 42, 34, top - 40, 66, top - 16); c.stroke(); }
    }
    c.fillStyle = 'rgba(126,106,168,.95)'; const brow = -150 - f.wide * 22 + f.anger * 26, inner = brow + f.anger * 40 - f.sad * 34, outer = brow + 10 - f.anger * 14 + f.sad * 22; // brows
    c.beginPath(); c.moveTo(-54, inner + 7); c.bezierCurveTo(-54, inner - 7, -20, brow - 18, 20, brow - 18); c.bezierCurveTo(44, brow - 16, 58, outer - 8, 72, outer + 4); c.bezierCurveTo(50, outer - 1, 34, brow - 6, 18, brow - 6); c.bezierCurveTo(-14, brow - 5, -34, inner + 5, -54, inner + 7); c.fill();
    c.restore();
  }
  c.save(); c.translate(W / 2, 478); c.scale(1.1, 0.8); // mouth
  c.fillStyle = 'rgba(205,104,108,.75)'; c.beginPath(); c.moveTo(-8, -62); c.quadraticCurveTo(0, -55, 9, -63); c.quadraticCurveTo(1, -59, -8, -62); c.fill(); c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.ellipse(-2, -76, 4, 6, 0.2, 0, 7); c.fill(); // nose
  const wide = 30 + Math.max(0, f.mouth) * 26, gape = f.gape * 72, bow = f.mouth * 22; c.strokeStyle = '#4a1a2c';
  if (gape > 6) {
    c.beginPath(); c.moveTo(-wide, -bow * 0.5); c.quadraticCurveTo(0, bow * 0.35, wide, -bow * 0.5); c.bezierCurveTo(wide + 2, gape * 0.8, wide * 0.5, gape, 0, gape); c.bezierCurveTo(-wide * 0.5, gape, -wide - 2, gape * 0.8, -wide, -bow * 0.5); c.closePath();
    c.lineWidth = 12; c.stroke(); c.fillStyle = '#9c2740'; c.fill(); c.save(); c.clip(); c.fillStyle = '#ff8f95'; c.beginPath(); c.ellipse(0, gape, wide * 0.8, gape * 0.52, 0, 0, 7); c.fill(); c.fillStyle = 'rgba(255,205,210,.8)'; c.beginPath(); c.ellipse(-wide * 0.2, gape * 0.74, wide * 0.24, gape * 0.09, 0, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.roundRect(-wide * 0.82, -20, wide * 1.64, 20 + gape * (f.anger > 0.5 ? 0.3 : 0.17), 7); c.fill(); c.restore();
  } else { c.lineWidth = 8; if (f.mouth < -0.55) curve(-34, 8, -22, -12, -10, -12, 0, 4, 10, 18, 22, 14, 34, -4); else curve(-wide, -bow * 0.6, -wide * 0.4, bow, wide * 0.4, bow, wide, -bow * 0.6); c.stroke(); c.strokeStyle = 'rgba(214,110,116,.55)'; c.lineWidth = 5; curve(-11, 25 + bow * 0.4, -4, 29 + bow * 0.4, 4, 29 + bow * 0.4, 11, 25 + bow * 0.4); c.stroke(); }
  c.restore();
}

export interface Frame { act: Act; time: number; dt: number; turn: number; spin: number; squash: number; moved: [number, number]; walked: number; speed: number; outfit: Outfit; look: Look; still?: boolean }
/** World units covered by the canvas height, and where her feet stand above its lower edge. */
export const VIEW = 4.61, FEET = 0.34;
const MIDDLE = 1.6;

export async function chibi(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  const { scene: rig } = await new GLTFLoader().loadAsync(model);
  const scene = new Scene(), root = new Group(), camera = new PerspectiveCamera(18, canvas.width / canvas.height, 1, 30);
  camera.position.set(0, VIEW / 2 - FEET, VIEW / 2 / Math.tan(Math.PI * 9 / 180)); scene.add(root); root.add(rig); rig.updateMatrixWorld(true);
  const skins: SkinnedMesh[] = [], fill = toon(), line = toon(0.0065); rig.traverse(item => { if (item instanceof SkinnedMesh) skins.push(item); });
  const body = skins.find(item => item.name === 'Core')!, sheet = skins.find(item => item.name === 'Face')!;
  const worn: Record<string, SkinnedMesh[]> = {};
  for (const skin of skins) {
    skin.frustumCulled = false; if (skin === sheet) continue;
    const shape = skin.geometry; shape.setAttribute('tint', shape.getAttribute('color')); shape.setAttribute('lay', shape.getAttribute('uv')); skin.material = fill;
    const outline = new SkinnedMesh(shape, line); outline.bind(skin.skeleton, skin.bindMatrix); outline.frustumCulled = false; skin.parent!.add(outline); worn[skin.name] = [skin, outline];
  }
  let guides = ''; rig.traverse(item => { guides ||= item.userData.guides ?? ''; });
  const locks = growHair(JSON.parse(guides), body.skeleton, body.bindMatrix); body.parent!.add(...locks.hair);
  const paper = document.createElement('canvas'); paper.width = W; paper.height = H;
  const ink = paper.getContext('2d', { willReadFrequently: true })!, texture = new CanvasTexture(paper); texture.colorSpace = SRGBColorSpace; texture.flipY = false; texture.anisotropy = 4;
  sheet.material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

  /** Every prop is built once and shown as often as a pose asks for it. */
  const shapes: Record<string, BufferGeometry> = {}, stock: Record<string, { items: Group[]; size: number }> = {};
  for (const item of [...rig.children, ...rig.children.flatMap(child => child.children)]) if (item instanceof Mesh && item.name.startsWith('Prop_')) { const shape = item.geometry; shape.setAttribute('tint', shape.getAttribute('color')); shape.setAttribute('lay', shape.getAttribute('uv')); shapes[item.name.slice(5)] = shape; item.visible = false; }
  function thing(name: string, index: number) {
    const shelf = stock[name] ??= { items: [], size: 0 };
    while (shelf.items.length <= index) { const made = new Group(); made.add(new Mesh(shapes[name], fill), new Mesh(shapes[name], line)); for (const part of made.children) part.frustumCulled = false; made.matrixAutoUpdate = false; root.add(made); shelf.items.push(made); }
    return shelf.items[index];
  }

  const joints: Record<string, Joint> = {}, springs: Spring[] = [];
  const all = Object.fromEntries(body.skeleton.bones.map(bone => [bone.name, bone]));
  for (const bone of body.skeleton.bones) {
    const space = bone.parent!.getWorldQuaternion(new Quaternion()), loose = /^(hair|ribbon|ahoge|coat)/.exec(bone.name)?.[1];
    if (!loose) { joints[bone.name] = { bone, rest: bone.quaternion.clone(), space, back: space.clone().invert(), now: new Vector3() }; continue; }
    const next = bone.children[0], reach = next ? next.position.clone() : new Vector3(0, loose === 'hair' ? 0.26 : loose === 'coat' ? 0.4 : 0.29, 0);
    const end = bone.localToWorld(reach.clone());
    springs.push({ bone, rest: bone.quaternion.clone(), axis: reach.clone().normalize(), length: reach.length(), stiff: loose === 'hair' ? 0.05 : loose === 'ahoge' ? 0.3 : loose === 'coat' ? 0.07 : 0.11, now: end.clone(), was: end.clone() });
  }
  const hips = all.hips, high = hips.position.clone(), upright = new Quaternion(), a = new Vector3(), b = new Vector3(), q = new Quaternion(), r = new Quaternion(), e = new Euler();
  const shown: Look = { x: 0, y: 0, open: 1, smile: 0, anger: 0, sad: 0, blush: 0, wide: 0, mouth: 0.6, gape: 0, wink: 0, eyes: 'normal' };
  const born = Object.fromEntries(body.skeleton.bones.map(bone => [bone.name, { at: bone.getWorldPosition(new Vector3()), way: bone.getWorldQuaternion(new Quaternion()), undo: bone.matrixWorld.clone().invert() }]));
  const limb = (names: string[]): Limb => { const [top, mid, end] = names.map(name => born[name].at); return { bones: names.map(name => all[name]), a: top.distanceTo(mid), b: mid.distanceTo(end), at: end.clone(), pole: new Vector3(0, 0, 1), hold: new Quaternion(), grip: 0, firm: 0, twist: 0 }; };
  const arms = SIDES.map(s => limb(['arm' + s, 'fore' + s, 'hand' + s])), legs = SIDES.map(s => limb(['leg' + s, 'shin' + s, 'foot' + s]));
  /** The hand at rest: where its fingers point, where its palm faces, and the axis each finger folds about. */
  const palms = SIDES.map((_, side) => { const x = side ? -1 : 1, aim = new Vector3(0.555 * x, -0.515, 0.02).normalize(), wide = new Vector3(-0.68 * x, -0.73, 0.05).normalize(), palm = new Vector3(0, 0, -1), thumb = aim.clone().multiplyScalar(0.084).addScaledVector(wide, 0.07).normalize(); return { aim, palm, fold: aim.clone().cross(palm).normalize(), oppose: thumb.cross(palm.clone().multiplyScalar(0.8).addScaledVector(wide, -0.6)).normalize() }; });
  const frame3 = (x: Vector3, y: Vector3, into: Matrix4) => { const X = x.clone().normalize(), Z = X.clone().cross(y).normalize(); return into.makeBasis(X, Z.clone().cross(X), Z); };
  const wrists = palms.map((p, side) => new Quaternion().setFromRotationMatrix(frame3(p.aim, p.palm, new Matrix4())).invert().multiply(born['hand' + SIDES[side]].way));
  const curls = SIDES.map(() => [0, 0, 0, 0, 0]), hipAt = new Vector3(), m = new Matrix4(), n = new Matrix4(), c = new Vector3(), d = new Vector3(), u = new Quaternion(), w = new Quaternion();
  let settle = 1, doing: Act = 'idle', dressed: Outfit | '' = '', width = 0, height = 0, drawn = '';
  hips.parent!.getWorldQuaternion(upright).invert();

  /** Turns a bone by a rotation given in body space. */
  const twirl = (bone: Bone, by: Quaternion) => { const parent = bone.parent!.getWorldQuaternion(w); bone.quaternion.premultiply(parent.clone().invert().multiply(by).multiply(parent)); bone.updateMatrixWorld(true); };
  const place = (bone: Bone, into: Vector3) => into.setFromMatrixPosition(bone.matrixWorld);
  /** Inverse kinematics: bends elbow or knee so the limb's end reaches its goal, then turns the hand or foot to its hold. */
  function stretch(part: Limb, goal: Reach | null, ease: number, hold: Quaternion | null, free: number) {
    const [top, mid, end] = part.bones, from = part.grip < 0.02;
    if (goal) { if (from) part.at.copy(place(end, a)); part.at.lerp(a.fromArray(goal.at), from ? 1 : ease); part.pole.lerp(a.fromArray(goal.pole).normalize(), from ? 1 : ease); }
    if (hold) part.hold.slerp(hold, part.firm < 0.02 ? 1 : ease);
    part.grip += ((goal ? goal.pull ?? 1 : 0) - part.grip) * ease; part.firm += ((hold ? 1 : 0) - part.firm) * ease; part.twist += (free - part.twist) * ease;
    if (part.grip > 0.01) {
      const base = place(top, new Vector3()), knee = place(mid, new Vector3()), tail = place(end, new Vector3()), aim = tail.clone().lerp(part.at, part.grip).sub(base), far = Math.min(part.a + part.b - 0.004, Math.max(Math.abs(part.a - part.b) + 0.02, aim.length())); aim.normalize();
      const out = knee.clone().sub(base).normalize().lerp(part.pole, part.grip); out.addScaledVector(aim, -out.dot(aim)).normalize();
      const cos = Math.min(1, Math.max(-1, (part.a * part.a + far * far - part.b * part.b) / (2 * part.a * far))), bend = aim.clone().multiplyScalar(part.a * cos).addScaledVector(out, part.a * Math.sqrt(1 - cos * cos));
      twirl(top, u.setFromUnitVectors(knee.sub(base).normalize(), bend.clone().normalize()));
      place(mid, knee); place(end, tail); twirl(mid, u.setFromUnitVectors(tail.sub(knee).normalize(), aim.multiplyScalar(far).sub(bend).normalize()));
    }
    const axis = place(end, c).sub(place(mid, d)).normalize();
    if (part.twist) { twirl(mid, u.setFromAxisAngle(axis, part.twist * 0.5 * (1 - part.firm))); twirl(end, u.setFromAxisAngle(axis, part.twist * 0.5 * (1 - part.firm))); }
    if (part.firm < 0.01) return;
    const by = part.hold.clone().multiply(end.getWorldQuaternion(q).invert()), roll = axis.dot(d.set(by.x, by.y, by.z)), length = Math.hypot(roll, by.w) || 1; // the forearm shares the hand's roll
    if (part.bones[1].name.startsWith('fore')) twirl(mid, u.set(0, 0, 0, 1).slerp(r.set(axis.x * roll / length, axis.y * roll / length, axis.z * roll / length, by.w / length), part.firm * 0.5));
    twirl(end, u.set(0, 0, 0, 1).slerp(by.copy(part.hold).multiply(end.getWorldQuaternion(q).invert()), part.firm));
  }

  function sway({ moved, dt }: Frame) {
    const step = Math.min(2, dt * 60);
    for (const s of springs) {
      s.bone.quaternion.copy(s.rest); s.bone.updateWorldMatrix(false, false);
      const base = a.setFromMatrixPosition(s.bone.matrixWorld), aim = b.copy(s.axis).applyQuaternion(s.bone.getWorldQuaternion(q));
      const x = s.now.x, y = s.now.y, z = s.now.z, drag = 0.9 ** step;
      s.now.set(x - moved[0] + (x - s.was.x) * drag, y - moved[1] + (y - s.was.y) * drag, z + (z - s.was.z) * drag); s.was.set(x - moved[0], y - moved[1], z);
      s.now.addScaledVector(aim, s.stiff * s.length * step).y -= 0.0016 * step;
      if (s.now.y < 0.05 && s.bone.name.startsWith('coat')) s.now.y = 0.05; // tails lie on the floor when she sits
      s.now.sub(base).setLength(s.length); // keep the strand's length, then turn the bone towards it
      if (s.now.dot(aim) < s.length * -0.2) s.now.addScaledVector(aim, s.length).setLength(s.length);
      r.setFromUnitVectors(aim, b.copy(s.now).normalize()); s.now.add(base);
      const parent = s.bone.parent!.getWorldQuaternion(new Quaternion());
      s.bone.quaternion.copy(parent.clone().invert().multiply(r).multiply(parent)).multiply(s.rest); s.bone.updateWorldMatrix(false, false);
    }
  }

  return {
    resize(w: number, h: number, ratio: number) { if (w === width && h === height) return; [width, height] = [w, h]; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); locks.focus(2 * Math.tan(Math.PI * 9 / 180) / h / ratio); },
    render(frame: Frame) {
      const { act, time, dt, look, still, outfit } = frame; if (act !== doing) { doing = act; settle = 0; } settle += dt;
      const rate = 9 + 21 * Math.min(1, settle / 0.45), ease = still ? 1 : 1 - Math.exp(-dt * rate), calm = still ? 1 : 1 - Math.exp(-dt * 13), next = pose(act, { time: still ? 0.4 : time, walked: frame.walked, speed: frame.speed, look: shown });
      if (outfit !== dressed) { dressed = outfit; const wear = WEAR[outfit]; for (const [name, parts] of Object.entries(worn)) for (const part of parts) part.visible = name === 'Core' || wear.with.includes(name); for (const paint of [fill, line]) { paint.uniforms.first.value.fromArray(wear.first); paint.uniforms.second.value.fromArray(wear.second); } }
      for (const key of Object.keys(shown) as (keyof Look)[]) if (key === 'eyes') shown.eyes = look.eyes; else shown[key] += (look[key] - shown[key]) * (key === 'open' ? Math.min(1, calm * 2.4) : calm);
      root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.set(1, 1, 1);
      hipAt.lerp(a.set(0, next.rise, next.push), ease); hips.position.copy(high).add(a.copy(hipAt).applyQuaternion(upright));
      for (const [name, joint] of Object.entries(joints)) {
        joint.now.lerp(a.fromArray(next.turn[name] ?? REST), ease); q.setFromEuler(e.set(joint.now.x, joint.now.y, joint.now.z));
        joint.bone.quaternion.copy(joint.back).multiply(q).multiply(joint.space).multiply(joint.rest);
      }
      for (const side of [0, 1]) next.curl[side].forEach((bend, k) => { // two joints per finger, the thumb across the palm
        const now = curls[side][k] += (bend - curls[side][k]) * ease, { fold, oppose } = palms[side];
        for (const part of [0, 1]) { const joint = joints[`finger${SIDES[side]}${k}${part}`]; q.setFromAxisAngle(k === 4 ? oppose : fold, now * (k === 4 ? 0.75 : part ? 1.55 : 1.35)); joint.bone.quaternion.copy(joint.back).multiply(q).multiply(joint.space).multiply(joint.rest); }
      });
      all.ahoge0.scale.setScalar(WEAR[outfit].hat ? 0.01 : 1); root.updateMatrixWorld(true);
      for (const side of [0, 1]) {
        const hand = next.hands[side], foot = next.feet[side], x = side ? -1 : 1;
        stretch(arms[side], hand, ease, hand?.aim && hand.palm ? new Quaternion().setFromRotationMatrix(frame3(a.fromArray(hand.aim), b.fromArray(hand.palm), m)).multiply(wrists[side]) : null, next.twist[side] * x);
        stretch(legs[side], foot, ease, foot ? new Quaternion().setFromEuler(e.set(foot.pitch ?? 0, foot.yaw ?? 0, 0, 'YXZ')).multiply(born['foot' + SIDES[side]].way) : null, 0);
      }
      const used: Record<string, number> = {};
      for (const { name, at = REST, turn = REST, hand, bone, size = 1 } of next.props) {
        const index = used[name] = (used[name] ?? -1) + 1, item = thing(name, index), shelf = stock[name]; if (!index) shelf.size = Math.min(1, shelf.size + dt * POP);
        const pop = shelf.size * size * (1 + Math.sin(shelf.size * Math.PI) * 0.18); m.compose(a.fromArray(at), q.setFromEuler(e.set(...turn)), b.setScalar(Math.max(0.001, pop)));
        if (hand !== undefined) { const end = arms[hand].bones[2]; c.copy(palms[hand].aim).applyQuaternion(end.getWorldQuaternion(u).multiply(born[end.name].way.clone().invert())); m.elements[12] += c.x * GRIP; m.elements[13] += c.y * GRIP; m.elements[14] += c.z * GRIP; place(end, c); m.elements[12] += c.x; m.elements[13] += c.y; m.elements[14] += c.z; }
        if (bone) m.premultiply(n.multiplyMatrices(all[bone].matrixWorld, born[bone].undo));
        item.matrix.copy(m); item.visible = pop > 0.02;
      }
      for (const [name, shelf] of Object.entries(stock)) { if (!(name in used)) shelf.size = 0; shelf.items.forEach((item, index) => { if (index > (used[name] ?? -1)) item.visible = false; }); }
      root.rotation.set(0, frame.turn, frame.spin, 'ZYX'); root.scale.set(1 - frame.squash * 0.5, 1 + frame.squash, 1 - frame.squash * 0.5); root.position.set(Math.sin(frame.spin) * MIDDLE, MIDDLE * (1 - Math.cos(frame.spin)), 0); // she tumbles about her middle, not her feet
      root.updateMatrixWorld(true); if (!still) sway(frame);
      fill.uniforms.mood.value.set(1, 1 - shown.anger * 0.1, 1 - shown.anger * 0.11);
      const now = { ...shown, t: shown.eyes === 'spiral' || shown.sad > 0.45 ? time : 0 }, sketch = Object.values(now).map(value => typeof value === 'number' ? value.toFixed(2) : value).join();
      if (sketch !== drawn) { drawn = sketch; face(ink, now); texture.needsUpdate = true; }
      renderer.render(scene, camera);
    },
    dispose() { locks.dispose(); for (const shape of [...skins.map(skin => skin.geometry), ...Object.values(shapes)]) shape.dispose(); texture.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
  };
}
