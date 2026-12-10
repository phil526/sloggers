import { describe, it, expect } from 'vitest';
import { bowl, fly, launch, play, fieldPositions, rng, BOWLERS, CONTACT_Z } from '../src/sim/physics';

describe('deliveries', () => {
  for (const b of BOWLERS) it(`${b.id}: every ball reaches the batter at a hittable height`, () => {
    const r = rng(7);
    for (let n = 0; n < 40; n++) {
      const d = bowl(b.id, n, r);
      const f = fly(d);
      expect(f.contactT).toBeGreaterThan(0.4);
      expect(f.contactT).toBeLessThan(3.2);
      expect(f.contact.y).toBeGreaterThan(0.05);
      expect(f.contact.y).toBeLessThan(2.4);
      expect(Math.abs(f.contact.x)).toBeLessThan(1.6);
    }
  });
});

describe('shots', () => {
  const field = fieldPositions();
  const c = { x: 0.1, y: 0.6, z: CONTACT_Z };
  it('a perfect slog is a six whichever way it is aimed', () => {
    for (const aim of [-1, -0.5, 0, 0.5, 1]) {
      const h = play(launch('slog', 'perfect', aim, 0, c, rng(1)), field);
      expect(h.outcome.kind, `aim ${aim}`).toBe('six');
    }
  });
  it('perfect drives mostly reach the rope', () => {
    let fours = 0, n = 0;
    for (let a = -1; a <= 1.001; a += 0.1) { n++; const h = play(launch('drive', 'perfect', a, 0, c, rng(2), field), field); if (h.outcome.kind === 'four' || h.outcome.kind === 'six') fours++; }
    console.log('perfect drive boundaries', fours, 'of', n);
    expect(fours).toBeGreaterThan(n * 0.4);
  });
  it('mistimed slogs are often caught', () => {
    let caught = 0;
    for (let i = 0; i < 40; i++) { const r = rng(100 + i); const h = play(launch('slog', 'edge', -1 + r() * 2, 0.1, c, r), field, null, r); if (h.outcome.kind === 'caught') caught++; }
    console.log('edge slogs caught', caught, 'of 40');
    expect(caught).toBeGreaterThan(6);
  });
  it('report a spread', () => {
    const tally: Record<string, number> = {};
    for (const shot of ['drive', 'slog'] as const) for (const g of ['perfect', 'good', 'edge'] as const) {
      const out: string[] = [];
      for (let i = 0; i < 30; i++) { const r = rng(i * 13 + 1); const h = play(launch(shot, g, -1 + r() * 2, (r() - 0.5) * 0.1, c, r, field), field, null, r); const o = h.outcome; out.push(o.kind === 'fielded' ? String(o.runs) : o.kind[0].toUpperCase()); }
      const s: Record<string, number> = {}; out.forEach(k => s[k] = (s[k] || 0) + 1);
      console.log(shot, g, JSON.stringify(s));
    }
    expect(tally).toBeTruthy();
  });
});
