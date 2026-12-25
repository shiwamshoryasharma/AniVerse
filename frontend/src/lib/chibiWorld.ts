import type { Act } from './chibiMind';

/* Her body in the world: where she stands, how she gets from one place to another, and what gravity does to her.
   Positions are pixels with y pointing down; x, y is the point between her feet. The same rules move her inside the
   window, where cards and panels are the platforms, and on the desktop, where the platforms are other windows. */

export type Way = 'walk' | 'run' | 'sneak' | 'bike' | 'drive' | 'fly' | 'broom';
/** Something with a top edge to stand on, and a lower edge to hang from. */
export interface Ledge { id: string; left: number; right: number; top: number; bottom: number }
export interface World { left: number; right: number; top: number; bottom: number; ledges: Ledge[] }
type Leg = { kind: 'go'; x: number; way: Way } | { kind: 'hop' | 'climb' | 'fly' | 'float' | 'hang'; x: number; on: string | null; way?: Way; for?: number };

/** Pixels per model unit, and the most she can do by jumping, on a ladder, or by dropping down. */
export const UNIT = 57.3;
const HOP = 95, LADDER = 420, SPEED: Record<Way, number> = { walk: 85, run: 262, sneak: 40, bike: 320, drive: 400, fly: 430, broom: 380 }, GRAVITY = 1900, EDGE = 24, REACH = 2.5 * UNIT;
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** The steps from where she stands to a point on a platform (null: the floor). */
export function route(from: { x: number; y: number; on: string | null }, to: { x: number; on: string | null; way?: Way }, world: World): Leg[] {
  const find = (id: string | null) => world.ledges.find(ledge => ledge.id === id), here = find(from.on), there = find(to.on), way = to.way ?? 'walk', ground = way === 'fly' || way === 'broom' ? 'walk' : way;
  const span = (ledge?: Ledge) => ledge ? [ledge.left + EDGE, ledge.right - EDGE] : [world.left + EDGE, world.right - EDGE], [low, high] = span(there), x = clamp(to.x, Math.min(low, high), Math.max(low, high)), rise = from.y - (there?.top ?? world.bottom);
  if (from.on === to.on) return Math.abs(x - from.x) < 6 ? [] : [{ kind: 'go', x, way: ground }];
  const [a, b] = span(here), near = clamp(x, Math.min(a, b), Math.max(a, b)), aside = Math.abs(x - near), on = to.on, first: Way = from.on !== null && (ground === 'bike' || ground === 'drive') ? 'walk' : ground;
  if (way === 'fly' || way === 'broom') return [{ kind: 'fly', x, on, way }];
  const walk = (at: number, to: number, pace: Way): Leg[] => Math.abs(to - at) > 14 ? [{ kind: 'go', x: to, way: pace }] : [], fly: Leg[] = [{ kind: 'fly', x, on, way: 'fly' }];
  if (rise >= 0) return aside < 90 && rise <= HOP ? [...walk(from.x, near, first), { kind: 'hop', x, on }] : aside < 30 && rise <= LADDER ? [...walk(from.x, near, first), { kind: 'climb', x: near, on }, { kind: 'hop', x, on }] : fly;
  const side = clamp(from.x, Math.min(a, b), Math.max(a, b)), spot = clamp(clamp(x, side - 120, side + 120), low, high); // down: off the platform first, then along the lower one
  return Math.abs(spot - side) > 260 ? fly : [{ kind: rise > -170 ? 'hop' : 'float', x: spot, on }, ...walk(spot, x, ground)];
}

export function createBody(x: number, y: number) {
  let legs: Leg[] = [], clock = 0, start = { x, y }, toss = { vx: 0, vy: 0, time: 0 }, dust = 1, thud = false, perched = 0, before: number | null = null;
  const me = {
    x, y, vx: 0, vy: 0, turn: -0.35, spin: 0, whirl: 0, squash: 0, bounce: 0, walked: 0, speed: 0, sink: 0, on: null as string | null, held: false, air: false,
    /** What her body is busy with; null when she is free to do as she likes. */
    motion: null as Act | null,
    busy: () => legs.length > 0 || me.air || me.held,
    go(to: { x: number; on: string | null; way?: Way }, world: World, then: Leg[] = []) { legs = [...route(me, to, world), ...then]; clock = 0; },
    hang(place: Ledge, x: number, seconds: number, world: World) { me.go({ x, on: me.on }, world, [{ kind: 'hang', x, on: place.id, for: seconds }]); },
    /** The platforms she is using or heading for. */
    uses: () => [me.on, ...legs.map(leg => 'on' in leg ? leg.on : null)],
    stop() { if (legs.length && legs[0].kind !== 'go') me.air = true; legs = []; me.vx = 0; },
    grab() { legs = []; me.held = true; me.air = false; me.on = null; me.vx = me.vy = 0; },
    release(vx: number, vy: number) { me.held = false; me.air = true; me.vx = vx; me.vy = vy; me.whirl = clamp(vx * 0.004, -7, 7); thud = false; },
    /** Moves one step in time. Tells when she has arrived, or how she landed after a fall. */
    step(dt: number, world: World, { aim = -0.35, act = 'idle' as Act, still = false } = {}): 'arrived' | 'soft' | 'hard' | undefined {
      const from = { x: me.x, y: me.y }, leg = legs[0], find = (id: string | null) => world.ledges.find(ledge => ledge.id === id), floor = find(me.on)?.top ?? world.bottom; let event: 'arrived' | 'soft' | 'hard' | undefined, face = aim;
      clock += dt; dust += dt; me.motion = null; me.speed = 0;
      const next = () => { legs.shift(); clock = 0; start = { x: me.x, y: me.y }; me.vx *= legs.length ? 1 : 0; if (!legs.length) event = 'arrived'; };
      const stand = (on: string | null) => { me.on = on; me.y = find(on)?.top ?? world.bottom; me.vy = 0; dust = 0; before = find(on)?.left ?? null; };
      if (me.held) { me.motion = 'held'; me.spin += (clamp(-me.vx * 0.0007, -0.6, 0.6) - me.spin) * Math.min(1, dt * 9); }
      else if (me.air) { // thrown, dropped, or the platform went away: gravity, walls and a bouncy floor
        me.motion = 'fall'; me.vy += 2600 * dt; me.x += me.vx * dt; me.y += me.vy * dt; me.spin += me.whirl * dt; face = 0;
        if (me.x < world.left + EDGE || me.x > world.right - EDGE) { me.x = clamp(me.x, world.left + EDGE, world.right - EDGE); me.vx *= -0.55; me.whirl *= -0.7; }
        if (me.y < world.top + 190 && me.vy < 0) { me.y = world.top + 190; me.vy *= -0.4; }
        const caught = me.vy > 0 ? world.ledges.find(ledge => from.y <= ledge.top + 2 && me.y >= ledge.top && me.x > ledge.left && me.x < ledge.right) : undefined;
        if (caught || me.y >= world.bottom) {
          const hit = me.vy; me.y = caught?.top ?? world.bottom; me.bounce = -Math.min(7, hit / 260); me.whirl *= 0.4; thud ||= hit > 1350;
          if (hit > 480) { me.vy = hit * -0.38; me.vx *= 0.65; } else { me.air = false; me.vx = me.whirl = 0; me.spin = Math.atan2(Math.sin(me.spin), Math.cos(me.spin)); stand(caught?.id ?? null); dust = 1; event = thud ? 'hard' : 'soft'; thud = false; }
        }
      } else {
        me.spin *= Math.exp(-dt * 9);
        if (!leg || leg.kind === 'go') { // on a platform: it carries her along, or she falls when it is gone
          const under = find(me.on); if (me.on !== null && (!under || me.x < under.left - 12 || me.x > under.right + 12 || under.top < world.top + 40)) { me.on = null; me.air = true; me.vy = 0; legs = []; before = null; return undefined; }
          if (under && before !== null) me.x += under.left - before; before = under?.left ?? null; me.y = floor;
        }
        const ledge = leg && 'on' in leg ? find(leg.on) : undefined, goal = ledge?.top ?? world.bottom; if (leg && 'on' in leg && leg.on !== null && !ledge) { me.stop(); return undefined; }
        const way = leg ? Math.sign(leg.x - me.x) || 1 : 1;
        if (leg && still) { me.x = leg.x; if ('on' in leg) stand(leg.on); next(); } // reduced motion: she is simply there
        else if (leg?.kind === 'go') {
          const far = Math.abs(leg.x - me.x), top = SPEED[leg.way], want = Math.min(top, Math.sqrt(far * top * 5) + 16); me.vx += clamp(way * want - me.vx, -top * 3.4 * dt, top * 3.4 * dt); const move = me.vx * dt;
          me.motion = leg.way as Act; me.speed = Math.abs(me.vx) / UNIT; face = way * (leg.way === 'bike' ? 1.2 : leg.way === 'drive' ? 1.05 : 1.15); me.walked += Math.abs(move) / UNIT;
          if (far <= Math.abs(move) + 1) { me.x = leg.x; next(); } else me.x += move;
        } else if (leg?.kind === 'hop') {
          const wind = 0.16; face = Math.abs(leg.x - start.x) > 20 ? Math.sign(leg.x - start.x) * 0.9 : aim;
          if (clock < wind) { me.motion = 'land'; toss.time = 0; }
          else {
            if (!toss.time) { const up = me.y - goal, vy = up > -20 ? Math.sqrt(2 * GRAVITY * (Math.max(0, up) + 38)) : 330, time = (vy + Math.sqrt(vy * vy - 2 * GRAVITY * up)) / GRAVITY; start = { x: me.x, y: me.y }; toss = { vx: (leg.x - me.x) / time, vy: -vy, time }; }
            const t = clock - wind; me.motion = 'jump'; me.x = start.x + toss.vx * t; me.y = start.y + toss.vy * t + GRAVITY * t * t / 2; if (t >= toss.time) { me.x = leg.x; stand(leg.on); me.bounce = -1.6; next(); }
          }
        } else if (leg?.kind === 'climb') {
          me.motion = 'climb'; face = (me.x < (world.left + world.right) / 2 ? 1 : -1) * 1.25; const dy = 78 * dt * Math.min(1, clock * 3); me.y -= dy; me.walked += dy / UNIT; if (me.y <= goal + 26) next();
        } else if (leg?.kind === 'fly') {
          const dx = leg.x - me.x, dy = (Math.abs(dx) > 70 ? goal - 70 : goal) - me.y, top = SPEED[leg.way ?? 'fly'], soft = Math.min(1, dt * 3.4) * Math.min(1, clock * 1.6); me.vx += (clamp(dx * 2.6, -top, top) - me.vx) * soft; me.vy += (clamp(dy * 2.6, -top, top * 0.7) - me.vy) * soft;
          me.x += me.vx * dt; me.y = Math.max(world.top + 130, me.y + me.vy * dt); me.motion = leg.way === 'broom' ? 'broom' : 'fly'; me.speed = Math.hypot(me.vx, me.vy) / UNIT; face = clamp(me.vx * 0.006, -1.2, 1.2) || aim;
          if (Math.abs(dx) < 9 && Math.abs(goal - me.y) < 7) { me.x = leg.x; stand(leg.on); me.vx = 0; next(); }
        } else if (leg?.kind === 'float') {
          me.motion = clock < 0.16 ? 'land' : 'float'; if (clock > 0.16) { me.vy += ((clock < 0.4 ? -160 : 105) - me.vy) * Math.min(1, dt * 5); me.y += me.vy * dt; me.x += clamp((leg.x - me.x) * 1.6, -120, 120) * dt; } face = clamp((leg.x - me.x) * 0.01, -0.6, 0.6);
          if (me.y >= goal) { stand(leg.on); next(); }
        } else if (leg?.kind === 'hang' && ledge) { // a jump up to the lower edge, a swing, and a drop
          const grip = ledge.bottom + REACH; me.motion = clock < 0.16 ? 'land' : 'hang'; face = 2.7;
          if (clock > 0.16) me.y += (grip - me.y) * Math.min(1, dt * 11); if (clock > (leg.for ?? 3)) { legs.shift(); me.air = true; me.on = null; me.vy = 0; }
        } else if (dust < 0.42) { me.motion = 'land'; me.speed = dust; }
      }
      me.x = clamp(me.x, world.left + (me.held ? 0 : EDGE), world.right - (me.held ? 0 : EDGE));
      perched += ((!me.motion && act === 'perch' ? 1 : 0) - perched) * Math.min(1, dt * 9); me.sink = perched < 0.004 ? 0 : perched * 1.1 * UNIT;
      me.bounce += (-me.squash * 420 - me.bounce * 13) * dt; me.squash += me.bounce * dt; if (Math.abs(me.squash) + Math.abs(me.bounce) < 0.004) me.squash = me.bounce = 0;
      me.turn += (face - me.turn) * Math.min(1, dt * 7); return event;
    },
  };
  return me;
}
