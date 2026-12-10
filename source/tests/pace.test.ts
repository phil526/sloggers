import { test, expect } from 'vitest';
import { bowl, fly, rng } from '../src/sim/physics';
// every pace setting still gives balls that arrive in reach of the bat
test('contact heights at each pace', () => {
  for (const ease of [0.76, 0.9, 1.05]) for (const id of ['ravi', 'tilly', 'nana'] as const) {
    const r = rng(7); let lo = 9, hi = -9, xl = 9, xh = -9;
    for (let n = 0; n < 60; n++) { const f = fly(bowl(id, n, r, ease)); lo = Math.min(lo, f.contact.y); hi = Math.max(hi, f.contact.y); xl = Math.min(xl, f.contact.x); xh = Math.max(xh, f.contact.x); }
    console.log(ease, id, 'y', lo.toFixed(2), hi.toFixed(2), 'x', xl.toFixed(2), xh.toFixed(2));
    expect(lo).toBeGreaterThan(-0.01); expect(hi).toBeLessThan(2.0);
  }
});
