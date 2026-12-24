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
  it('ignores a damaged or hostile memory', () => {
    for (const saved of ['{', 'null', '[]', '{"bond":"x","taste":{"dance":1e9}}']) {
      const kept = JSON.parse(createMind(saved, seeded()).save());
      expect(kept.bond).toBe(0.3); expect(kept.taste.dance).toBeLessThanOrEqual(2);
    }
  });
});
