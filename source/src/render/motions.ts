// Real motion clips (0.9.0): Tripo Studio's ready-made motions (run, dive, catch, throw, cheer, clap, dance...),
// applied free to the umpire in Philip's Tripo account, exported as one GLB and baked by tools/tripo/bake_motions.py
// into assets/anim/slg_motions.bin: for each body bone and frame, its world rotation relative to the bind pose.
// Puppet.motion() (people.ts) puts them onto any of the rigged characters, so every cast member can use every clip.

import * as THREE from 'three';

export interface MotionClip {
  readonly name: string;
  readonly frames: number;
  readonly len: number;
  readonly loop: boolean;
  /** frames x bones x 4, int16 quaternions */
  readonly q: Int16Array;
  /** frames x 3, hips offset from the bind pose / bind hip height * 8192 */
  readonly h: Int16Array;
}

export interface MotionLib {
  readonly bones: string[];
  /** each bone's bind direction (towards its child) in the source rig */
  readonly dirs: THREE.Vector3[];
  readonly fps: number;
  readonly clips: Map<string, MotionClip>;
}

export function parseMotions(buf: ArrayBuffer): MotionLib | null {
  const dv = new DataView(buf);
  if (buf.byteLength < 8 || String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'SLGM') return null;
  const jl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl))) as {
    bones: string[]; dirs: number[][]; fps: number; clips: { name: string; frames: number; len: number; loop: boolean }[];
  };
  const B = head.bones.length;
  let off = 8 + jl;
  const clips = new Map<string, MotionClip>();
  for (const c of head.clips) {
    const q = new Int16Array(buf, off, c.frames * B * 4); off += q.byteLength;
    const h = new Int16Array(buf, off, c.frames * 3); off += h.byteLength;
    clips.set(c.name, { ...c, q, h });
  }
  return { bones: head.bones, dirs: head.dirs.map(d => new THREE.Vector3(d[0], d[1], d[2])), fps: head.fps, clips };
}

/** The loaded clips, set once by Assets.load (null without the file: everyone keeps the hand-made poses). */
export let motions: MotionLib | null = null;
export function setMotions(m: MotionLib | null): void { motions = m; }

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
const va = new THREE.Vector3();

/** How a looping clip cut short in the bake wraps round: the last half second blends into the start. */
const WRAP = 0.45;

function frameAt(c: MotionClip, t: number): number {
  // returns a fractional frame
  const f = (c.frames - 1) * Math.max(0, Math.min(1, t / Math.max(1e-6, c.len)));
  return f;
}

function readQ(c: MotionClip, B: number, f: number, b: number, out: THREE.Quaternion): THREE.Quaternion {
  const i0 = Math.floor(f), i1 = Math.min(c.frames - 1, i0 + 1), u = f - i0;
  const a = (i0 * B + b) * 4, z = (i1 * B + b) * 4, q = c.q;
  qa.set(q[a], q[a + 1], q[a + 2], q[a + 3]);
  qb.set(q[z], q[z + 1], q[z + 2], q[z + 3]);
  if (qa.dot(qb) < 0) qb.set(-qb.x, -qb.y, -qb.z, -qb.w);
  out.set(qa.x + (qb.x - qa.x) * u, qa.y + (qb.y - qa.y) * u, qa.z + (qb.z - qa.z) * u, qa.w + (qb.w - qa.w) * u);
  return out.normalize();
}

function readH(c: MotionClip, f: number, out: THREE.Vector3): THREE.Vector3 {
  const i0 = Math.floor(f), i1 = Math.min(c.frames - 1, i0 + 1), u = f - i0, h = c.h;
  out.set(h[i0 * 3] + (h[i1 * 3] - h[i0 * 3]) * u, h[i0 * 3 + 1] + (h[i1 * 3 + 1] - h[i0 * 3 + 1]) * u, h[i0 * 3 + 2] + (h[i1 * 3 + 2] - h[i0 * 3 + 2]) * u);
  return out.multiplyScalar(1 / 8192);
}

/** Sample bone `b` of clip `c` at time `t` (looping clips wrap, others hold the last frame). */
export function sampleBone(lib: MotionLib, c: MotionClip, t: number, b: number, out: THREE.Quaternion): THREE.Quaternion {
  const B = lib.bones.length;
  if (!c.loop) return readQ(c, B, frameAt(c, t), b, out);
  const L = c.len, tm = ((t % L) + L) % L;
  readQ(c, B, frameAt(c, tm), b, out);
  if (tm > L - WRAP) {
    const u = (tm - (L - WRAP)) / WRAP;
    readQ(c, B, frameAt(c, tm - (L - WRAP)), b, qc);
    out.slerp(qc, u * u * (3 - 2 * u));
  }
  return out;
}

export function sampleHips(c: MotionClip, t: number, out: THREE.Vector3): THREE.Vector3 {
  if (!c.loop) return readH(c, frameAt(c, t), out);
  const L = c.len, tm = ((t % L) + L) % L;
  readH(c, frameAt(c, tm), out);
  if (tm > L - WRAP) {
    const u = (tm - (L - WRAP)) / WRAP;
    readH(c, frameAt(c, tm - (L - WRAP)), va);
    out.lerp(va, u * u * (3 - 2 * u));
  }
  return out;
}
