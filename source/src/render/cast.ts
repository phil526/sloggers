// Everyone on the field apart from the hero: the three bowlers, nine fielders, the keeper, the umpire and the
// non-striker. Each is moved as a Blender toy figure (tools/blender/make_players.py), posed by hand each frame;
// since 0.5.0 the toy is hidden and drives a skinned 3D character (tools/blender/make_cast.py) that copies its pose
// (CastPuppet below). Without the models, the toys show as before.

import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Assets } from './assets';
import { Person, Puppet, type PuppetPose } from './people';
import { personaIdle } from './idles';
import { FaceKit, type Mood } from './faces';
import { toonMaterial, addOutline, newSway, type Sway } from './toon';
import { motions, type MotionClip } from './motions';
import { type Fielder, fieldPositions, type BowlerDef } from '../sim/physics';

const tv = new THREE.Vector3();
const q0 = new THREE.Quaternion(), qId = new THREE.Quaternion();
const inv = new THREE.Matrix4(), cq = new THREE.Quaternion(), ca = new THREE.Vector3(), cb = new THREE.Vector3(), cc = new THREE.Vector3();

let castMat: THREE.MeshLambertMaterial | null = null;
/** One vertex-coloured material for the whole Blender cast. */
function castMaterial(): THREE.MeshLambertMaterial {
  return castMat ??= new THREE.MeshLambertMaterial({ vertexColors: true });
}

/** A skinned character that copies a (hidden) toy's pose each frame. */
export class CastPuppet {
  private readonly pose: PuppetPose = {
    hip: new THREE.Vector3(), torso: new THREE.Quaternion(), head: new THREE.Quaternion(),
    ankles: [new THREE.Vector3(), new THREE.Vector3()], knees: [new THREE.Vector3(), new THREE.Vector3()],
    hands: [new THREE.Vector3(), new THREE.Vector3()], elbows: [new THREE.Vector3(), new THREE.Vector3()],
    palmIn: true, palms: [null, null],
  };
  private readonly legS: number;
  private readonly armS: number;
  private readonly thigh: THREE.Vector3[];
  private readonly shoulder: THREE.Vector3[];

  face: FaceKit | null = null;
  /** Squash and stretch (0.8.0): a spring driven by how fast the hips go up and down. */
  private sq = 0; private sqV = 0; private lastY = NaN; private lastVy = 0; private lastT = 0;
  private readonly headQ = new THREE.Quaternion();
  private readonly headOff: THREE.Vector3;
  /** Motion clips playing (0.9.0): the newest last; each fades in over the ones below, then they drop away. */
  private readonly layers: { clip: MotionClip; t: number; w: number; lower?: boolean }[] = [];
  /** Hair and clothes (0.10.0): springs that trail the head and the hips; their lag sways the flexible parts. */
  sway: Sway | null = null;
  private readonly spr = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly sprV = [new THREE.Vector3(), new THREE.Vector3()];
  private sprOn = false;
  private readonly m3 = new THREE.Matrix3();
  private layerT = 0;

  constructor(readonly toy: Person, readonly puppet: Puppet) {
    toy.group.add(puppet.group);
    toy.root.visible = false;                 // still moved every frame: it drives the puppet
    if (toy.bat) toy.bat.visible = false;
    const r = puppet.rest;
    this.legS = r.legLen / Math.max(0.2, toy.hipJoint.y - 0.06);
    this.armS = r.armLen / Math.max(0.2, toy.armLen);
    this.thigh = [0, 1].map(i => puppet.joint(i ? 'rThigh' : 'lThigh').sub(r.hip));
    this.shoulder = r.shoulders.map(v => v.clone().sub(r.hip));
    this.headOff = puppet.joint('head').sub(r.hip);
  }

  /** Where a ball held in hand `i` (0 left, 1 right) sits, in world space: in the palm, just past the wrist. */
  palmPoint(i: number, out: THREE.Vector3): THREE.Vector3 | null {
    const hb = this.puppet.bone(i ? 'rHand' : 'lHand'), fb = this.puppet.bone(i ? 'rFore' : 'lFore');
    if (!hb || !fb) return null;
    this.puppet.group.updateMatrixWorld(true);
    hb.getWorldPosition(out); fb.getWorldPosition(ca);
    const len = out.distanceTo(ca);
    return out.addScaledVector(ca.sub(out).normalize(), -len * 0.3);
  }

  /** Build the puppet's pose from the toy's parts, in the group's space (both share it). */
  sync(time = 0, gasp = false): void {
    const t = this.toy, P = this.pose, r = this.puppet.rest;
    const mood: Mood = t.face || (gasp ? 'gasp' : '');
    t.face = '';
    if (!t.group.visible) return;
    this.face?.update(time, mood);
    t.group.updateMatrixWorld(true);
    inv.copy(t.group.matrixWorld).invert();
    const hipQ = t.root.quaternion;
    P.torso.multiplyQuaternions(hipQ, t.body.quaternion);
    P.hip.copy(t.root.position).sub(t.hipJoint).multiplyScalar(this.legS).add(r.hip);
    // heads follow the ball (0.8.0): turn the head towards t.look, up to about 60 degrees off the chest
    cq.copy(P.torso);
    if (t.look) {
      ca.copy(t.look).applyMatrix4(inv).sub(cb.copy(this.headOff).applyQuaternion(P.torso).add(P.hip));
      cc.set(0, 0, -1).applyQuaternion(P.torso);
      if (ca.lengthSq() > 1e-4) {
        ca.normalize();
        const ang = Math.acos(Math.max(-1, Math.min(1, cc.dot(ca))));
        q0.setFromUnitVectors(cc, ca);
        if (ang > 1.05) q0.slerp(qId, 1 - 1.05 / ang);
        cq.premultiply(q0);
      }
    }
    if (this.lastT === 0 || time - this.lastT > 0.5) this.headQ.copy(cq); else this.headQ.slerp(cq, 0.22);
    P.head.copy(this.headQ);
    // squash and stretch: stretch while the hips move fast up or down, squash on landing, springing back
    const dt = this.lastT ? Math.min(0.05, Math.max(0, time - this.lastT)) : 0;
    if (dt > 0) {
      const y = t.root.position.y, vy = Number.isNaN(this.lastY) ? 0 : (y - this.lastY) / dt;
      if (this.lastVy < -0.7 && vy > -0.15) this.sqV -= Math.min(2.2, -this.lastVy * 1.1);    // landed
      const want = Math.max(-0.1, Math.min(0.1, Math.abs(vy) * 0.07));
      this.sqV += ((want - this.sq) * 160 - this.sqV * 14) * dt;
      this.sq = Math.max(-0.18, Math.min(0.14, this.sq + this.sqV * dt));
      this.lastY = y; this.lastVy = vy;
    }
    this.lastT = time || this.lastT;
    this.puppet.group.scale.set(1 - this.sq * 0.5, 1 + this.sq, 1 - this.sq * 0.5);
    const L = t.hipJoint.y - 0.06;
    for (let i = 0; i < 2; i++) {
      const leg = t.legs[i];
      // the puppet's hip joint: rest offset turned with the hips
      cc.copy(this.thigh[i]).applyQuaternion(hipQ).add(P.hip);
      if (leg) {
        ca.set(0, 0, 0); leg.localToWorld(ca).applyMatrix4(inv);
        cb.set(0, -L, 0); leg.localToWorld(cb).applyMatrix4(inv);
        P.ankles[i].subVectors(cb, ca).multiplyScalar(this.legS).add(cc);
        cb.set(0, -L * 0.5, -0.8); leg.localToWorld(cb).applyMatrix4(inv);
        P.knees[i].subVectors(cb, ca).multiplyScalar(this.legS).add(cc);
      } else {
        P.ankles[i].copy(cc).setY(this.puppet.ankleHeight);
        P.knees[i].copy(cc).add(tv.set(0, -0.4, -1));
      }
      const arm = t.arms[i];
      cc.copy(this.shoulder[i]).applyQuaternion(P.torso).add(P.hip);
      const side = i === 0 ? -1 : 1;
      if (arm) {
        ca.set(0, 0, 0); arm.localToWorld(ca).applyMatrix4(inv);
        cb.copy(t.armRest[i]).multiplyScalar(t.armLen); arm.localToWorld(cb).applyMatrix4(inv);
        P.hands[i].subVectors(cb, ca).multiplyScalar(this.armS * Math.max(0.35, t.reachK[i])).add(cc);
      } else P.hands[i].copy(cc).add(tv.set(side * 0.1, -0.55, 0));
      // elbows bend out and back
      P.elbows[i].copy(cc).lerp(P.hands[i], 0.5).add(tv.set(side * 0.35, -0.25, 0.45).applyQuaternion(P.torso));
    }
    this.puppet.pose(P);
    this.motion(time);
    // over the clip: a lean into the run, a hop, and the eyes on the batter
    if (t.lean) this.puppet.bend('spine', tv.set(1, 0, 0), -t.lean);
    if (t.hop) this.puppet.liftHips(t.hop);
    if (t.roll) this.puppet.bend('spine', tv.set(0, 0, 1), t.roll);
    if (t.flick) { this.puppet.joint('rHand', ca).sub(this.puppet.joint('rFore', cb)); if (ca.lengthSq() > 1e-6) this.puppet.bend('rFore', ca.normalize(), t.flick); }
    if (t.gaze) this.puppet.aimHead(ca.copy(t.gaze).applyMatrix4(inv), 1.0, 1);
    if (time) { this.puppet.smooth(dt || 1 / 60); this.swayStep(dt); }
  }

  /** Two damped springs chase the head and the hips; how far they trail is the sway. */
  private swayStep(dt: number): void {
    const S = this.sway; if (!S || !this.mesh) return;
    const hb = this.puppet.bone('head'), pb = this.puppet.bone('hips');
    if (!hb || !pb) return;
    const H = this.toy.height || 1.5;
    for (let i = 0; i < 2; i++) {
      (i ? pb : hb).getWorldPosition(cb);
      const x = this.spr[i], v = this.sprV[i];
      if (!this.sprOn || dt <= 0) { if (!this.sprOn) { x.copy(cb); v.set(0, 0, 0); } continue; }
      const k = i ? 90 : 140, c = i ? 9 : 11;
      v.addScaledVector(cc.subVectors(cb, x), k * dt).multiplyScalar(Math.max(0, 1 - c * dt));
      x.addScaledVector(v, dt);
      cc.subVectors(x, cb);
      const max = H * (i ? 0.05 : 0.035);
      if (cc.length() > max) { cc.setLength(max); x.copy(cb).add(cc); }
      this.m3.setFromMatrix4(this.mesh.matrixWorld).invert();
      (i ? S.cloth : S.hair).value.copy(cc).multiplyScalar(i ? 1.0 : 1.3).applyMatrix3(this.m3);
    }
    this.sprOn = true;
  }
  mesh: THREE.SkinnedMesh | null = null;

  /** Blend the toy's chosen clip (toy.play) over the pose: fade in over ~0.2 s, cross-fade on a change, fade out. */
  private motion(time: number): void {
    const lib = motions; if (!lib) return;
    const t = this.toy, Ls = this.layers;
    const want = t.clipName ? lib.clips.get(t.clipName) ?? null : null;
    if (!time) {                // a mid-frame look (palmOf): show the clips as they stand, change nothing
      const top = Ls[Ls.length - 1];
      if (top && want === top.clip) top.t = t.clipT;
      if (Ls.length) this.puppet.motion(lib, Ls);
      return;
    }
    const fresh = !!time && (!this.layerT || time - this.layerT > 0.5);   // first frame, or back after a while away
    const dt = time && !fresh ? Math.min(0.1, Math.max(0, time - this.layerT)) : 0;
    if (time) this.layerT = time;
    if (fresh) Ls.length = 0;
    let top = Ls[Ls.length - 1];
    if (want) {
      if (!top || top.clip !== want) {
        if (Ls.length >= 2) Ls.shift();
        top = { clip: want, t: t.clipT, w: 0, lower: t.clipLower }; Ls.push(top);
        if (fresh) top.w = 1;                                   // no fade in from a pose nobody saw
      }
      top.t = t.clipT; top.lower = t.clipLower;
      top.w = Math.min(1, top.w + dt / 0.2);
      if (top.w >= 1 && Ls.length > 1) Ls.splice(0, Ls.length - 1);
    } else if (Ls.length) {
      for (const L of Ls) L.w = Math.max(0, L.w - dt / 0.25);
      while (Ls.length && Ls[Ls.length - 1].w <= 0) Ls.pop();
      if (Ls.length) Ls.splice(0, Ls.length - 1);
    }
    if (Ls.length) this.puppet.motion(lib, Ls);
  }
}

const MENU_CLIPS: Record<string, string> = { ravi: 'warm_up', batter: 'idle', tilly: 'dance_02', nana: 'clap' };

/** Lambert materials for the Tripo cast, one per model and tint (the nine fielders share one model, gently tinted). */
const FIELDER_TINT: Record<string, number> = { fielder: 0xffffff, fielder_b: 0xfff4ea, fielder_c: 0xf1f3ff };

/** A skinned cast member for `toy` from the model `key`, sized to the toy, or null without the model. */
function dress(assets: Assets, key: string, toy: Person, height?: number): CastPuppet | null {
  const tk = key.startsWith('fielder') ? 'fielder' : key;
  const tm = key === 'batter' ? undefined : assets.tripoModels.get(tk);
  const src = key === 'batter' ? assets.batterModel?.scene : tm?.scene ?? assets.castModels.get(key);
  if (!src) return null;
  const scene = SkeletonUtils.clone(src);
  scene.scale.set(1, 1, 1); scene.rotation.set(0, 0, 0);     // the batter's own Puppet may have turned/scaled the original
  let modelH = 1.5;
  if (key !== 'batter') { const bb = new THREE.Box3().setFromObject(scene); modelH = Math.max(0.5, bb.max.y - bb.min.y); }
  let p: Puppet;
  let sway: Sway | undefined;
  if (key === 'batter') p = new Puppet(scene, assets.batterModel!.texture, height ?? 1.72);
  else if (tm) {
    // one material each (same shader program), so each character's hair can sway on its own (0.10.0)
    sway = newSway();
    p = new Puppet(scene, tm.texture, height ?? toy.height, modelH, toonMaterial(tm.texture, FIELDER_TINT[key] ?? 0xffffff, sway));
    if (!p.makeFlex()) sway = undefined;
  } else p = new Puppet(scene, null, height ?? toy.height, modelH, castMaterial());
  if (!p.ok) return null;
  const c = new CastPuppet(toy, p);
  if (sway) { c.sway = sway; scene.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !c.mesh) c.mesh = o as THREE.SkinnedMesh; }); }
  if (tm) c.face = FaceKit.make(tk, p.bone('head'), Math.random());
  if (!key.startsWith('fielder')) addOutline(p.group, sway);   // outlines only on the people near the camera
  return c;
}

/** A soft round shadow under someone, for those outside the sun's shadow map (it only covers the middle). */
let blobMat: THREE.MeshBasicMaterial | null = null;
export function blobShadow(o: THREE.Object3D, r = 0.5): void {
  if (!blobMat) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), blobMat);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.025; m.renderOrder = 1;
  o.add(m);
}

/** Turn a Person (who faces -Z) to face along (dx, dz). */
export function faceDir(o: THREE.Object3D, dx: number, dz: number): void {
  if (Math.abs(dx) + Math.abs(dz) < 1e-6) return;
  o.rotation.y = Math.atan2(-dx, -dz);
}

export type FielderMode = 'idle' | 'ready' | 'run' | 'dive' | 'catch' | 'throw' | 'cheer' | 'despair' | 'pickup';

export class FielderView {
  readonly pos = new THREE.Vector3();
  readonly home = new THREE.Vector3();
  mode: FielderMode = 'idle';
  modeT = 0;
  diveSide = 1;
  speed = 0;
  /** Run/walk clip time from the ground covered, so the feet plant (0.10.0). */
  stepPh = 0;
  /** Strides: advance the clip by `d` metres at `cycle` metres per clip loop of `len` seconds. */
  stride(d: number, cycle: number, len: number): number { this.stepPh += d / cycle * len; return this.stepPh; }
  constructor(readonly p: Person, readonly data: Fielder, readonly seed: number) {
    this.home.set(data.pos.x, 0, data.pos.z);
    this.pos.copy(this.home);
  }
  /** Where the fielder holds the ball (world). */
  hands(out = new THREE.Vector3()): THREE.Vector3 {
    const g = this.p.group;
    g.updateMatrixWorld(true);
    const a = this.p.arms[1];
    if (!a) return out.copy(this.pos).setY(1);
    return a.localToWorld(out.copy(this.p.armRest[1]).multiplyScalar(this.p.armLen));
  }
}

export class Cast {
  readonly group = new THREE.Group();
  readonly bowlers = new Map<BowlerDef['id'], Person>();
  readonly fielders: FielderView[] = [];
  keeper: Person | null = null;
  umpire: Person | null = null;
  nonStriker: Person | null = null;
  readonly keeperHome = new THREE.Vector3(0.5, 0, 6.2);
  readonly umpireHome = new THREE.Vector3(-0.45, 0, -21.4);   // 0.10.2: a little to the leg side, out of the bowler's way
  readonly nonStrikerHome = new THREE.Vector3(-1.25, 0, -19.0);

  constructor(assets: Assets, mat: THREE.Material) {
    for (const id of ['ravi', 'tilly', 'nana'] as const) {
      const set = assets.person('SLG_' + id[0].toUpperCase() + id.slice(1));
      if (!set) continue;
      const p = new Person(set, mat, 1);
      p.group.visible = false;
      this.group.add(p.group);
      this.bowlers.set(id, p);
      this.dress(assets, id, p);
    }
    const kinds = ['SLG_Fielder_a', 'SLG_Fielder_b', 'SLG_Fielder_c'];
    const looks = ['fielder', 'fielder_b', 'fielder_c'];
    fieldPositions().forEach((f, i) => {
      const set = assets.person(kinds[i % 3]);
      if (!set) return;
      const p = new Person(set, mat, 1);
      this.dress(assets, looks[i % 3], p);
      blobShadow(p.group);
      this.group.add(p.group);
      this.fielders.push(new FielderView(p, f, i * 1.37));
    });
    const k = assets.person('SLG_Keeper');
    if (k) { this.keeper = new Person(k, mat, 1); this.group.add(this.keeper.group); this.dress(assets, 'keeper', this.keeper); }
    const u = assets.person('SLG_Umpire');
    if (u) { this.umpire = new Person(u, mat, 1); this.group.add(this.umpire.group); this.dress(assets, 'umpire', this.umpire); }
    const b = assets.person('SLG_Batter');
    if (b) {
      this.nonStriker = new Person(b, mat, 1); this.group.add(this.nonStriker.group); this.dress(assets, 'batter', this.nonStriker, 1.72);
      // 0.10.0: the non-striker carries a bat too (in the 3D character's right hand)
      const bg = b.parts.get('bat')?.geo;
      if (bg && this.puppets.some(c => c.toy === this.nonStriker)) { this.nsBat = new THREE.Mesh(bg, mat); this.nsBat.castShadow = true; this.group.add(this.nsBat); }
    }
    this.reset();
  }

  private nsBat: THREE.Mesh | null = null;
  private readonly batDown = new THREE.Vector3(0, -1, 0);
  private readonly batAt = new THREE.Vector3();

  /** The skinned characters, each copying its toy (empty when the models are missing). */
  readonly puppets: CastPuppet[] = [];

  private dress(assets: Assets, key: string, toy: Person, height?: number): void {
    try {
      const c = dress(assets, key, toy, height);
      if (c) this.puppets.push(c);
    } catch (e) { console.warn('cast model', key, e); }
  }

  /** Copy every toy's pose onto its 3D character: call once a frame, after all the posing. */
  /** What everyone's head follows (the ball in play), or null. */
  lookAt: THREE.Vector3 | null = null;
  sync(): void {
    for (const p of this.puppets) p.toy.look = this.lookAt;
    const now = performance.now() / 1000;
    const gasp = now < this.gaspUntil;
    if (this.nsBat && this.nonStriker) {
      const c = this.puppets.find(p => p.toy === this.nonStriker);
      this.nsBat.visible = this.nonStriker.group.visible;
      if (c && this.nsBat.visible) {
        c.sync(now, gasp);
        c.palmPoint(1, this.batAt);
        const fb = c.puppet.bone('rFore'), hb = c.puppet.bone('rHand');
        if (fb && hb) {
          fb.getWorldPosition(cb); hb.getWorldPosition(cc);
          // blade down and a little forward of the forearm, handle in the palm
          cc.sub(cb).normalize().add(tv.set(0, -1.3, 0)).normalize();
          this.nsBat.position.copy(this.batAt).sub(this.group.position);
          this.nsBat.quaternion.setFromUnitVectors(this.batDown, cc);
        }
      }
    }
    for (const p of this.puppets) { if (p.toy === this.nonStriker && this.nsBat?.visible) { const t = p.toy; t.clipName = ''; t.clipLower = false; t.lean = 0; t.hop = 0; t.roll = 0; t.flick = 0; t.gaze = null; continue; } p.sync(now, gasp); const t = p.toy; t.clipName = ''; t.clipLower = false; t.lean = 0; t.hop = 0; t.roll = 0; t.flick = 0; t.gaze = null; }
  }

  private gaspUntil = 0;
  /** Everyone's mouth drops open for `s` seconds (a big hit is in the air). */
  gasp(s = 0.4): void { this.gaspUntil = Math.max(this.gaspUntil, performance.now() / 1000 + s); }

  /** Data for the simulation: where the fielders stand now. */
  fieldData(): Fielder[] { return this.fielders.map(f => ({ id: f.data.id, pos: { x: f.pos.x, y: 0, z: f.pos.z } })); }

  reset(fielders = true): void {
    if (fielders) for (const f of this.fielders) { f.pos.copy(f.home); f.mode = 'idle'; f.modeT = 0; }
    if (this.keeper) { this.keeper.group.position.copy(this.keeperHome); this.keeper.group.rotation.y = 0; }
    if (this.umpire) { this.umpire.group.position.copy(this.umpireHome); faceDir(this.umpire.group, 0, 1); }
    if (this.nonStriker) { this.nonStriker.group.position.copy(this.nonStrikerHome); faceDir(this.nonStriker.group, 0, 1); }
  }

  /** The ball in a cast member's hand: the skinned character's palm (the toy's hand is only a guide). */
  palmOf(toy: Person, i: number, out: THREE.Vector3): THREE.Vector3 | null {
    const c = this.puppets.find(p => p.toy === toy);
    if (!c) return null;
    const f = toy.face;
    c.sync(0);
    toy.face = f;
    return c.palmPoint(i, out);
  }

  /** The main menu's stage (0.7.0): the three bowlers and the hero (as the non-striker) in a row on the square,
   *  idling in the golden light while the camera drifts round them. */
  static readonly STAGE = new THREE.Vector3(0, 0, -11);
  static readonly STAGE_CLIP = new URLSearchParams(location.search).get('clip');
  menuStage(t: number): void {
    const row: [Person | null | undefined, string][] = [[this.bowlers.get('ravi'), 'ravi'], [this.nonStriker, 'batter'], [this.bowlers.get('tilly'), 'tilly'], [this.bowlers.get('nana'), 'nana']];
    row.forEach(([p, who], i) => {
      if (!p) return;
      p.group.visible = true;
      p.group.position.set(Cast.STAGE.x + (i - 1.5) * 1.15, 0, Cast.STAGE.z + (i === 1 || i === 2 ? 0.35 : 0));
      faceDir(p.group, 0, 1);
      p.group.rotation.y += (i - 1.5) * -0.12;
      personaIdle(p, who as 'ravi', t, i * 1.3);
      // 0.9.0: real motion on the stage: Ravi warms up, Tilly dances, Nana claps along (?clip=name to try any clip)
      const [sc, at] = (Cast.STAGE_CLIP ?? '').split('@');     // ?clip=dive@1.9 holds one moment (testing)
      const clip = sc || MENU_CLIPS[who];
      if (clip) p.play(clip, at ? Number(at) : t + i * 1.7);
    });
  }

  showBowler(id: BowlerDef['id'] | null): Person | null {
    for (const [k, p] of this.bowlers) p.group.visible = k === id;
    return id ? this.bowlers.get(id) ?? null : null;
  }

  /** Fielders between balls: back to their marks (a jog from far, a walk from near), and as the bowler runs in they
   *  walk in a couple of steps towards the batter (`walkIn` 0..1, 0.10.0 idea 7), crouching as the ball comes. */
  updateFielders(t: number, dt: number, ballAt: THREE.Vector3 | null, crouch: boolean, walkIn = 0): void {
    for (const f of this.fielders) {
      f.modeT += dt;
      const p = f.p;
      if (f.mode === 'idle' || f.mode === 'ready') {
        // the spot: home, or up to 2.2 m in towards the batter
        cb.set(-f.home.x, 0, -f.home.z); const far = cb.length();
        cb.multiplyScalar(far > 3 ? Math.min(2.2, far * 0.15) * walkIn / far : 0).add(f.home);
        tv.subVectors(cb, f.pos); tv.y = 0;
        const d = tv.length();
        if (d > 0.05) {
          const walk = d < 3.2;
          const step = Math.min(d, dt * (walk ? (walkIn > 0 ? 1.6 : 2.4) : 7));
          f.pos.addScaledVector(tv.normalize(), step);
          if (walkIn > 0 && walk) faceDir(p.group, -f.pos.x * 0.6, -f.pos.z - 1); else faceDir(p.group, tv.x, tv.z);
          p.run(t + f.seed, walk ? 0.3 : 0.6);
          if (crouch && walkIn > 0.85) p.ready(t, f.seed);
          else if (walk) p.play('walk', f.stride(step, 1.5, 2.33)); else p.play('run', f.stride(step, 3.0, 1.25));
        } else {
          faceDir(p.group, -f.pos.x * 0.6, -f.pos.z - 1);
          if (crouch) p.ready(t, f.seed);
          else {
            personaIdle(p, 'fielder', t, f.seed);
            // 0.9.0: real idles, and every third fielder stretches and warms up between balls
            p.play(Math.round(f.seed / 1.37) % 3 === 1 ? 'warm_up' : 'idle', t + f.seed * 3);
          }
        }
      }
      p.group.position.copy(f.pos);
      if (ballAt && (f.mode === 'idle' || f.mode === 'ready')) { /* eyes on the ball: turn a little */ }
    }
  }

  /** Keeper: crouched behind the stumps; rises to take the ball. */
  updateKeeper(t: number, mode: 'crouch' | 'stand' | 'take' | 'cheer', k = 0): void {
    const p = this.keeper; if (!p) return;
    if (mode === 'cheer') { p.cheer(t); p.play('clap', t); return; }
    if (mode === 'stand') { personaIdle(p, 'keeper', t, 0.4); p.play('idle', t + 5); p.group.position.copy(this.keeperHome); p.group.rotation.y = 0; return; }
    p.rest();
    const rise = mode === 'crouch' ? 0 : mode === 'take' ? 0.6 + k * 0.4 : 1;
    p.root.position.y = p.hipJoint.y * (0.62 + 0.38 * rise);
    p.body.rotation.x = 0.3 * (1 - rise);
    p.legs[0]?.rotation.set(-0.9 * (1 - rise), 0, -0.25);
    p.legs[1]?.rotation.set(-0.9 * (1 - rise), 0, 0.25);
    const up = mode === 'take' ? 0.2 : -0.5;
    p.pointArm(0, tv.set(0.05, up, -1));
    p.pointArm(1, tv.set(-0.05, up, -1));
    p.group.position.copy(this.keeperHome);
    p.group.position.y = 0;
    p.group.rotation.y = 0;
  }

  updateUmpire(t: number, signal: 'none' | 'out' | 'four' | 'six'): void {
    const p = this.umpire; if (!p) return;
    if (signal === 'none') { personaIdle(p, 'umpire', t, 0.8); p.play('idle', t + 2.5); return; }
    p.idle(t, 3);
    if (signal === 'out') p.pointArm(1, tv.set(0.1, 1, -0.2));
    else if (signal === 'six') { p.pointArm(0, tv.set(-0.1, 1, 0)); p.pointArm(1, tv.set(0.1, 1, 0)); }
    else if (signal === 'four') { const w = Math.sin(t * 9) * 0.6; p.pointArm(1, tv.set(1, 0.1, w)); }
  }
}
