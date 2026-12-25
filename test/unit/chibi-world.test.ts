import { describe, expect, it } from 'vitest';
import { RUNG, rungHold, step } from '../../frontend/src/lib/chibiPose';
import { createBody, route, type World } from '../../frontend/src/lib/chibiWorld';

const world = (): World => ({ left: 0, right: 1400, top: 0, bottom: 900, ledges: [{ id: 'low', left: 300, right: 600, top: 830, bottom: 880 }, { id: 'card', left: 300, right: 500, top: 560, bottom: 800 }, { id: 'high', left: 900, right: 1200, top: 260, bottom: 500 }] });
const kinds = (from: Parameters<typeof route>[0], to: Parameters<typeof route>[1]) => route(from, to, world()).map(leg => leg.kind);
const run = (body: ReturnType<typeof createBody>, place: World, seconds: number, seen = new Set<string>()) => { let event; for (let t = 0; t < seconds; t += 1 / 60) { event = body.step(1 / 60, place) ?? event; if (body.motion) seen.add(body.motion); } return event; };

describe('chibi world', () => {
  it('chooses how to travel by height: hop, ladder, jetpack, and a jump or umbrella down', () => {
    const floor = { x: 100, y: 900, on: null };
    expect(kinds(floor, { x: 700, on: null })).toEqual(['go']); expect(kinds(floor, { x: 400, on: 'low' })).toEqual(['go', 'hop']);
    expect(kinds(floor, { x: 400, on: 'card' })).toEqual(['go', 'climb', 'hop']); expect(kinds(floor, { x: 1000, on: 'high' })).toEqual(['fly']);
    expect(kinds({ x: 400, y: 830, on: 'low' }, { x: 420, on: null })).toEqual(['hop']); expect(kinds({ x: 400, y: 560, on: 'card' }, { x: 900, on: null })).toEqual(['float', 'go']);
  });
  it('really gets there, whatever the way', () => {
    for (const on of ['low', 'card', 'high']) {
      const body = createBody(100, 900), place = world(), seen = new Set<string>(), ledge = place.ledges.find(item => item.id === on)!;
      body.go({ x: ledge.left + 90, on }, place); expect(run(body, place, 14, seen)).toBe('arrived');
      expect([body.on, body.y, body.x]).toEqual([on, ledge.top, ledge.left + 90]); expect(body.busy()).toBe(false);
      body.go({ x: 700, on: null }, place); run(body, place, 14); expect([body.on, body.y]).toEqual([null, 900]);
    }
  });
  it('rides a moving platform and falls when it disappears', () => {
    const body = createBody(100, 900), place = world(); body.go({ x: 400, on: 'low' }, place); run(body, place, 8);
    Object.assign(place.ledges[0], { left: 340, right: 640, top: 800 }); run(body, place, 0.1); expect([body.x, body.y]).toEqual([440, 800]);
    place.ledges.splice(0, 1); expect(run(body, place, 3)).toMatch(/soft|hard/); expect([body.on, body.y]).toEqual([null, 900]);
  });
  it('bounces when thrown and always stays in her room', () => {
    for (const [vx, vy] of [[2200, -2200], [-2200, 900], [0, -2200]]) { const body = createBody(700, 400), place = world(); body.grab(); body.release(vx, vy); expect(run(body, place, 9)).toMatch(/soft|hard/); expect(body.x).toBeGreaterThanOrEqual(24); expect(body.x).toBeLessThanOrEqual(1376); expect(body.air).toBe(false); }
  });
  it('plants each foot: while it is down it moves back exactly as far as she moves on', () => {
    for (let k = 0; k < 200; k++) { const a = step(k * 0.013, 0, 0.98, 0.6, 0.1), b = step(k * 0.013 + 0.001, 0, 0.98, 0.6, 0.1); if (a.down && b.down && b.z < a.z) expect(a.z - b.z).toBeCloseTo(0.001, 6); }
    expect([0, 1].map(side => step(0.2, side, 0.98, 0.6, 0.1).down)).toContain(true);
  });
  it('holds a rung still while climbing past it', () => {
    const a = rungHold(0.1, 0, 2), b = rungHold(0.15, 0, 2); expect(a.away).toBe(0); expect(a.y - b.y).toBeCloseTo(0.05, 6); expect(rungHold(RUNG * 2, 0, 2).y).toBeCloseTo(2, 6);
  });
});
