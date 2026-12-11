// Personality idles (0.6.0): between balls each character does their own little things instead of standing still.
// Every ~7 s (offset per person) a gesture eases in, plays for a few seconds and eases out again.
//   Ravi: windmills his bowling arm, side stretches, jogs on the spot.
//   Tilly: twirls the ball in her fingers, does a little pirouette, waves.
//   Nana: pushes her glasses up, pats her bun, knits with invisible needles.
//   Fielders: wave to the crowd, stretch, hands on hips.   Keeper: claps the gloves.
//   Umpire: hands behind his back, touches his hat brim.   Non-striker: shadow-practises a drive.

import * as THREE from 'three';
import type { Person } from './people';

export type Persona = 'ravi' | 'tilly' | 'nana' | 'fielder' | 'keeper' | 'umpire' | 'batter';

const PERIOD = 7;
const v = new THREE.Vector3(), w = new THREE.Vector3(), base = [new THREE.Vector3(), new THREE.Vector3()];

const smooth = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

/** Which gesture is on now and how far in (0 when resting). */
function slot(t: number, seed: number, n: number): { g: number; k: number; u: number } {
  const T = t + seed * 3.1;
  const cyc = Math.floor(T / PERIOD), u = T / PERIOD - cyc;           // u: 0..1 through this cycle
  // rest for the first ~45% of the cycle, then the gesture with soft edges
  const k = smooth((u - 0.45) / 0.1) * (1 - smooth((u - 0.9) / 0.09));
  const g = Math.abs((cyc * 7 + Math.floor(seed * 13)) % n);
  return { g, k, u: (u - 0.45) / 0.55 };
}

/** Blend an arm from its idle direction towards `dir` (body space). */
function armTo(p: Person, i: number, dir: THREE.Vector3, k: number): void {
  p.pointArm(i, w.copy(base[i]).lerp(dir.normalize(), k));
}

/** Reach a hand towards a point in the person's own space, blended from the idle arm by k. */
function reachBlend(p: Person, i: number, pt: THREE.Vector3, k: number): void {
  if (k < 0.02) return;
  p.reachTo(i, pt);
  if (k < 0.999) {
    const reach = p.reachK[i];
    const q = p.arms[i]?.quaternion.clone();
    if (!q) return;
    // the arm's direction now, blended back towards idle
    const d = p.armRest[i].clone().applyQuaternion(q);
    p.pointArm(i, d.lerp(base[i], 1 - k).normalize());
    p.reachK[i] = 1 + (reach - 1) * k;
  }
}

export function personaIdle(p: Person, who: Persona, t: number, seed = 0): void {
  p.idle(t, seed);
  base[0].set(-0.18, -1, 0.02).normalize();
  base[1].set(0.18, -1, 0.02).normalize();
  const H = p.height, hip = p.hipJoint.y;
  switch (who) {
    case 'ravi': {
      const { g, k, u } = slot(t, seed, 3);
      if (k <= 0) return;
      if (g === 0) {          // bowling-arm windmill
        const a = u * Math.PI * 6;
        armTo(p, 1, v.set(0.25, Math.cos(a), -Math.sin(a)), k);
        p.body.rotation.y = -0.15 * k;
      } else if (g === 1) {   // side stretch, both arms overhead
        const s = Math.sin(u * Math.PI * 2);
        armTo(p, 0, v.set(-0.15 + s * 0.3, 1, 0), k);
        armTo(p, 1, v.set(0.15 + s * 0.3, 1, 0), k);
        p.body.rotation.z = -s * 0.32 * k;
      } else {                // jog on the spot, fists up
        const ph = t * 11;
        p.root.position.y = hip + Math.abs(Math.sin(ph)) * 0.06 * k;
        p.legs[0]?.rotation.set(Math.max(0, Math.sin(ph)) * -0.7 * k, 0, 0);
        p.legs[1]?.rotation.set(Math.max(0, -Math.sin(ph)) * -0.7 * k, 0, 0);
        reachBlend(p, 0, v.set(-0.16, hip + 0.42 + Math.sin(ph) * 0.06, -0.22), k);
        reachBlend(p, 1, v.set(0.16, hip + 0.42 - Math.sin(ph) * 0.06, -0.22), k);
      }
      return;
    }
    case 'tilly': {
      const { g, k, u } = slot(t, seed, 3);
      if (k <= 0) return;
      if (g === 0) {          // twirling the ball in her fingers
        const a = t * 9;
        reachBlend(p, 1, v.set(0.1 + Math.cos(a) * 0.05, hip + 0.45 + Math.sin(a) * 0.05, -0.28), k);
        p.body.rotation.y = Math.sin(t * 2) * 0.12 * k;
        p.body.rotation.x = 0.08 * k;
      } else if (g === 1) {   // a little pirouette, arms out
        p.root.rotation.y = smooth((u - 0.15) / 0.5) * Math.PI * 2;   // a full turn, so it ends where it began
        armTo(p, 0, v.set(-1, 0.25, 0), k);
        armTo(p, 1, v.set(1, 0.25, 0), k);
        p.root.position.y = hip + Math.sin(Math.min(1, u * 1.4) * Math.PI) * 0.05 * k;
      } else {                // a cheery wave
        armTo(p, 1, v.set(0.55 + Math.sin(t * 10) * 0.3, 1, -0.1), k);
        p.body.rotation.z = -0.06 * k;
      }
      return;
    }
    case 'nana': {
      const { g, k } = slot(t, seed, 3);
      if (k <= 0) return;
      if (g === 0) {          // pushes her glasses up her nose
        const nudge = Math.max(0, Math.sin(t * 5)) * 0.015;
        reachBlend(p, 1, v.set(0.02, H * 0.86 + nudge, -0.2), k);
        p.body.rotation.x = -0.05 * k;
      } else if (g === 1) {   // pats her bun
        const pat = Math.max(0, Math.sin(t * 8)) * 0.03;
        reachBlend(p, 0, v.set(-0.06, H * 0.98 + pat, 0.02), k);
      } else {                // knitting, both hands busy in front
        const a = t * 7;
        reachBlend(p, 0, v.set(-0.07, hip + 0.32 + Math.sin(a) * 0.025, -0.28), k);
        reachBlend(p, 1, v.set(0.07, hip + 0.32 - Math.sin(a) * 0.025, -0.28), k);
        p.body.rotation.x = 0.12 * k;
      }
      return;
    }
    case 'fielder': {
      const { g, k, u } = slot(t, seed, 4);
      if (k <= 0) return;
      if (g === 0) {          // waves to the crowd
        armTo(p, seed % 2 > 1 ? 0 : 1, v.set((seed % 2 > 1 ? -1 : 1) * (0.5 + Math.sin(t * 9) * 0.3), 1, 0.1), k);
      } else if (g === 1) {   // arms-overhead stretch
        armTo(p, 0, v.set(-0.1, 1, 0.05), k); armTo(p, 1, v.set(0.1, 1, 0.05), k);
        p.root.position.y = hip + Math.sin(u * Math.PI) * 0.04 * k;
      } else if (g === 2) {   // hands on hips
        reachBlend(p, 0, v.set(-0.2, hip + 0.1, 0.02), k);
        reachBlend(p, 1, v.set(0.2, hip + 0.1, 0.02), k);
      } else {                // swings the arms to stay loose
        const s = Math.sin(t * 6);
        armTo(p, 0, v.set(-0.3, -0.6, s), k); armTo(p, 1, v.set(0.3, -0.6, s), k);
        p.body.rotation.y = s * 0.25 * k;
      }
      return;
    }
    case 'keeper': {
      const { g, k } = slot(t, seed, 2);
      if (k <= 0) return;
      if (g === 0) {          // claps the gloves together
        const c = Math.max(0, Math.sin(t * 12));
        reachBlend(p, 0, v.set(-0.02 - c * 0.12, hip + 0.35, -0.3), k);
        reachBlend(p, 1, v.set(0.02 + c * 0.12, hip + 0.35, -0.3), k);
      } else {                // knee bends
        const b = Math.abs(Math.sin(t * 4));
        p.root.position.y = hip - b * 0.15 * k;
        p.legs[0]?.rotation.set(-b * 0.5 * k, 0, -0.1); p.legs[1]?.rotation.set(-b * 0.5 * k, 0, 0.1);
      }
      return;
    }
    case 'umpire': {
      const { g, k } = slot(t, seed, 2);
      // hands behind the back most of the time
      reachBlend(p, 0, v.set(-0.08, hip + 0.05, 0.16), 1);
      reachBlend(p, 1, v.set(0.08, hip + 0.05, 0.16), 1);
      if (k <= 0) return;
      if (g === 0) reachBlend(p, 1, v.set(0.05, H * 0.9, -0.18), k);      // touches his hat brim
      else p.body.rotation.y = Math.sin(t * 1.5) * 0.25 * k;               // looks round the field
      return;
    }
    case 'batter': {
      const { g, k, u } = slot(t, seed, 2);
      if (k <= 0) return;
      if (g === 0) {          // shadow-practises a drive
        const a = Math.sin(u * Math.PI * 2) * 0.9;
        const hand = v.set(0.12 + Math.sin(a) * 0.35, hip + 0.25 - Math.cos(a) * 0.15, -0.2 - Math.cos(a) * 0.1);
        reachBlend(p, 0, hand.clone().add(w.set(-0.04, 0.08, 0)), k);
        reachBlend(p, 1, hand, k);
        p.body.rotation.y = -a * 0.3 * k;
      } else {                // stretches the back, hands on hips
        reachBlend(p, 0, v.set(-0.2, hip + 0.08, 0.04), k);
        reachBlend(p, 1, v.set(0.2, hip + 0.08, 0.04), k);
        p.body.rotation.x = -0.18 * k;
      }
      return;
    }
  }
}
