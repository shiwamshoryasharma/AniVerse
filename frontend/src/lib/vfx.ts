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

function react(event: MouseEvent) {
  if (document.hidden || reduced()) return;
  const el = target(event);
  const hit = el?.closest<HTMLElement>('.btn, .rail-item, .settings-nav button, .chip, .switch, .seg button, .tab, .gpu-tab, .ep-cell, .theme-style, .av2-theme-option, .icon-btn');
  if (!hit || hit.matches(':disabled, [aria-disabled="true"]') || hit.closest('.player, .player-menu')) return;
  const { accent, soft } = tokens();
  const rect = hit.getBoundingClientRect();
  const x = event.clientX || rect.left + rect.width / 2;
  const y = event.clientY || rect.top + rect.height / 2;
  if (hit.matches('.btn.primary, .theme-style, .av2-theme-option')) {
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
}

let started = false;
/** Start delegated click effects once. Safe to call repeatedly. */
export function startVfx() {
  if (started || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
  started = true;
  document.addEventListener('click', react, { capture: true, passive: true });
  // Lets premium.css pause the animated backdrop while the window is hidden.
  const sync = () => {
    document.documentElement.dataset.windowHidden = String(document.hidden);
    if (document.hidden) clearEffects();
  };
  document.addEventListener('visibilitychange', sync);
  sync();
}
