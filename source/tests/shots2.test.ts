import { describe, it, expect } from 'vitest';
import { bowl, fly, launch, play, fieldPositions, rng, BOWLERS, crossAt, CONTACT_Z, safeRuns, shotFor, grade } from '../src/sim/physics';

const field = fieldPositions();
const c = { x: 0.05, y: 0.5, z: CONTACT_Z };
const tally = (shot: Parameters<typeof launch>[0], g: Parameters<typeof launch>[1]) => {
  const out: Record<string, number> = {};
  for (let i = 0; i < 60; i++) {
    const r = rng(i * 7 + 3);
    const o = play(launch(shot, g, -1 + r() * 2, (r() - 0.5) * 0.06, c, r, field), field, null, r).outcome;
    const k = o.kind === 'fielded' ? 'F' : o.kind[0].toUpperCase();
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};

describe('0.2.0 shots', () => {
  it('shot chooser', () => {
    expect(shotFor(false, 0)).toBe('drive'); expect(shotFor(false, 1)).toBe('loft'); expect(shotFor(false, -1)).toBe('ground');
    expect(shotFor(true, 0)).toBe('slog'); expect(shotFor(true, -1)).toBe('scoop');
  });
  it('along the ground is never caught when good or perfect', () => {
    for (const g of ['perfect', 'good'] as const) expect(tally('ground', g).C ?? 0).toBe(0);
  });
  it('a perfect loft often clears the rope; a perfect scoop goes behind', () => {
    const t = tally('loft', 'perfect');
    expect((t.S ?? 0) + (t.F ?? 0) + (t.f ?? 0)).toBeGreaterThan(10);
    const r = rng(5);
    const l = launch('scoop', 'perfect', 0, 0, c, r, field);
    expect(l.vel.z).toBeGreaterThan(0);
  });
  it('power makes the ball go further', () => {
    const a = launch('slog', 'perfect', 0, 0, c, rng(1), [], 1), b = launch('slog', 'perfect', 0, 0, c, rng(1), [], 1.2);
    expect(Math.hypot(b.vel.x, b.vel.y, b.vel.z)).toBeGreaterThan(Math.hypot(a.vel.x, a.vel.y, a.vel.z));
  });
  it('a smaller window for a charged slog', () => {
    expect(grade(0.03, 'slog', 1)).toBe('perfect');
    expect(grade(0.03, 'slog', 0.6)).toBe('good');
  });
  it('footwork: stepping down meets the ball earlier', () => {
    for (const b of BOWLERS) {
      const f = fly(bowl(b.id, 1, rng(3)));
      const fwd = crossAt(f, CONTACT_Z - 0.9)!, back = crossAt(f, CONTACT_Z + 0.35)!;
      expect(fwd.t).toBeLessThan(f.contactT);
      expect(back.t).toBeGreaterThan(f.contactT);
    }
  });
  it('safe runs', () => {
    expect(safeRuns(1.5)).toEqual({ runs: 0, short: 0.5 });
    expect(safeRuns(4.4).runs).toBe(2);
    expect(safeRuns(7).runs).toBe(3);
  });
  it('angry bowlers', () => {
    const r1 = rng(9), r2 = rng(9);
    let calm = 0, mad = 0;
    for (let n = 0; n < 12; n++) { calm += bowl('ravi', n, r1).speed; mad += bowl('ravi', n, r2, 1, true).speed; }
    expect(mad).toBeGreaterThan(calm);
  });
});
