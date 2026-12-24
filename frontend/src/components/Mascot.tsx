import { useEffect, useRef, useState, type PointerEvent as Press } from 'react';
import { useLocation } from 'react-router';
import { createMind, type Act, type Plan, type Touch } from '../lib/chibiMind';
import { VIEW, chibi } from '../lib/chibi3d';
import { bloom } from '../lib/vfx';

/* The 3D companion. She walks along the bottom of the window, falls, bounces and gets dizzy, and answers pokes, pats
   and throws. Her feelings live in chibiMind, her looks in chibi3d; this file moves her about and listens. */
const recall = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const remember = (note: string) => { try { localStorage.setItem(KEY, note); } catch { /* She just forgets. */ } };
const KEY = 'aniverse2.mascot-mind', W = 220, H = 232, EDGE = 64;

export default function Mascot() {
  const view = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), touch = useRef<(kind: Touch) => void>(() => undefined);
  const hand = useRef<{ x: number; y: number; at: number; held: boolean } | null>(null), pull = useRef({ x: 0, y: 0, vx: 0, vy: 0, at: 0 }), stroke = useRef({ way: 0, turns: 0, at: 0, x: 0 });
  const path = useLocation().pathname, hidden = /^\/(watch|player)/.test(path), where = useRef(path);
  const [bubble, setBubble] = useState<{ say: string; mark: string; id: number } | null>(null);
  useEffect(() => { where.current = path; }, [path]);

  useEffect(() => {
    const box = view.current, screen = canvas.current;
    if (hidden || !box || !screen) return;
    let live = true, raf = 0, me: Awaited<ReturnType<typeof chibi>> | undefined;
    const mind = createMind(recall()), motion = matchMedia('(prefers-reduced-motion: reduce)'), pointer = { x: innerWidth / 2, y: innerHeight / 2, at: performance.now(), seen: false };
    const body = { x: 0, y: 0, vx: 0, vy: 0, turn: -0.35, spin: 0, whirl: 0, squash: 0, bounce: 0 };
    let act: Act = 'idle', until = 1.5, goal: number | null = null, speaking = 0, last = 0, note = 0, blink = 3, saved = 0;
    const still = () => motion.matches || document.documentElement.dataset.motion === 'reduce';
    const room = () => Math.min(0, W - innerWidth + EDGE - 26); // she starts at the right edge, so x runs from here to 0
    const begin = (plan: Plan, time: number) => {
      act = plan.act; until = time + plan.seconds; goal = null; const away = box.getBoundingClientRect().left + W / 2;
      if (plan.go === 'wander') goal = Math.random() * room(); if (plan.go === 'home') goal = 0;
      if (plan.go === 'near') goal = Math.max(room(), Math.min(0, body.x + pointer.x - away)); if (plan.go === 'away') goal = pointer.x > away ? room() : 0;
      if (goal !== null && Math.abs(goal - body.x) < 40) goal = null; if (goal === null && (act === 'walk' || act === 'run')) act = 'idle';
      if (goal !== null && act !== 'run') act = 'walk';
      if (plan.say || plan.mark) { note += 1; speaking = plan.say ? time + 1.2 + plan.say.length * 0.05 : 0; setBubble({ say: plan.say ?? '', mark: plan.mark ?? '', id: note }); }
    };
    touch.current = kind => { begin(mind.touch(kind), performance.now() / 1000); if (kind !== 'grab') remember(mind.save()); if (kind === 'pat' || kind === 'crash') { const spot = box.getBoundingClientRect(); bloom(spot.left + W / 2, spot.top + 40, kind === 'pat' ? '#ffb7d5' : '#8fe9ff'); } };
    const track = (event: PointerEvent) => { pointer.x = event.clientX; pointer.y = event.clientY; pointer.at = performance.now(); pointer.seen = true; };
    const active = () => { pointer.at = performance.now(); };
    window.addEventListener('pointermove', track, { passive: true }); window.addEventListener('keydown', active, { passive: true });

    let page = where.current;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (page !== where.current) { page = where.current; last = now + 400; } // leave the new page the whole frame while it opens
      const time = now / 1000, held = !!hand.current?.held, loose = held || body.y < 0 || body.squash !== 0;
      if (!me || now - last < (still() ? 500 : loose ? 0 : act === 'sleep' ? 60 : 30)) return;
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016), from = [body.x, body.y]; last = now;
      mind.tick(dt);
      if (held) { body.vx = pull.current.vx; body.vy = pull.current.vy; body.x += pull.current.x; body.y = Math.min(0, body.y + pull.current.y); pull.current.x = pull.current.y = 0; if (now - pull.current.at > 60) pull.current.vx = pull.current.vy = 0; body.spin += (Math.max(-0.6, Math.min(0.6, -body.vx * 0.0007)) - body.spin) * Math.min(1, dt * 9); act = 'held'; }
      else if (body.y < 0 || body.vy < 0) { // thrown or dropped: gravity, walls and a bouncy floor
        body.vy += 2600 * dt; body.x += body.vx * dt; body.y += body.vy * dt; body.spin += body.whirl * dt; act = 'fall';
        if (body.x > 0 || body.x < room()) { body.x = Math.max(room(), Math.min(0, body.x)); body.vx *= -0.55; body.whirl *= -0.7; }
        if (body.y > -innerHeight * 3 && body.y < H - innerHeight && body.vy < 0) { body.y = H - innerHeight; body.vy *= -0.4; }
        if (body.y >= 0) {
          const hit = body.vy; body.y = 0; body.bounce = -Math.min(7, hit / 260); body.whirl *= 0.4;
          if (hit > 480) { body.vy = hit * -0.38; body.vx *= 0.65; } else { body.vy = 0; body.vx = 0; body.whirl = 0; body.spin = Math.atan2(Math.sin(body.spin), Math.cos(body.spin)); touch.current(pull.current.at < 0 ? 'crash' : 'drop'); }
          if (hit > 1350) pull.current.at = -1; // remember a hard landing until she comes to rest
        }
      } else {
        if (act === 'held' || act === 'fall') touch.current('drop');
        body.spin *= Math.exp(-dt * 9);
        if (goal !== null && !still()) { const way = goal - body.x, step = (act === 'run' ? 260 : 85) * dt; if (Math.abs(way) <= step) { body.x = goal; goal = null; act = 'idle'; until = time + 0.6; } else body.x += Math.sign(way) * step; }
        else if (time > until) begin(still() ? { act: 'idle', seconds: 60 } : mind.next({ hour: new Date().getHours(), idle: (now - pointer.at) / 1000, path: where.current, pointer: pointer.seen }), time);
      }
      body.x = Math.max(room(), Math.min(held ? innerWidth : 0, body.x));
      body.bounce += (-body.squash * 420 - body.bounce * 13) * dt; body.squash += body.bounce * dt; if (Math.abs(body.squash) + Math.abs(body.bounce) < 0.004) body.squash = body.bounce = 0;
      const spot = box.getBoundingClientRect(), dx = pointer.x - spot.left - W / 2, dy = spot.top + H * 0.42 - pointer.y, asleep = act === 'sleep', shun = act === 'pout' || act === 'sulk';
      const aim = goal !== null ? Math.sign(goal - body.x) * 1.15 : loose ? 0 : act === 'sit' || act === 'work' || act === 'read' || asleep || shun ? (body.x < room() / 2 ? 0.55 : -0.55) : Math.max(-0.45, Math.min(0.45, dx / 700));
      body.turn += (aim - body.turn) * Math.min(1, dt * 7);
      if (time > blink) blink = time + 2 + Math.random() * 4;
      const look = mind.look(act, time < speaking && Math.sin(time * 19) > -0.2);
      if (blink - time < 0.13) look.open = 0;
      if (speaking && time > speaking) { speaking = 0; setBubble(null); }
      if (now - saved > 60000) { saved = now; remember(mind.save()); }
      box.style.transform = `translate3d(${body.x.toFixed(1)}px, ${body.y.toFixed(1)}px, 0)`; box.dataset.act = act; box.dataset.mood = mind.mood();
      me.render({ act, time, dt, turn: body.turn, spin: -body.spin, squash: Math.max(-0.35, Math.min(0.3, body.squash)), moved: [(body.x - from[0]) * VIEW / H, (from[1] - body.y) * VIEW / H],
        look: { ...look, x: asleep || shun || goal !== null ? 0 : Math.max(-1, Math.min(1, dx / 360)), y: asleep ? 0 : Math.max(-1, Math.min(1, dy / 320)) }, still: still() });
    };
    const lost = () => { cancelAnimationFrame(raf); box.hidden = true; };
    screen.addEventListener('webglcontextlost', lost);
    const wait = requestIdleCallback(() => { chibi(screen).then(made => { if (!live) return made.dispose(); me = made; made.resize(W, H, Math.min(2, devicePixelRatio || 1)); box.dataset.ready = ''; raf = requestAnimationFrame(draw); }).catch(() => { box.hidden = true; }); }, { timeout: 2500 });
    return () => {
      live = false; cancelIdleCallback(wait); cancelAnimationFrame(raf); remember(mind.save()); touch.current = () => undefined;
      window.removeEventListener('pointermove', track); window.removeEventListener('keydown', active); screen.removeEventListener('webglcontextlost', lost); me?.dispose();
    };
  }, [hidden]);

  if (hidden) return null;
  const move = (event: Press<HTMLButtonElement>) => {
    const now = performance.now(), press = hand.current;
    if (press) {
      if (!press.held && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) { press.held = true; pull.current = { x: 0, y: 0, vx: 0, vy: 0, at: now }; touch.current('grab'); }
      if (press.held) { const p = pull.current, gap = Math.max(8, now - p.at) / 1000, clip = (v: number) => Math.max(-2200, Math.min(2200, v)); p.x += event.movementX; p.y += event.movementY; p.vx = p.vx * 0.6 + clip(event.movementX / gap) * 0.4; p.vy = p.vy * 0.6 + clip(event.movementY / gap) * 0.4; p.at = now; }
      return;
    }
    // Stroking back and forth over her head is a pat.
    const s = stroke.current, way = Math.sign(event.clientX - s.x), high = event.clientY < event.currentTarget.getBoundingClientRect().top + 80;
    if (now - s.at > 700 || !high) s.turns = 0;
    if (way && way !== s.way) { s.way = way; s.turns += 1; }
    s.at = now; s.x = event.clientX; if (s.turns >= 4) { s.turns = 0; touch.current('pat'); }
  };
  const release = (event: Press<HTMLButtonElement>) => {
    const press = hand.current; if (!press) return; hand.current = null;
    if (press.held) { if (performance.now() - pull.current.at > 80) pull.current.vx = pull.current.vy = 0; return; }
    if (event.type === 'pointercancel') return;
    const box = event.currentTarget.getBoundingClientRect(), y = (event.clientY - box.top) / box.height;
    touch.current(y < 0.58 ? 'boop' : y < 0.84 ? 'tickle' : 'feet');
  };
  return <div ref={view} className="mascot"><canvas ref={canvas} aria-hidden="true" />
    <button type="button" aria-label="Chibi companion" title="Poke, pat, tickle, or pick me up and throw me!" onPointerDown={event => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); hand.current = { x: event.clientX, y: event.clientY, at: performance.now(), held: false }; } }}
      onPointerMove={move} onPointerUp={release} onPointerCancel={release} onClick={event => { if (event.detail === 0) touch.current('call'); }} />
    {bubble && <span key={bubble.id} className="mascot-says" data-mark={bubble.mark === '#' ? '💢' : bubble.mark}>{bubble.say}</span>}
  </div>;
}
