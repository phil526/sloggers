// Signature celebrations (0.8.0). Each bowler has their own when they take a wicket, the fielder who holds a catch
// runs off with the ball held high, and the batter has their own for a six (in batter.ts keys).
//   Ravi: the aeroplane, arms out, banking round in a loop.
//   Tilly: twirls on the spot with little hops, arms up.
//   Nana: a jig, kicking her heels and pumping a fist.
// `k` is seconds since the celebration began; the caller owns where the person stands (`at`, facing `yaw`).

import * as THREE from 'three';
import type { Person } from './people';

const v = new THREE.Vector3();

export function celebrate(p: Person, who: string, k: number, at: THREE.Vector3, yaw: number): void {
  p.rest();
  p.face = 'grin';
  const run = (sp: number, ph: number) => {
    p.legs[0]?.rotation.set(Math.sin(ph) * sp, 0, 0);
    p.legs[1]?.rotation.set(-Math.sin(ph) * sp, 0, 0);
    p.root.position.y = p.hipJoint.y + Math.abs(Math.sin(ph)) * 0.07 * sp;
  };
  if (who === 'ravi') {
    // a loop of about 2.6 m across, banking into the turn like a plane
    const a = Math.min(1, k / 0.4) * k * 2.2, r = 1.3;
    p.group.position.set(at.x + Math.sin(a) * r, 0, at.z + (1 - Math.cos(a)) * r);
    p.group.rotation.y = yaw - a;
    run(0.8, k * 13);
    p.body.rotation.z = -0.4 * Math.min(1, k / 0.4);
    p.body.rotation.x = -0.1;
    p.pointArm(0, v.set(-1, 0.08, 0.1));
    p.pointArm(1, v.set(1, 0.08, 0.1));
  } else if (who === 'tilly') {
    const hop = Math.abs(Math.sin(k * 7));
    p.group.position.copy(at);
    p.group.rotation.y = yaw + k * 5.5;
    p.root.position.y = p.hipJoint.y + hop * 0.14;
    p.legs[0]?.rotation.set(-hop * 0.5, 0, -0.1);
    p.legs[1]?.rotation.set(hop * 0.2, 0, 0.1);
    p.pointArm(0, v.set(-0.35, 1, 0));
    p.pointArm(1, v.set(0.35, 1, 0));
  } else if (who === 'nana') {
    const ph = k * 9, kick = Math.sin(ph);
    p.group.position.copy(at);
    p.group.rotation.y = yaw + Math.sin(k * 2.2) * 0.4;
    p.root.position.y = p.hipJoint.y + Math.abs(kick) * 0.06;
    p.body.rotation.z = Math.sin(ph) * 0.12;
    p.legs[0]?.rotation.set(Math.max(0, kick) * 0.7, 0, 0);
    p.legs[1]?.rotation.set(Math.max(0, -kick) * 0.7, 0, 0);
    // fist pumps: the right arm punches up on the beat, the left hand on her hip
    const pump = 0.5 + 0.5 * Math.sin(k * 6);
    p.pointArm(1, v.set(0.5 - pump * 0.25, -0.3 + pump * 1.3, -0.5 + pump * 0.4));
    p.reachK[1] = 0.7 + pump * 0.3;
    p.root.position.y += Math.abs(Math.sin(k * 6)) * 0.05;
    p.pointArm(0, v.set(-0.8, -0.6, 0.3));
    p.reachK[0] = 0.55;
  } else {
    // a fielder with a catch: ball held high, jogging
    p.group.position.copy(at);
    p.group.rotation.y = yaw;
    run(0.5, k * 11);
    p.pointArm(1, v.set(0.15, 1, -0.1));
    p.pointArm(0, v.set(-0.5, 0.2 + Math.max(0, Math.sin(k * 8)) * 0.8, -0.3));
  }
}
