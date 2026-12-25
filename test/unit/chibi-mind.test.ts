import { describe, expect, it } from 'vitest';
import { createMind } from '../../frontend/src/lib/chibiMind';

const seeded = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const scene = { hour: 14, idle: 0, path: '/', pointer: true };

describe('chibi mind', () => {
  it('gets annoyed, then angry when poked, and forgives after pats', () => {
    const mind = createMind(null, seeded()), moods: string[] = [];
    for (let i = 0; i < 8; i++) { mind.touch('boop'); moods.push(mind.mood()); }
    expect(moods[0]).not.toBe('angry'); expect(moods).toContain('annoyed'); expect(moods.at(-1)).toBe('angry');
    for (let i = 0; i < 4; i++) mind.touch('pat');
    expect(['happy', 'calm']).toContain(mind.mood());
  });
  it('cools down by herself and is dizzy only for a moment', () => {
    const mind = createMind(null, seeded());
    for (let i = 0; i < 8; i++) mind.touch('tickle');
    mind.tick(90); expect(mind.mood()).not.toMatch(/ang|ann/);
    expect(mind.touch('crash').act).toBe('dizzy'); expect(mind.mood()).toBe('dizzy'); mind.tick(4); expect(mind.mood()).not.toBe('dizzy');
  });
  it('varies what she says and does', () => {
    const mind = createMind(null, seeded()), said = Array.from({ length: 4 }, () => mind.touch('pat').say);
    expect(new Set(said).size).toBe(4);
    const did = Array.from({ length: 40 }, () => { mind.tick(6); return mind.next(scene).act; });
    expect(new Set(did).size).toBeGreaterThan(6);
  });
  it('sleeps more when tired at night, and learns which activities you like', () => {
    const count = (hour: number, idle: number) => { const mind = createMind(null, seeded()); return Array.from({ length: 200 }, () => { mind.feel.energy = 0.3; return mind.next({ ...scene, hour, idle }).act; }).filter(act => act === 'sleep').length; };
    expect(count(2, 200)).toBeGreaterThan(count(14, 0) * 2);
    const mind = createMind(null, seeded());
    for (let i = 0; i < 60; i++) if (mind.next(scene).act === 'dance') mind.touch('pat');
    expect(JSON.parse(mind.save()).taste.dance).toBeGreaterThan(1.2);
  });
  it('changes form slowly: hours of simulated time apart, not seconds, and never while travelling or angry', () => {
    let changes = 0; const gaps: number[] = [];
    for (const seed of [3, 11, 29, 47]) {
      const mind = createMind(null, seeded(seed)); let since = 0, worn = mind.wearing();
      for (let t = 0; t < 4 * 3600; t += 6) { mind.tick(6); since += 6; const plan = mind.next({ ...scene, hour: (14 + Math.floor(t / 3600)) % 24 }); expect(plan.wear !== undefined).toBe(plan.act === 'shift'); if (mind.wearing() !== worn) { gaps.push(since); since = 0; changes += 1; worn = mind.wearing(); } }
    }
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8 * 60); expect(changes / 16).toBeGreaterThan(0.5); expect(changes / 16).toBeLessThan(6);
  });
  it('keeps her form and bond, notices how long you were away, and speaks with the voice of her form', () => {
    const day = Date.UTC(2026, 11, 25, 12), saved = JSON.stringify({ bond: 0.8, wear: 'witch', seen: day - 4 * 86400e3 }), mind = createMind(saved, seeded(), day);
    expect(mind.wearing()).toBe('witch'); expect(mind.greet().say).toContain('4 days'); expect(mind.remark('Frieren')).toMatch(/Frieren/);
    expect(new Set(Array.from({ length: 30 }, () => mind.touch('boop').say)).size).toBeGreaterThan(8);
  });
  it('acts on her needs and only plans what is possible', () => {
    const thirsty = createMind(null, seeded(5)); let drinks = 0; for (let i = 0; i < 60; i++) { thirsty.needs.thirst = 1; if (thirsty.next(scene).act === 'drink') drinks += 1; } expect(drinks).toBeGreaterThan(6);
    const mind = createMind(null, seeded(9)), plans = Array.from({ length: 300 }, () => { mind.tick(5); const plan = mind.next({ ...scene, places: 0, roam: false }); return { ...plan, form: mind.wearing() }; });
    expect(plans.some(plan => ['perch', 'visit', 'knock', 'push', 'hang', 'out'].includes(plan.go ?? ''))).toBe(false); expect(plans.some(plan => plan.act === 'cast' && !['mage', 'witch'].includes(plan.form))).toBe(false);
    const outside = Array.from({ length: 400 }, () => { mind.tick(5); return mind.next({ ...scene, places: 4, outside: true }); }); expect(outside.some(plan => plan.go === 'home')).toBe(true); expect(outside.some(plan => plan.go === 'knock' || plan.go === 'push')).toBe(false);
  });
  it('ignores a damaged or hostile memory', () => {
    for (const saved of ['{', 'null', '[]', '{"bond":"x","taste":{"dance":1e9}}']) {
      const kept = JSON.parse(createMind(saved, seeded()).save());
      expect(kept.bond).toBe(0.3); expect(kept.taste.dance).toBeLessThanOrEqual(2);
    }
  });
});
