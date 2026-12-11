// The hero batter: the rigged 3D model (Higgsfield/Meshy, like RUSH HOUR's rider) posed every frame by working
// out where the bat, hands and feet should be, with the Blender toy batter as a stand-in if the model can't load.
//
// The bat is placed first (grip position G and blade direction D, in world space), the hands go on the handle and
// the arms reach for them. Poses blend from one key to the next, so a swing can start from wherever the bat is.

import * as THREE from 'three';
import { motions } from './motions';
import { addOutline } from './toon';
import type { Assets } from './assets';
import { Person, Puppet, type PuppetPose } from './people';

/** Where the batter stands (feet), just leg side of the stumps, behind the popping crease. */
export const BAT_SPOT = new THREE.Vector3(-0.44, 0, -1.12);
/** Turned to face the off side, opened 30 degrees towards the bowler. */
export const BAT_YAW = -Math.PI / 3;
const SWEET = 0.56;                     // grip to the middle of the bat

export interface Key {
  G: THREE.Vector3;                     // grip, world offset from BAT_SPOT
  D: THREE.Vector3;                     // blade direction (grip to toe), world, unit
  face: THREE.Vector3;                  // which way the face points (world), roughly
  twist: number;                        // chest turn (radians, + opens towards the bowler)
  lean: number;                         // forward lean
  stride: number;                       // 0 stance, 1 front foot down the pitch, -1 front foot cleared to leg
  crouch: number;
}

const n3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
const key = (G: [number, number, number], D: [number, number, number], twist: number, lean: number, stride = 0, crouch = 0.06, face: [number, number, number] = [0, 0, -1]): Key =>
  ({ G: new THREE.Vector3(...G), D: n3(...D), face: n3(...face), twist, lean, stride, crouch });

export const KEYS = {
  stance: key([0.3, 0.74, -0.06], [0.3, -0.9, 0.22], -0.12, 0.28),
  backlift: key([0.14, 1.12, 0.26], [0.22, 0.72, 0.66], -0.38, 0.22, 0, 0.1),
  leave: key([-0.02, 1.42, 0.2], [0.12, 0.92, 0.36], -0.2, 0.05, 0.4, 0.05),
  followDrive: key([-0.18, 1.5, -0.38], [0.12, 0.74, 0.62], 0.55, 0.1, 1, 0.12),
  followSlog: key([-0.42, 1.3, 0.04], [-0.55, 0.5, 0.68], 1.15, 0.0, -1, 0.1),
  windup: key([0.22, 1.32, 0.34], [0.35, 0.8, 0.5], -0.55, 0.18, -0.15, 0.16),
  followLoft: key([-0.12, 1.75, -0.2], [0.1, 0.9, 0.42], 0.6, -0.05, 1, 0.08),
  followGround: key([-0.1, 1.05, -0.62], [0.12, -0.2, -0.97], 0.35, 0.45, 1, 0.22),
  followScoop: key([0.05, 1.25, 0.3], [0.2, 0.85, 0.5], 0.0, 0.25, 0.3, 0.42),
  raise: key([-0.05, 1.78, -0.1], [0.05, 1, 0.15], 0.3, -0.1, 0, 0),
  slump: key([0.22, 0.62, 0.0], [0.25, -0.92, 0.3], 0.0, 0.55, 0, 0.04),
  // 0.8.0 shot library follow-throughs
  followPull: key([-0.38, 1.42, 0.16], [-0.35, 0.55, 0.76], 1.25, -0.02, -0.5, 0.06),
  followCut: key([0.4, 1.0, -0.34], [0.75, -0.25, -0.6], -0.3, 0.3, -0.3, 0.14),
  followFlick: key([-0.3, 1.18, -0.3], [-0.62, 0.5, 0.6], 0.85, 0.2, 0.6, 0.12),
  followCover: key([0.06, 1.6, -0.32], [0.42, 0.78, 0.46], 0.3, 0.12, 1.1, 0.14),
  // reactions
  beaten: key([0.28, 0.9, 0.04], [0.35, -0.85, 0.3], -0.25, 0.2, 0, 0.06),
  lookBack: key([0.26, 0.82, 0.1], [0.3, -0.9, 0.3], -0.9, 0.12, 0, 0.04),
  twirl: key([-0.1, 1.5, -0.2], [0.05, 1, 0.1], 0.5, -0.05, 0, 0.02),
};

/** The shot library (0.8.0): what the swing looks like, from where the ball is and which way you aim.
 *  The ball's flight still comes from the shot type; this only picks the batter's movement. */
export type ShotStyle = 'pull' | 'cut' | 'flick' | 'cover' | '';
export function styleFor(C: THREE.Vector3, shot: SwingShot, aim: number): ShotStyle {
  if (shot === 'super' || shot === 'scoop') return '';
  if (C.y > 1.05 && (shot === 'drive' || shot === 'slog' || shot === 'loft')) return aim > 0.25 ? 'cut' : 'pull';
  if (shot === 'drive' || shot === 'ground') return aim < -0.45 ? 'flick' : aim > 0.45 ? 'cover' : '';
  return '';
}
export const STYLE_LABEL: Record<Exclude<ShotStyle, ''>, string> = { pull: 'PULL', cut: 'CUT', flick: 'FLICK', cover: 'COVER DRIVE' };

export type SwingShot = 'drive' | 'loft' | 'ground' | 'slog' | 'scoop' | 'super';

/** The bat at the moment it meets the ball at `C` (world), with the batter standing at `spot`. */
export function contactKey(C: THREE.Vector3, shot: SwingShot, aim: number, spot = BAT_SPOT, style: ShotStyle = ''): Key {
  let D: THREE.Vector3, face: THREE.Vector3, twist: number, lean: number, stride: number, crouch: number;
  if (style === 'pull') {
    // back foot, horizontal bat across the chest, rolling the wrists to leg
    D = n3(0.92, -0.12, 0.18); face = n3(-0.45, 0.1, -0.88);
    twist = 0.65; lean = 0.04; stride = -0.45; crouch = 0.04;
  } else if (style === 'cut') {
    // back and across, the bat slicing down past off stump
    D = n3(0.3, -0.45, -0.84); face = n3(1, -0.15, 0.05);
    twist = -0.35; lean = 0.22; stride = -0.3; crouch = 0.1;
  } else if (style === 'flick') {
    // off the pads: straight bat, face turned to leg with the wrists
    D = n3(-0.22, -0.95, 0.08); face = n3(-0.8, 0, -0.6);
    twist = 0.35; lean = 0.36; stride = 0.9; crouch = 0.16;
  } else if (style === 'cover') {
    // big stride out to the pitch of the ball, face opened to the off side
    D = n3(0.32, -0.92, 0.1); face = n3(0.6, 0, -0.8);
    twist = 0.02; lean = 0.46; stride = 1.15; crouch = 0.2;
  } else if (shot === 'drive' || shot === 'ground' || shot === 'loft') {
    // straight bat; along the ground the face is closed over the ball, lofted it opens up
    const tilt = shot === 'ground' ? 0.22 : shot === 'loft' ? -0.12 : 0;
    D = n3(0.06 + aim * 0.18, -0.95, 0.16 + tilt);
    face = n3(aim * 0.6, shot === 'loft' ? 0.35 : shot === 'ground' ? -0.3 : 0, -1);
    twist = 0.12; lean = shot === 'ground' ? 0.5 : shot === 'loft' ? 0.26 : 0.38; stride = 1; crouch = shot === 'ground' ? 0.22 : 0.16;
  } else if (shot === 'scoop') {
    // down on one knee, the bat flat under the ball, flicking it over the keeper
    D = n3(0.75, -0.25, -0.6);
    face = n3(0, 0.85, 0.5);
    twist = -0.1; lean = 0.42; stride = 0.5; crouch = 0.4;
  } else {
    D = n3(0.82, -0.36 - 0.18 * (aim + 1) / 2, 0.12 - 0.25 * aim);
    face = n3(-0.7 + aim * 0.5, 0.15, -0.7);
    twist = 0.55; lean = 0.18; stride = -0.6; crouch = 0.1;
  }
  const G = C.clone().sub(spot).addScaledVector(D, -SWEET);
  return { G, D, face, twist, lean, stride, crouch };
}

function blend(a: Key, b: Key, k: number, out: Key): Key {
  out.G.lerpVectors(a.G, b.G, k);
  // the grip swings out in an arc rather than cutting through the body
  out.G.y += Math.sin(Math.PI * k) * 0.08 * a.G.distanceTo(b.G);
  const qa = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), a.D);
  const qb = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), b.D);
  out.D.set(0, -1, 0).applyQuaternion(qa.slerp(qb, k)).normalize();
  out.face.lerpVectors(a.face, b.face, k).normalize();
  out.twist = a.twist + (b.twist - a.twist) * k;
  out.lean = a.lean + (b.lean - a.lean) * k;
  out.stride = a.stride + (b.stride - a.stride) * k;
  out.crouch = a.crouch + (b.crouch - a.crouch) * k;
  return out;
}
const copyKey = (k: Key): Key => ({ G: k.G.clone(), D: k.D.clone(), face: k.face.clone(), twist: k.twist, lean: k.lean, stride: k.stride, crouch: k.crouch });

const ease = (k: number) => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
const easeIn = (k: number) => k * k * k;            // the downswing speeds up into the ball
const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);

type Curve = 'ease' | 'in' | 'out';

const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tq = new THREE.Quaternion(), tm = new THREE.Matrix4();

export class BatterRig {
  readonly group = new THREE.Group();
  readonly toy: Person | null;
  readonly puppet: Puppet | null;
  readonly bat: THREE.Mesh;
  readonly batGlow: THREE.Mesh;
  /** The pose now and the blend in progress. */
  readonly now: Key = copyKey(KEYS.stance);
  private from: Key = copyKey(KEYS.stance);
  private to: Key = copyKey(KEYS.stance);
  private t0 = 0; private dur = 0.001; private curve: Curve = 'ease';
  private queue: { key: Key; dur: number; curve: Curve; hold: number }[] = [];
  private holdUntil = 0;
  /** Running between the wickets (metres travelled, direction). */
  run: { on: boolean; z: number; dir: number; t: number; left: number } = { on: false, z: 0, dir: -1, t: 0, left: 99 };
  look = new THREE.Vector3(0, 1.2, -18);
  bounce = 0;                                 // a little hop (celebrating)
  private time = 0;
  readonly height: number;
  /** Where the batter stands now (footwork moves it), and where they are heading. */
  readonly spot = BAT_SPOT.clone();
  private spotTo = BAT_SPOT.clone();
  private shuffle = 0;

  constructor(assets: Assets, mat: THREE.Material) {
    const set = assets.person('SLG_Batter');
    this.toy = set ? new Person(set, mat, 1.0) : null;
    const batGeo = set?.parts.get('bat')?.geo ?? new THREE.BoxGeometry(0.11, 0.85, 0.05).translate(0, -0.42, 0);
    this.bat = new THREE.Mesh(batGeo, mat);
    this.bat.castShadow = true;
    if (this.toy?.bat) this.toy.bat.visible = false;      // the toy's own bat is replaced by ours
    // a soft golden glow round the blade while a super shot is ready
    this.batGlow = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.62, 4, 10).translate(0, -0.52, 0),
      new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.bat.add(this.batGlow);
    let puppet: Puppet | null = null;
    if (assets.batterModel) {
      puppet = new Puppet(assets.batterModel.scene, assets.batterModel.texture, 1.72);
      if (!puppet.ok) puppet = null;
      else addOutline(puppet.group);
    }
    this.puppet = puppet;
    if (puppet) this.group.add(puppet.group);
    else if (this.toy) this.group.add(this.toy.group);
    this.height = puppet ? 1.72 : this.toy?.height ?? 1.7;
    this.group.add(this.bat);
    this.place();
  }

  place(): void {
    this.spot.copy(BAT_SPOT); this.spotTo.copy(BAT_SPOT);
    this.group.position.copy(BAT_SPOT);
    this.group.rotation.set(0, BAT_YAW, 0);
    this.run.on = false;
  }

  /** Blend to `k` over `dur` seconds (then hold it for `hold`), dropping anything queued. */
  go(k: Key, dur: number, curve: Curve = 'ease', hold = 0): this {
    this.queue.length = 0;
    this.from = copyKey(this.now); this.to = copyKey(k);
    this.t0 = this.time; this.dur = Math.max(0.001, dur); this.curve = curve;
    this.holdUntil = this.time + dur + hold;
    return this;
  }

  then(k: Key, dur: number, curve: Curve = 'ease', hold = 0): this {
    this.queue.push({ key: copyKey(k), dur, curve, hold });
    return this;
  }

  /** Footwork: shuffle to a new spot (world offset along the pitch from the usual one). */
  step(dz: number): void { this.spotTo.copy(BAT_SPOT); this.spotTo.z += dz; }

  /** Swing so the bat meets the ball at `C` exactly `inT` seconds from now, then follow through. */
  swing(C: THREE.Vector3, shot: SwingShot, aim: number, inT: number): ShotStyle {
    const style = styleFor(C, shot, aim);
    const hit = contactKey(C, shot, aim, this.spotTo, style);
    this.go(hit, Math.max(0.05, inT), 'in');
    if (style) { this.then(style === 'pull' ? KEYS.followPull : style === 'cut' ? KEYS.followCut : style === 'flick' ? KEYS.followFlick : KEYS.followCover, 0.26, 'out', 0.7); return style; }
    const follow = shot === 'drive' ? KEYS.followDrive : shot === 'loft' ? KEYS.followLoft : shot === 'ground' ? KEYS.followGround : shot === 'scoop' ? KEYS.followScoop : KEYS.followSlog;
    this.then(follow, 0.26, 'out', 0.7);
    return '';
  }

  update(dt: number): void {
    this.time += dt;
    let k = Math.min(1, (this.time - this.t0) / this.dur);
    if (k >= 1 && this.queue.length && this.time >= this.holdUntil) {
      const q = this.queue.shift()!;
      this.from = copyKey(this.to); this.to = q.key;
      this.t0 = this.time; this.dur = Math.max(0.001, q.dur); this.curve = q.curve;
      this.holdUntil = this.time + q.dur + q.hold;
      k = 0;
    }
    const e = this.curve === 'in' ? easeIn(k) : this.curve === 'out' ? easeOut(k) : ease(k);
    blend(this.from, this.to, e, this.now);
    if (!this.run.on) {
      // a quick shuffle (a skip down the pitch takes about a fifth of a second)
      const d = this.spotTo.z - this.spot.z;
      this.spot.z += Math.sign(d) * Math.min(Math.abs(d), dt * 5);
      this.shuffle = Math.abs(d) > 0.01 ? Math.min(1, this.shuffle + dt * 12) : Math.max(0, this.shuffle - dt * 10);
      this.group.position.copy(this.spot);
    }
    if (this.run.on) this.poseRun(dt); else this.poseBat();
  }

  /** Where the middle of the bat is now (world). */
  sweetSpot(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.spot).add(this.now.G).addScaledVector(this.now.D, SWEET);
  }

  // ---------------------------------------------------------------- posing

  private toLocal(worldOffset: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    // world offset from BAT_SPOT into the group's space (turned by BAT_YAW, not scaled)
    return out.copy(worldOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -BAT_YAW);
  }

  private placeBat(G: THREE.Vector3, D: THREE.Vector3, face: THREE.Vector3): void {
    // local frame: +Y up the handle (-D), -Z out of the face
    const y = tv.copy(D).negate();
    const z = tv2.copy(face).negate();
    z.addScaledVector(y, -z.dot(y));
    if (z.lengthSq() < 1e-4) z.set(0, 0, 1).addScaledVector(y, -y.z);
    z.normalize();
    const x = new THREE.Vector3().crossVectors(y, z).normalize();
    tm.makeBasis(x, y, z);
    tq.setFromRotationMatrix(tm);
    this.bat.position.copy(G);
    this.bat.quaternion.copy(tq);
  }

  private poseBat(): void {
    const K = this.now;
    // everything below is in the group's space: facing -Z, the batter's left is -X
    const G = this.toLocal(K.G, new THREE.Vector3());
    const D = this.toLocal(K.D, new THREE.Vector3()).normalize();
    const F = this.toLocal(K.face, new THREE.Vector3()).normalize();
    this.placeBat(G, D, F);
    const hop = (this.bounce > 0 ? Math.abs(Math.sin(this.time * 9)) * 0.12 * this.bounce : 0) + this.shuffle * 0.07;
    const topHand = G.clone().addScaledVector(D, -0.1);
    const lowHand = G.clone().addScaledVector(D, 0.02);
    const toBowler = new THREE.Vector3(-0.866, 0, -0.5);
    const p = this.puppet;
    const hipH = p ? p.hipHeight : this.toy?.hipJoint.y ?? 0.8;
    const ank = p ? p.ankleHeight : 0.08;
    // feet: side-on, front (left) foot towards the bowler; it strides down the pitch or clears to the leg side
    const s = K.stride;
    const front = new THREE.Vector3(-0.21, ank, 0.0);
    if (s > 0) front.addScaledVector(toBowler, 0.38 * s);
    else front.add(new THREE.Vector3(-0.1, 0, 0.3).multiplyScalar(-s));
    const back = new THREE.Vector3(0.2, ank, 0.06);
    if (s < 0) back.x += 0.05 * -s;
    const hip = new THREE.Vector3((front.x + back.x) / 2 + 0.02, hipH - K.crouch + hop, (front.z + back.z) / 2 - K.lean * 0.12);
    front.y += hop; back.y += hop;
    const torso = new THREE.Quaternion().setFromEuler(new THREE.Euler(-K.lean, K.twist, s > 0 ? 0.08 * s : 0, 'YXZ'));
    // eyes on the ball (or wherever `look` is)
    const lookL = this.group.worldToLocal(tv.copy(this.look)).sub(new THREE.Vector3(0, hipH + 0.6, 0));
    const yaw = Math.max(-0.4, Math.min(1.55, Math.atan2(-lookL.x, -lookL.z)));
    const pitch = Math.max(-0.7, Math.min(0.5, Math.atan2(lookL.y, Math.hypot(lookL.x, lookL.z))));
    const head = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.7, yaw, 0, 'YXZ'));
    if (p) {
      const sh = hip.y + 0.42;
      const pose: PuppetPose = {
        hip, torso, head,
        ankles: [front, back],
        knees: [front.clone().add(new THREE.Vector3(-0.1, 0.4, -1)), back.clone().add(new THREE.Vector3(0.1, 0.4, -1))],
        hands: [topHand, lowHand],
        elbows: [
          new THREE.Vector3(-0.2, sh, 0).lerp(topHand, 0.5).add(new THREE.Vector3(-0.35, -0.45, 0.15)),
          new THREE.Vector3(0.2, sh, 0).lerp(lowHand, 0.5).add(new THREE.Vector3(0.4, -0.45, 0.2)),
        ],
      };
      p.pose(pose);
    } else if (this.toy) {
      const t = this.toy;
      t.rest();
      t.root.position.copy(hip);
      t.body.rotation.set(-K.lean, K.twist, 0, 'YXZ');
      t.legs[0]?.rotation.set(-0.25 * Math.max(0, s), 0, -0.18 - 0.2 * Math.max(0, -s));
      t.legs[1]?.rotation.set(0, 0, 0.14);
      t.reachTo(0, topHand); t.reachTo(1, lowHand);
    }
  }

  /** Running between the wickets, bat carried in the bottom hand; 0.10.0: legs on the real run clip, timed to the
   *  ground covered, and over the last metre and a half a long lunge to slide the bat in over the line. */
  private poseRun(dt: number): void {
    const r = this.run;
    r.t += dt;
    const ph = r.t * 11;
    const sl = Math.max(0, Math.min(1, 1 - r.left / 1.6)), slide = sl * sl * (3 - 2 * sl);
    this.group.position.set(BAT_SPOT.x - 0.2, 0, BAT_SPOT.z + r.z);
    this.group.rotation.set(0, r.dir < 0 ? 0 : Math.PI, 0);
    const p = this.puppet;
    const hipH = p ? p.hipHeight : this.toy?.hipJoint.y ?? 0.8;
    const ank = p ? p.ankleHeight : 0.08;
    const bob = Math.abs(Math.sin(ph)) * 0.07;
    const hip = new THREE.Vector3(0, hipH - 0.06 + bob, 0);
    const torso = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0, 0));
    const step = (o: number) => new THREE.Vector3(o * 0.16, ank + Math.max(0, Math.sin(ph + (o > 0 ? Math.PI : 0))) * 0.2, -Math.cos(ph + (o > 0 ? Math.PI : 0)) * 0.36);
    const fl = step(-1), fr = step(1);
    const handR = new THREE.Vector3(0.3, hipH + 0.1, -0.25 + Math.cos(ph) * 0.2);
    const handL = new THREE.Vector3(-0.3, hipH + 0.15, Math.cos(ph) * -0.25);
    // the bat: carried low and forward, ready to slide in
    const D = new THREE.Vector3(0.05, -0.35, -1).normalize();
    if (slide > 0) {
      // the slide: low and long, the bat arm stretched out ahead, the blade skimming the turf
      hip.y = THREE.MathUtils.lerp(hip.y, hipH * 0.72, slide); hip.z -= 0.15 * slide;
      torso.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.85, 0, 0)), slide);
      handR.lerp(new THREE.Vector3(0.22, hipH * 0.42, -0.95), slide);
      handL.lerp(new THREE.Vector3(-0.35, hipH + 0.05, 0.15), slide);
      D.lerp(new THREE.Vector3(0.05, -0.1, -1).normalize(), slide).normalize();      // the blade out along the turf
      fl.lerp(new THREE.Vector3(-0.16, ank, -0.62), slide);
      fr.lerp(new THREE.Vector3(0.16, ank + 0.06, 0.55), slide);
    }
    this.placeBat(handR, D, new THREE.Vector3(1, 0, 0));
    if (p) {
      p.pose({
        hip, torso, head: new THREE.Quaternion(),
        ankles: [fl, fr], knees: [fl.clone().add(new THREE.Vector3(0, 0.5, -1)), fr.clone().add(new THREE.Vector3(0, 0.5, -1))],
        hands: [handL, handR], elbows: [handL.clone().add(new THREE.Vector3(-0.3, 0, 0.5)), handR.clone().add(new THREE.Vector3(0.3, 0, 0.5))],
      });
      const clip = motions?.clips.get('run');
      if (clip && motions && slide < 1) {
        // the stride from the distance run (17.7 m a length), 3.3 m a loop of the clip
        const dist = r.dir < 0 ? -r.z : 17.7 + r.z;
        p.motion(motions, [{ clip, t: dist / 3.3 * clip.len, w: 1 - slide, lower: true }]);
      }
    } else if (this.toy) {
      this.toy.run(r.t, 1);
    }
  }

  setGlow(on: number): void {
    (this.batGlow.material as THREE.MeshBasicMaterial).opacity = on * (0.35 + 0.15 * Math.sin(this.time * 12));
  }
}
