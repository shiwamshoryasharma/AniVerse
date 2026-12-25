import { useEffect, useRef, useState, type PointerEvent as Press } from 'react';
import type { CompanionArrival } from '../../../app/shared/rpc';
import { createMind, type Act, type Outfit, type Plan, type Touch } from '../lib/chibiMind';
import { FEET, chibi } from '../lib/chibi3d';
import type { Stage } from '../lib/chibiStage';
import { UNIT, createBody, type Ledge } from '../lib/chibiWorld';
import { bloom } from '../lib/vfx';
import '../styles/mascot.css';

/* The 3D companion. chibiMind decides what she feels and wants, chibiWorld moves her body, chibi3d draws her; this file
   connects them to the page: it finds things to sit on and play with, listens to your pointer, and shows what she says. */
const recall = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const remember = (note: string) => { try { localStorage.setItem(KEY, note); } catch { /* She just forgets. */ } };
const KEY = 'aniverse2.mascot-mind', W = 240, H = 264, FOOT = H - FEET * UNIT, LOW: Act[] = ['sit', 'work', 'read', 'sleep', 'sulk', 'dizzy', 'perch'];

export function Chibi({ stage: place, path, arrival, leave, hover }: { stage: (room: HTMLElement) => Stage; path: string; arrival?: CompanionArrival | null; leave?: (at: CompanionArrival) => void; hover?: (over: boolean) => void }) {
  const room = useRef<HTMLDivElement>(null), view = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), touch = useRef<(kind: Touch) => void>(() => undefined);
  const hand = useRef<{ x: number; y: number; at: number; held: boolean } | null>(null), pull = useRef({ x: 0, y: 0, vx: 0, vy: 0, at: 0, free: false }), stroke = useRef({ way: 0, turns: 0, at: 0, x: 0 }), where = useRef(path), exit = useRef(leave);
  const [bubble, setBubble] = useState<{ say: string; mark: string; id: number; shift: number } | null>(null);
  useEffect(() => { where.current = path; exit.current = leave; }, [path, leave]);

  useEffect(() => {
    const box = view.current, screen = canvas.current; if (!box || !screen || !room.current) return;
    let live = true, raf = 0, me: Awaited<ReturnType<typeof chibi>> | undefined;
    const stage = place(room.current), { world } = stage; stage.scan();
    const mind = createMind(recall()), body = createBody(arrival?.x ?? world.right - 110, arrival?.y ?? world.bottom), motion = matchMedia('(prefers-reduced-motion: reduce)'), pointer = { x: innerWidth / 2, y: innerHeight / 2, at: performance.now(), seen: false };
    let act: Act = 'idle', plan: Plan | null = null, until = 1.5, since = 0, thing: string | null = null, facing: number | null = null, outfit: Outfit = mind.wearing(), speaking = 0, last = 0, note = 0, blink = 3, check = 3, saved = 0, jab = 0, leaving = false, ready = false, thrown = false, fresh = !!arrival;
    if (arrival) body.release(arrival.vx, arrival.vy);
    const still = () => motion.matches || document.documentElement.dataset.motion === 'reduce', roomy = () => body.on === null, any = <T,>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];
    const say = (words = '', mark = '', time = performance.now() / 1000) => { if (!words && !mark) return; note += 1; speaking = words ? time + 1.4 + words.length * 0.055 : 0; const side = Math.max(world.left + 104, Math.min(world.right - 104, body.x)) - body.x; setBubble({ say: words, mark, id: note, shift: side }); };
    const nudge = (id: string | null, frames: Keyframe[], duration: number) => { if (!still()) stage.element(id)?.animate(frames, { duration, easing: 'ease-in-out' }); };
    /** Finds a spot next to something at her height, on the platform she is on. */
    const beside = () => { const floor = world.ledges.find(ledge => ledge.id === body.on), low = (floor?.left ?? world.left) + 24, high = (floor?.right ?? world.right) - 24; return any(world.ledges.flatMap(ledge => ledge.id !== body.on && ledge.top < body.y - 110 && ledge.bottom > body.y - 90 ? ([[ledge.left - 26, 1.15], [ledge.right + 26, -1.15]] as const).filter(([x]) => x > low && x < high).map(([x, turn]) => ({ id: ledge.id, x, turn })) : [])); };
    /** A place on the floor where she covers no button, and whether she should go there now. */
    const open = () => any(Array.from({ length: 10 }, (_, i) => world.left + 60 + (i + Math.random()) * (world.right - world.left - 120) / 10).filter(x => stage.free(x, world.bottom)));
    const blocks = () => !stage.outside && !still() && !stage.free(body.x, body.y) && open() !== undefined;
    const settle = (time: number) => { // she is there: start the activity itself
      if (leaving) { leaving = false; const side = body.x < (world.left + world.right) / 2 ? -1 : 1; if (stage.outside) exit.current?.({ x: body.x, y: body.y, vx: 0, vy: 0 }); else exit.current?.({ x: body.x, y: body.y, vx: side * 420, vy: -900 }); }
      act = plan?.act ?? 'idle'; if (act === 'perch' && roomy()) act = 'sit'; if ((act === 'poke' || act === 'push') && !thing) act = 'think'; until = time + (plan?.seconds ?? 1); since = time; jab = 0;
      say(plan?.say, plan?.mark, time); if (plan?.go === 'visit') { const title = stage.element(body.on)?.querySelector('.mcard-title, h1')?.textContent?.trim(); if (title) say(mind.remark(title), '', time); }
      if (act === 'perch') nudge(body.on, [{ translate: '0 0' }, { translate: '0 4px' }, { translate: '0 -1px' }, { translate: '0 0' }], 420);
      if (act === 'push') nudge(thing, [{ translate: '0 0' }, { translate: `${Math.sign(facing ?? 1) * 13}px 0`, offset: 0.7 }, { translate: `${Math.sign(facing ?? 1) * -3}px 0`, offset: 0.85 }, { translate: '0 0' }], (until - time) * 1000);
    };
    const begin = (next: Plan, time: number) => {
      plan = next; thing = null; facing = null; leaving = false; act = next.act; body.stop(); if (next.act === 'shift') { since = time; until = time + next.seconds; say(next.say, next.mark, time); return; }
      const now = next.way || !next.go || ['near', 'away', 'out', 'home'].includes(next.go); if (now) { say(next.say, next.mark, time); plan = { ...next, say: undefined, mark: undefined }; } // otherwise she says it when she gets there
      if (!next.go || body.held || body.air) return settle(time);
      const wide = world.right - world.left, at = (ledge?: Ledge) => ledge && { x: ledge.left + 26 + Math.random() * Math.max(0, ledge.right - ledge.left - 52), on: ledge.id }; let to: { x: number; on: string | null } | undefined, way = next.way;
      if (next.go === 'wander') { to = { x: open() ?? world.left + 60 + Math.random() * (wide - 120), on: Math.random() < 0.4 && !way && stage.free(body.x, body.y) ? body.on : null }; if (way && Math.abs(to.x - body.x) < 320) to.x = body.x < world.left + wide / 2 ? world.right - 90 : world.left + 90; }
      else if (next.go === 'near') to = { x: pointer.x + (body.x < pointer.x ? -90 : 90), on: body.on }; else if (next.go === 'away') to = { x: pointer.x > body.x ? world.left + 60 : world.right - 60, on: null };
      else if (next.go === 'home') { const door = stage.home?.(); to = !stage.outside ? { x: world.right - 110, on: null } : at(world.ledges.find(ledge => ledge.id === 'home')) ?? (door && { x: (door.left + door.right) / 2, on: null }); leaving = !!door; }
      else if (next.go === 'perch' || next.go === 'visit') { const near = world.ledges.filter(ledge => ledge.id !== body.on && Math.abs((ledge.left + ledge.right) / 2 - body.x) < (way ? 1e4 : 620)); for (let tries = 0; tries < 8 && !to; tries++) { const ledge = any(near), spot = at(ledge); if (ledge && spot && stage.free(spot.x, ledge.top)) to = spot; } }
      else if (next.go === 'out') { to = { x: body.x < world.left + wide / 2 ? world.left : world.right, on: null }; way = 'run'; leaving = true; }
      else if (next.go === 'hang') { const bar = any(world.ledges.filter(ledge => { const grip = ledge.bottom + 143; return grip < body.y - 15 && grip > body.y - 200 && ledge.right > body.x - 260 && ledge.left < body.x + 260; })), spot = at(bar); if (bar && spot) { body.hang(bar, spot.x, next.seconds, world); thing = bar.id; return; } }
      else { const spot = beside(); if (spot) { thing = spot.id; facing = spot.turn; to = { x: spot.x, on: body.on }; } }
      if (to) body.go({ ...to, way: way ?? (Math.abs(to.x - body.x) > 460 && Math.random() < 0.5 ? 'run' : 'walk') }, world); if (!body.busy()) settle(time);
    };
    const decide = (time: number) => { stage.scan(); begin(still() ? { act: 'idle', seconds: 60 } : blocks() ? { act: 'idle', seconds: 0.4, go: 'wander' } : mind.next({ hour: new Date().getHours(), idle: (performance.now() - pointer.at) / 1000, path: where.current, pointer: pointer.seen, places: world.ledges.length, outside: stage.outside, roam: !!exit.current && !stage.outside }), time); };
    touch.current = kind => { if (kind === 'grab') body.grab(); begin(mind.touch(kind), performance.now() / 1000); if (kind !== 'grab') remember(mind.save()); if (kind === 'pat' || kind === 'crash') bloom(body.x, body.y - 165, kind === 'pat' ? '#ffb7d5' : '#8fe9ff'); };
    const track = (event: PointerEvent) => { pointer.x = event.clientX; pointer.y = event.clientY; pointer.at = performance.now(); pointer.seen = true; };
    const active = () => { pointer.at = performance.now(); };
    window.addEventListener('pointermove', track, { passive: true }); window.addEventListener('keydown', active, { passive: true });

    let page = where.current;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (page !== where.current) { page = where.current; last = now + 400; } // leave the new page the whole frame while it opens
      const time = now / 1000, loose = body.busy() || body.squash !== 0 || act === 'shift';
      if (!me || now - last < (still() && !body.held && !body.air ? 500 : loose ? 0 : act === 'sleep' ? 60 : 30)) return;
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016), from = [body.x, body.y + body.sink], p = pull.current; last = now; mind.tick(dt); stage.refresh(body.uses());
      if (!ready) { ready = true; if (!arrival) begin(mind.greet(), time); }
      if (body.held) { body.vx = p.vx; body.vy = p.vy; body.x += p.x; body.y = Math.min(world.bottom, body.y + p.y); p.x = p.y = 0; if (now - p.at > 60) p.vx = p.vy = 0; act = 'held'; }
      if (p.free) { p.free = false; stage.scan(); const door = stage.home?.(), inside = (box: { left: number; right: number; top: number; bottom: number }) => pointer.x > box.left && pointer.x < box.right && pointer.y > box.top && pointer.y < box.bottom;
        if (exit.current && (stage.outside ? door && inside(door) : !inside({ left: 0, top: 0, right: innerWidth, bottom: innerHeight }))) return exit.current({ x: pointer.x, y: pointer.y + 120, vx: p.vx, vy: p.vy }); body.release(p.vx, p.vy); thrown = true; }
      const dx = pointer.x - body.x, dy = body.y - 130 - pointer.y, asleep = act === 'sleep', shun = act === 'pout' || act === 'sulk', aside = body.x < (world.left + world.right) / 2 ? 0.55 : -0.55;
      const event = body.step(dt, world, { act, still: still(), aim: facing ?? (shun || LOW.includes(act) && act !== 'perch' ? aside : Math.max(-0.45, Math.min(0.45, dx / 700))) });
      if ((event === 'hard' || event === 'soft') && thrown) { thrown = false; touch.current(event === 'hard' ? 'crash' : 'drop'); }
      else if (event === 'hard' || event === 'soft') { begin(fresh ? { act: 'cheer', seconds: 2, say: stage.outside ? 'Wow, it’s big out here!' : 'I’m home!', mark: '✦' } : { act: event === 'hard' ? 'dizzy' : 'idle', seconds: 1.5, say: plan?.go === 'hang' ? '' : any(['Hey, I was sitting there!', 'My seat is gone!', 'Whoa! Who moved that?']) }, time); fresh = false; } else if (event === 'arrived') settle(time);
      else if (!body.busy() && time > until) decide(time);
      else if (time > check) { check = time + 1.5; if (!loose && !body.held && blocks()) decide(time); }
      if (act === 'push') body.walked += dt * 0.3;
      if (act === 'poke' && Math.floor((time - since) * 6 / (Math.PI * 2) + 0.25) > jab) { jab += 1; const push = Math.sign(facing ?? 1) * 5; nudge(thing, [{ translate: '0 0' }, { translate: `${push}px 0` }, { translate: `${-push / 3}px 0` }, { translate: '0 0' }], 260); }
      if (body.motion === 'hang' && !jab) { jab = 1; nudge(thing, [{ rotate: '0deg' }, { rotate: '.7deg' }, { rotate: '-.5deg' }, { rotate: '.4deg' }, { rotate: '0deg' }], (plan?.seconds ?? 3) * 1000); }
      const change = act === 'shift' ? Math.min(1, (time - since) / 1.5) : 0; if (change > 0.5 && outfit !== mind.wearing()) { outfit = mind.wearing(); bloom(body.x, body.y - 100, '#ffe9a8'); remember(mind.save()); }
      if (time > blink) blink = time + 2 + Math.random() * 4;
      const doing = body.motion ?? act, look = mind.look(doing, time < speaking && Math.sin(time * 19) > -0.2), eyes = asleep || shun || body.busy(); if (blink - time < 0.13) look.open = 0;
      if (speaking && time > speaking) { speaking = 0; setBubble(null); }
      if (now - saved > 60000) { saved = now; remember(mind.save()); }
      const y = body.y + body.sink; box.style.transform = `translate3d(${(body.x - W / 2).toFixed(1)}px, ${(y - FOOT).toFixed(1)}px, 0)`;
      const state = { act: doing, mood: mind.mood(), outfit, on: body.on ?? 'floor', low: String(LOW.includes(doing) && doing !== 'perch') }; for (const [name, value] of Object.entries(state)) if (box.dataset[name] !== value) box.dataset[name] = value;
      me.render({ act: doing, time, dt, turn: body.turn + (change && !still() ? (1 - Math.cos(change * Math.PI)) * Math.PI * 2 : 0), spin: -body.spin, squash: Math.max(-0.35, Math.min(0.3, body.squash)), moved: [(body.x - from[0]) / UNIT, (from[1] - y) / UNIT], walked: body.walked, speed: act === 'shift' ? change : body.speed, outfit,
        look: { ...look, x: eyes ? 0 : Math.max(-1, Math.min(1, dx / 360)), y: eyes ? 0 : Math.max(-1, Math.min(1, dy / 320)) }, still: still() });
    };
    const lost = () => { cancelAnimationFrame(raf); box.hidden = true; }; screen.addEventListener('webglcontextlost', lost);
    const wait = requestIdleCallback(() => { chibi(screen).then(made => { if (!live) return made.dispose(); me = made; made.resize(W, H, Math.min(2, devicePixelRatio || 1)); box.dataset.ready = ''; raf = requestAnimationFrame(draw); }).catch(() => { box.hidden = true; }); }, { timeout: 2500 });
    return () => {
      live = false; cancelIdleCallback(wait); cancelAnimationFrame(raf); remember(mind.save()); touch.current = () => undefined; hand.current = null;
      window.removeEventListener('pointermove', track); window.removeEventListener('keydown', active); screen.removeEventListener('webglcontextlost', lost); me?.dispose();
    };
  }, [place, arrival]);

  const move = (event: Press<HTMLButtonElement>) => {
    const now = performance.now(), press = hand.current;
    if (press) {
      if (!press.held && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) { press.held = true; pull.current = { x: 0, y: 0, vx: 0, vy: 0, at: now, free: false }; touch.current('grab'); }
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
    if (press.held) { if (performance.now() - pull.current.at > 80) pull.current.vx = pull.current.vy = 0; pull.current.free = true; return; }
    if (event.type === 'pointercancel') return;
    const box = event.currentTarget.getBoundingClientRect(), y = (event.clientY - box.top) / box.height, low = view.current?.dataset.low === 'true';
    touch.current(y < (low ? 0.56 : 0.45) ? 'boop' : y < 0.84 ? 'tickle' : 'feet');
  };
  return <div ref={room} className="mascot-room"><div ref={view} className="mascot"><canvas ref={canvas} aria-hidden="true" />
    <button type="button" aria-label="Chibi companion" title="Poke, pat, tickle, or pick me up and throw me!" onPointerEnter={() => hover?.(true)} onPointerLeave={() => { if (!hand.current) hover?.(false); }}
      onPointerDown={event => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); hand.current = { x: event.clientX, y: event.clientY, at: performance.now(), held: false }; } }}
      onPointerMove={move} onPointerUp={release} onPointerCancel={release} onClick={event => { if (event.detail === 0) touch.current('call'); }} />
    {bubble && <span key={bubble.id} className="mascot-says" data-mark={bubble.mark === '#' ? '💢' : bubble.mark} style={{ marginLeft: bubble.shift }}>{bubble.say}</span>}
  </div></div>;
}
