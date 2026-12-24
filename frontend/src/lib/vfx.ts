/**
 * Anime-style interaction VFX: one pointer-transparent canvas on top of the app, effects drawn in
 * code (speed wedges, smoke puffs, shock rings, sparkles and manga sound-effect lettering).
 *
 * The idea, the effect vocabulary and the katakana lettering come from "Sakuga VFX" by finktheartist
 * (MIT, https://github.com/finktheartist/sakuga-vfx). This is a small original implementation for
 * AniVerse's own controls; it does not bundle that project's files. See docs/THIRD-PARTY.md.
 *
 * Effects never run for reduced motion, and the canvas ignores the pointer.
 */
type Effect = (ctx: CanvasRenderingContext2D, t: number) => boolean; // returns false when finished

const effects: { born: number; life: number; draw: Effect }[] = [];
let canvas: HTMLCanvasElement | null = null;
let context: CanvasRenderingContext2D | null = null;
let raf = 0;
let idle = 0;
let fit: (() => void) | null = null;

let systemMotion: MediaQueryList | undefined;
const reduced = () => document.documentElement.dataset.motion === 'reduce' || (systemMotion ??= matchMedia('(prefers-reduced-motion: reduce)')).matches;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const tokens = () => {
  const style = getComputedStyle(document.documentElement);
  return { accent: style.getPropertyValue('--accent').trim() || '#ff7a1a', soft: style.getPropertyValue('--accent-2').trim() || '#ffd7b0' };
};

function layer() {
  if (canvas) return context;
  canvas = document.createElement('canvas');
  context = canvas.getContext('2d');
  if (!context) { canvas = null; return null; }
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '2147483000' });
  document.body.append(canvas);
  // The backing store stays under one million pixels on high-resolution displays.
  fit = () => {
    const { innerWidth, innerHeight } = window;
    const ratio = Math.min(1.5, window.devicePixelRatio || 1, Math.sqrt(1_000_000 / (innerWidth * innerHeight)));
    canvas!.width = Math.floor(innerWidth * ratio);
    canvas!.height = Math.floor(innerHeight * ratio);
    context!.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  fit();
  window.addEventListener('resize', fit);
  return context;
}

/** Free the full-window canvas shortly after the last effect, so it holds no memory while idle. */
function release() {
  if (effects.length || !canvas) return;
  if (fit) window.removeEventListener('resize', fit);
  canvas.width = canvas.height = 0;
  canvas.remove();
  canvas = null;
  context = null;
  fit = null;
}

function clearEffects() {
  cancelAnimationFrame(raf);
  window.clearTimeout(idle);
  raf = 0;
  effects.length = 0;
  release();
}

function frame(now: number) {
  if (document.hidden || reduced()) { clearEffects(); return; }
  const context = layer();
  if (!context) { clearEffects(); return; }
  context.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (let index = effects.length - 1; index >= 0; index--) {
    const effect = effects[index];
    const progress = (now - effect.born) / effect.life;
    context.save();
    const alive = progress < 1 && effect.draw(context, Math.max(0, progress));
    context.restore();
    if (!alive) effects.splice(index, 1);
  }
  raf = effects.length ? requestAnimationFrame(frame) : 0;
  if (!effects.length) {
    window.clearTimeout(idle);
    idle = window.setTimeout(release, 180);
  }
}

function add(life: number, draw: Effect) {
  if (document.hidden || reduced() || effects.length >= 12) return;
  window.clearTimeout(idle);
  effects.push({ born: performance.now(), life, draw });
  if (!raf) raf = requestAnimationFrame(frame);
}

/** Radial wedges: the "impact burst" behind a confirmed press. */
export function burst(x: number, y: number, color: string, size = 1) {
  const count = 9 + Math.round(size * 3);
  const jitter = Array.from({ length: count }, () => 0.75 + Math.random() * 0.5);
  const spin = Math.random() * Math.PI;
  add(460, (ctx, t) => {
    const e = easeOut(t);
    ctx.translate(x, y);
    ctx.globalAlpha = (1 - t) ** 1.4;
    ctx.fillStyle = color;
    for (let index = 0; index < count; index++) {
      const angle = spin + (index / count) * Math.PI * 2;
      const inner = (8 + 18 * e) * size;
      const outer = (22 + 54 * e) * size * jitter[index];
      const half = 0.1 * (1 - t * 0.6);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle - half) * inner, Math.sin(angle - half) * inner);
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.lineTo(Math.cos(angle + half) * inner, Math.sin(angle + half) * inner);
      ctx.closePath();
      ctx.fill();
    }
    return true;
  });
}

/** Rolling smoke puffs that drift outward and thin out. */
export function puffs(x: number, y: number, color: string, size = 1) {
  const puff = Array.from({ length: 5 }, (_, index) => ({
    angle: (index / 5) * Math.PI * 2 + Math.random() * 0.8, radius: (7 + Math.random() * 6) * size, reach: (26 + Math.random() * 20) * size,
  }));
  add(620, (ctx, t) => {
    const e = easeOut(t);
    ctx.translate(x, y);
    for (const p of puff) {
      ctx.globalAlpha = 0.55 * (1 - t);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(Math.cos(p.angle) * p.reach * e, Math.sin(p.angle) * p.reach * e - 6 * e, p.radius * (0.7 + 0.9 * e), 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  });
}

/** An expanding shock ring. */
export function ring(x: number, y: number, color: string, size = 1) {
  add(420, (ctx, t) => {
    ctx.globalAlpha = (1 - t) * 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.5, 4 * (1 - t));
    ctx.beginPath();
    ctx.arc(x, y, (6 + 46 * easeOut(t)) * size, 0, Math.PI * 2);
    ctx.stroke();
    return true;
  });
}

function star(ctx: CanvasRenderingContext2D, radius: number) {
  ctx.beginPath();
  for (let index = 0; index < 8; index++) {
    const r = index % 2 ? radius * 0.28 : radius;
    const angle = (index / 8) * Math.PI * 2 - Math.PI / 2;
    ctx[index ? 'lineTo' : 'moveTo'](Math.cos(angle) * r, Math.sin(angle) * r);
  }
  ctx.closePath();
  ctx.fill();
}

/** Four-point sparkles that fly out and twinkle. */
export function sparkles(x: number, y: number, color: string) {
  const bits = Array.from({ length: 6 }, (_, index) => ({
    angle: (index / 6) * Math.PI * 2 + Math.random(), reach: 24 + Math.random() * 30, radius: 4 + Math.random() * 5,
  }));
  add(700, (ctx, t) => {
    const e = easeOut(t);
    for (const bit of bits) {
      ctx.save();
      ctx.translate(x + Math.cos(bit.angle) * bit.reach * e, y + Math.sin(bit.angle) * bit.reach * e);
      ctx.rotate(t * 2);
      ctx.globalAlpha = Math.sin(Math.PI * t);
      ctx.fillStyle = color;
      star(ctx, bit.radius * (1 - t * 0.4));
      ctx.restore();
    }
    return true;
  });
}

/** Manga sound-effect lettering that slams in, shakes and drifts off. */
export function sfx(x: number, y: number, text: string, color: string) {
  const tilt = (Math.random() - 0.5) * 0.35;
  add(640, (ctx, t) => {
    const pop = t < 0.18 ? 1.5 - 0.5 * (t / 0.18) : 1;
    ctx.translate(x + (t < 0.35 ? Math.sin(t * 90) * 2 : 0), y - 28 - 20 * easeOut(t));
    ctx.rotate(tilt);
    ctx.scale(pop, pop);
    ctx.globalAlpha = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
    ctx.font = '900 26px "Yu Gothic UI", "Meiryo", "Segoe UI Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#0b0b12';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    return true;
  });
}

const WORDS = ['ドン!', 'カチッ', 'ポン', 'ズザッ', 'パッ'];
const target = (event: Event) => (event.target instanceof Element ? event.target : null);

function slash(x: number, y: number, color: string) {
  add(340, (ctx, t) => {
    ctx.translate(x, y);
    ctx.rotate(-0.35);
    ctx.globalAlpha = Math.sin(t * Math.PI) * 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * (1 - t);
    const spread = 24 + easeOut(t) * 40;
    ctx.beginPath();
    ctx.moveTo(-spread, 10);
    ctx.quadraticCurveTo(-spread / 2, -20, spread, -8);
    ctx.stroke();
    return true;
  });
}

/** Sakura petals that burst upward and flutter down. */
export function bloom(x: number, y: number, color: string) {
  const petals = Array.from({ length: 14 }, () => ({ angle: Math.random() * Math.PI * 2, reach: 30 + Math.random() * 60, radius: 4 + Math.random() * 4, spin: (Math.random() - 0.5) * 9 }));
  add(1100, (ctx, t) => {
    const e = easeOut(t);
    ctx.fillStyle = color;
    ctx.globalAlpha = Math.min(1, (1 - t) * 1.8);
    for (const petal of petals) {
      ctx.save();
      ctx.translate(x + Math.cos(petal.angle) * petal.reach * e + Math.sin(t * 7 + petal.spin) * 6, y + Math.sin(petal.angle) * petal.reach * e * 0.8 - 26 * e + 90 * t * t);
      ctx.rotate(petal.angle + petal.spin * t);
      ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(t * 8 + petal.spin)));
      ctx.beginPath();
      ctx.moveTo(0, -petal.radius);
      ctx.bezierCurveTo(petal.radius, -petal.radius * 0.6, petal.radius * 0.6, petal.radius * 0.8, 0, petal.radius);
      ctx.bezierCurveTo(-petal.radius * 0.6, petal.radius * 0.8, -petal.radius, -petal.radius * 0.6, 0, -petal.radius);
      ctx.fill();
      ctx.restore();
    }
    return true;
  });
}

/** Manga focus lines closing in from the window edges, for the big "watch" moments. */
export function focusLines(x: number, y: number, color: string) {
  const lines = Array.from({ length: 46 }, (_, index) => ({ angle: (index / 46) * Math.PI * 2 + Math.random() * 0.1, width: 0.006 + Math.random() * 0.018, start: 0.42 + Math.random() * 0.3 }));
  const reach = Math.hypot(window.innerWidth, window.innerHeight);
  add(420, (ctx, t) => {
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.globalAlpha = Math.sin(t * Math.PI) * 0.5;
    ctx.beginPath();
    for (const { angle, width, start } of lines) {
      const inner = reach * start * (1 - 0.35 * easeOut(t));
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle - width) * reach, Math.sin(angle - width) * reach);
      ctx.lineTo(Math.cos(angle + width) * reach, Math.sin(angle + width) * reach);
    }
    ctx.fill();
    return true;
  });
}

let tilted: HTMLElement | null = null;
/** 3D depth style: the card under the pointer leans toward it and its highlight follows. */
function tilt(event: PointerEvent) {
  const card = document.documentElement.dataset.uiStyle === 'depth' && !reduced() ? target(event)?.closest<HTMLElement>('.mcard, .hero') ?? null : null;
  if (tilted && tilted !== card) for (const name of ['--tx', '--ty']) tilted.style.removeProperty(name);
  tilted = card;
  if (!card) return;
  const box = card.getBoundingClientRect();
  card.style.setProperty('--tx', ((event.clientX - box.left) / box.width - 0.5).toFixed(3));
  card.style.setProperty('--ty', ((event.clientY - box.top) / box.height - 0.5).toFixed(3));
}

function react(event: MouseEvent) {
  if (document.hidden || reduced()) return;
  const el = target(event);
  const hit = el?.closest<HTMLElement>('.btn, .cta, .start-tile, .page-tab, .rail-item, .settings-nav button, .chip, .switch, .seg button, .tab, .gpu-tab, .ep-cell, .theme-style, .av2-theme-option, .icon-btn');
  if (!hit || hit.matches(':disabled, [aria-disabled="true"]') || hit.closest('.player, .player-menu')) return;
  const { accent, soft } = tokens();
  const rect = hit.getBoundingClientRect();
  const x = event.clientX || rect.left + rect.width / 2;
  const y = event.clientY || rect.top + rect.height / 2;
  if (hit.matches('.cta')) {
    focusLines(x, y, soft);
    burst(x, y, accent, 1.3);
    sfx(x, y, 'いくぞ!', soft);
  } else if (hit.matches('.chip.tag, .start-tile')) {
    bloom(x, y, soft);
  } else if (hit.matches('.btn.primary, .theme-style, .av2-theme-option')) {
    burst(x, y, accent, 1.15);
    puffs(x, y, soft);
    slash(x, y, soft);
    sfx(x, y, WORDS[0], soft);
  } else if (hit.matches('.btn')) {
    burst(x, y, accent, 0.75);
    ring(x, y, soft, 0.8);
  } else if (hit.matches('.rail-item, .settings-nav button, .tab, .gpu-tab')) {
    burst(x, y, accent, 0.7);
    sfx(x, y, WORDS[1], soft);
  } else if (hit.matches('.switch')) {
    ring(x, y, accent, 0.9);
    sfx(x, y, WORDS[2], soft);
  } else {
    sparkles(x, y, soft);
  }
  // Seasonal accents: icy glints in the Holiday theme, a small firework in the New Year theme.
  const season = document.documentElement.dataset.seasonalTheme;
  if (season === 'holiday') sparkles(x, y, '#dff4ff');
  else if (season === 'new-year' && hit.matches('.btn.primary, .theme-style')) ring(x, y - 6, '#ffd680', 1.4);
}

let started = false;
/** Start delegated click effects once. Safe to call repeatedly. */
export function startVfx() {
  if (started || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
  started = true;
  document.addEventListener('click', react, { capture: true, passive: true });
  document.addEventListener('pointermove', tilt, { passive: true });
  // Lets premium.css pause the animated backdrop while the window is hidden.
  const sync = () => {
    document.documentElement.dataset.windowHidden = String(document.hidden);
    if (document.hidden) clearEffects();
  };
  document.addEventListener('visibilitychange', sync);
  sync();
}

/* ---------------------------------------------------------------- seasonal scenes */
/* One extra low-resolution canvas (<=0.7 MP, 30 fps, freed when the theme is off). Holiday: falling snow that
   settles into a capped drift along the bottom edge (card and button snow caps are CSS, premium.css, so they move
   and stack with their elements). New Year: fireworks, firecracker strings, lightning and drifting petals.
   Hidden on video pages and over dialogs; reduced motion draws a still drift only. */
type Scene = 'holiday' | 'new-year';
type Ledge = { x: number; y: number; w: number; cap: number; pile: Float32Array };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; age: number; color: string };

const floor = new Float32Array(96).fill(3);
const COLORS = ['#ffd680', '#ff8fb8', '#8fe3b0', '#9fb8ff', '#fff1c9'];
const rand = (min: number, max: number) => min + Math.random() * (max - min);

let scene: Scene | null = null;
let sky: HTMLCanvasElement | null = null;
let skyContext: CanvasRenderingContext2D | null = null;
let skyRaf = 0, skyLast = 0, ledgeAt = 0, dirty = true;
let ledges: Ledge[] = [];
let flakes: number[] = []; // x, y, speed, size, phase per flake
let sparks: Spark[] = [];
let rockets: { x: number; y: number; to: number; color: string }[] = [];
let petals: number[] = []; // x, y, speed, size, angle, spin, hue per petal
let nextShow = 0, nextBolt = 0;
let bolt: { points: number[]; born: number } | null = null;

const busy = () => !!document.querySelector('.watch, .screen > .player, dialog[open]');

function refreshLedges() {
  const hide = busy();
  if (sky) sky.style.visibility = hide ? 'hidden' : 'visible';
  ledges = [{ x: 0, y: innerHeight, w: innerWidth, cap: 12, pile: floor }];
    if (reduced()) floor.fill(8);
}

function settle(flake: number) {
  const x = flakes[flake], y = flakes[flake + 1];
  for (const { x: left, y: top, w, cap, pile } of ledges) {
    if (x < left || x > left + w) continue;
    const column = Math.min(pile.length - 1, Math.floor(((x - left) / w) * pile.length));
    if (Math.abs(y - (top - pile[column])) > 5) continue;
    if (pile[column] < cap && Math.random() < 0.6) {
      pile[column] += 0.3;
      // Let a steep heap slump sideways so the cap stays a smooth drift, not a spike.
      for (const side of [column - 1, column + 1]) if (pile[side] !== undefined && pile[column] - pile[side] > 1) { pile[side] += 0.3; pile[column] -= 0.3; }
    }
    return true;
  }
  return false;
}

/** Outlines the bottom drift as rounded cel-style lumps; `dy` shifts it for the blue shade. */
function trace(ctx: CanvasRenderingContext2D, dy: number) {
  ctx.beginPath();
  for (const { x, y, w, pile } of ledges) {
    const columns = pile.length, step = w / columns, top = y + dy;
    ctx.moveTo(x, top + 1);
    for (let index = 0; index < columns; index++) {
      const lump = pile[index] * Math.min(1, (index + 1) / 2, (columns - index) / 2) * (0.7 + 0.3 * Math.abs(Math.sin(index * 2.3)));
      ctx.quadraticCurveTo(x + (index + 0.5) * step, top - lump * 1.7, x + (index + 1) * step, top - lump * 0.5);
    }
    ctx.lineTo(x + w, top + 1);
    ctx.closePath();
  }
}

function drawSnow(ctx: CanvasRenderingContext2D, dt: number, still: boolean) {
  const want = still ? 0 : Math.min(70, Math.round((innerWidth * innerHeight) / 18000));
  while (flakes.length < want * 5) {
    // Bigger flakes are nearer, so they fall faster.
    const size = rand(1.3, 3.2);
    flakes.push(rand(0, innerWidth), rand(-innerHeight, 0), 18 + size * 16, size, rand(0, 6.28));
  }
  flakes.length = want * 5;
  const crystals: number[] = [];
  ctx.fillStyle = '#f4fbff';
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  for (let flake = 0; flake < flakes.length; flake += 5) {
    flakes[flake + 4] += dt;
    flakes[flake] += Math.sin(flakes[flake + 4] * 1.3) * 14 * dt;
    flakes[flake + 1] += flakes[flake + 2] * dt;
    if (flakes[flake + 1] > 0 && (flakes[flake + 1] > innerHeight || settle(flake))) {
      flakes[flake] = rand(0, innerWidth); flakes[flake + 1] = rand(-40, 0);
    }
    if ((flake / 5) % 5 === 0) { crystals.push(flake); continue; }
    ctx.moveTo(flakes[flake] + flakes[flake + 3], flakes[flake + 1]);
    ctx.arc(flakes[flake], flakes[flake + 1], flakes[flake + 3], 0, Math.PI * 2);
  }
  ctx.fill();
  // Every fifth flake is a six-arm crystal that slowly spins.
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const flake of crystals) {
    const radius = flakes[flake + 3] * 1.9;
    for (let arm = 0; arm < 3; arm++) {
      const angle = flakes[flake + 4] * 0.6 + (arm * Math.PI) / 3, dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius;
      ctx.moveTo(flakes[flake] - dx, flakes[flake + 1] - dy);
      ctx.lineTo(flakes[flake] + dx, flakes[flake + 1] + dy);
    }
  }
  ctx.stroke();
  // The drift: a pale-blue shade band under a white body, as in cel animation.
  ctx.fillStyle = '#9cc8f2';
  ctx.globalAlpha = 0.95;
  trace(ctx, 1.8);
  ctx.fill();
  ctx.fillStyle = '#fbfeff';
  trace(ctx, 0);
  ctx.fill();
}

function pop(x: number, y: number, count: number, color = COLORS[(Math.random() * COLORS.length) | 0], speed = 150) {
  for (let index = 0; index < count && sparks.length < 160; index++) {
    const angle = rand(0, Math.PI * 2), power = rand(0.25, 1) * speed;
    sparks.push({ x, y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power, life: rand(0.9, 1.5), age: 0, color });
  }
}

function lightning(now: number) {
  const points = [rand(innerWidth * 0.15, innerWidth * 0.85), 0];
  while (points[points.length - 1] < innerHeight * 0.55) points.push(points[points.length - 2] + rand(-34, 34), points[points.length - 1] + rand(28, 60));
  bolt = { points, born: now };
}

function drawSpring(ctx: CanvasRenderingContext2D, dt: number, now: number) {
  if (now > nextShow && rockets.length < 2) {
    rockets.push({ x: rand(innerWidth * 0.12, innerWidth * 0.88), y: innerHeight, to: rand(innerHeight * 0.12, innerHeight * 0.42), color: COLORS[(Math.random() * COLORS.length) | 0] });
    // Every third launch is a firecracker string popping along the bottom edge instead.
    if (Math.random() < 0.35) { const base = rand(40, innerWidth - 240); for (let index = 0; index < 6; index++) setTimeout(() => scene && pop(base + index * 34, innerHeight - 6, 9, '#ffcf7a', 70), index * 90); }
    nextShow = now + rand(1800, 3600);
  }
  if (now > nextBolt) { lightning(now); nextBolt = now + rand(11000, 19000); }
  while (petals.length < 22 * 7) petals.push(rand(0, innerWidth), rand(-innerHeight, 0), rand(18, 40), rand(4, 7), rand(0, 6.28), rand(-1.5, 1.5), Math.random() < 0.7 ? 0 : 1);
  ctx.globalCompositeOperation = 'source-over';
  for (let petal = 0; petal < petals.length; petal += 7) {
    petals[petal + 4] += petals[petal + 5] * dt;
    petals[petal] += Math.sin(petals[petal + 4]) * 22 * dt - 8 * dt;
    petals[petal + 1] += petals[petal + 2] * dt;
    if (petals[petal + 1] > innerHeight + 10) { petals[petal] = rand(0, innerWidth); petals[petal + 1] = -10; }
    ctx.fillStyle = petals[petal + 6] ? '#bff0c8' : '#ffc2da';
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.ellipse(petals[petal], petals[petal + 1], petals[petal + 3], petals[petal + 3] * 0.55, petals[petal + 4], 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'lighter';
  for (let index = rockets.length - 1; index >= 0; index--) {
    const rocket = rockets[index];
    rocket.y -= 420 * dt;
    ctx.globalAlpha = 1;
    ctx.fillStyle = rocket.color;
    ctx.fillRect(rocket.x, rocket.y, 2, 9);
    if (rocket.y <= rocket.to) { pop(rocket.x, rocket.y, 38, rocket.color); rockets.splice(index, 1); }
  }
  for (let index = sparks.length - 1; index >= 0; index--) {
    const spark = sparks[index];
    spark.age += dt;
    if (spark.age >= spark.life) { sparks.splice(index, 1); continue; }
    spark.vy += 90 * dt;
    spark.vx *= 0.985;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    ctx.globalAlpha = 1 - spark.age / spark.life;
    ctx.fillStyle = spark.color;
    ctx.fillRect(spark.x, spark.y, 2.2, 2.2);
  }
  if (bolt) {
    const fade = 1 - (now - bolt.born) / 260;
    if (fade <= 0) bolt = null;
    else {
      ctx.fillStyle = '#c9d4ff';
      ctx.globalAlpha = fade * 0.1;
      ctx.fillRect(0, 0, innerWidth, innerHeight);
      ctx.beginPath();
      ctx.moveTo(bolt.points[0], bolt.points[1]);
      for (let index = 2; index < bolt.points.length; index += 2) ctx.lineTo(bolt.points[index], bolt.points[index + 1]);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#8fa4ff';
      ctx.globalAlpha = fade * 0.5;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = fade;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
}

function skyFrame(now: number) {
  skyRaf = 0;
  if (!sky || !skyContext || !scene || document.hidden) return;
  skyRaf = requestAnimationFrame(skyFrame);
  const still = reduced();
  if (now - skyLast < (still ? 1000 : 33)) return;
  const dt = Math.min(0.05, (now - skyLast) / 1000);
  skyLast = now;
  if (dirty || now - ledgeAt > 1000) { refreshLedges(); ledgeAt = now; dirty = false; }
  skyContext.clearRect(0, 0, innerWidth, innerHeight);
  skyContext.globalCompositeOperation = 'source-over';
  if (sky.style.visibility === 'hidden') return;
  if (scene === 'holiday') {
    drawSnow(skyContext, dt, still);
  } else if (!still) drawSpring(skyContext, dt, now);
}

function fitSky() {
  if (!sky || !skyContext) return;
  const ratio = Math.min(1, window.devicePixelRatio || 1, Math.sqrt(700_000 / (innerWidth * innerHeight)));
  sky.width = Math.floor(innerWidth * ratio);
  sky.height = Math.floor(innerHeight * ratio);
  skyContext.setTransform(ratio, 0, 0, ratio, 0, 0);
  dirty = true;
}
const wake = () => { dirty = true; if (!skyRaf && sky && !document.hidden) skyRaf = requestAnimationFrame(skyFrame); };

/** Show the seasonal scene for the active theme, or free it (null). Safe to call repeatedly. */
export function setSeason(next: Scene | null) {
  if (next === scene) return;
  scene = next;
  flakes = []; sparks = []; rockets = []; petals = []; bolt = null; ledges = []; nextShow = nextBolt = 0;
  if (!next) {
    cancelAnimationFrame(skyRaf);
    skyRaf = 0;
    window.removeEventListener('resize', fitSky);
    for (const target of ['resize', 'scroll'] as const) window.removeEventListener(target, wake, true);
    document.removeEventListener('visibilitychange', wake);
    sky?.remove();
    sky = skyContext = null;
    return;
  }
  if (!sky) {
    sky = document.createElement('canvas');
    skyContext = sky.getContext('2d', { willReadFrequently: true }); // Software-backed: a GPU canvas here blocks the first paint until the driver starts.
    if (!skyContext) { sky = null; scene = null; return; }
    sky.setAttribute('aria-hidden', 'true');
    Object.assign(sky.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '2147482000' });
    document.body.append(sky);
    window.addEventListener('resize', fitSky);
    for (const target of ['resize', 'scroll'] as const) window.addEventListener(target, wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', wake);
    fitSky();
  }
  wake();
}
