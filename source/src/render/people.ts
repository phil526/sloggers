// People: Blender toy figures in parts (body, two legs, two arms, and the batter's bat), each turned about its
// joint every frame. RUSH HOUR's pedestrians are built the same way, so they work here as the crowd.
// The batter can also wear the rigged 3D model (Puppet), which copies the toy's pose onto its skeleton.

import * as THREE from 'three';
import { toonMaterial } from './toon';
import type { PartSet } from './assets';
import { type MotionLib, type MotionClip, sampleBone, sampleHips } from './motions';

const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4();

export function partMaterial(): THREE.Material {
  return new THREE.MeshLambertMaterial({ vertexColors: true });
}

export class Person {
  readonly group = new THREE.Group();          // on the ground, turned to face where the person faces
  readonly root = new THREE.Group();           // the hips: moved for crouches, bobs and dives
  readonly body: THREE.Mesh;
  readonly legs: THREE.Mesh[] = [];
  readonly arms: THREE.Mesh[] = [];
  readonly bat: THREE.Mesh | null = null;
  readonly hipJoint = new THREE.Vector3();
  readonly shoulder: THREE.Vector3[] = [];     // in body space
  readonly armRest: THREE.Vector3[] = [];      // shoulder to hand at rest, in body space (unit)
  readonly armLen: number;
  readonly legLen: number;
  readonly height: number;
  /** How far each hand reaches along its arm (1 = straight). Only the 3D puppets use it: they bend the elbow. */
  readonly reachK = [1, 1];
  /** The face this pose asks for (3D faces read it once a frame, then clear it): cheer grins, despair pouts. */
  face: '' | 'grin' | 'pout' | 'gasp' = '';
  /** Where this person's head should look (world), or null to look where the chest points (0.8.0). */
  look: THREE.Vector3 | null = null;
  /** A real motion clip for the 3D character this frame (0.9.0; motions.ts), at clipT seconds into it; '' = none.
   *  Read once a frame by Cast.sync, then cleared. The toy itself keeps its hand-made pose (the fallback). */
  clipName = '';
  clipT = 0;
  /** Legs only (the arms keep the hand-made pose), for this frame's clip. */
  clipLower = false;
  /** Extra forward lean (radians) and hip lift (metres) on top of the clip, for this frame (0.10.0). */
  lean = 0;
  hop = 0;
  /** A side-to-side roll of the upper body (Nana's waddle) and a twist of the right wrist (Tilly's flick). */
  roll = 0;
  flick = 0;
  /** Where the 3D head looks this frame, over the clip (the bowler eyeing the batter); null = leave it. */
  gaze: THREE.Vector3 | null = null;
  /** Play motion clip `name` this frame, `t` seconds in (call every frame it should show; it blends in and out). */
  play(name: string, t: number, lower = false): void { this.clipName = name; this.clipT = t; this.clipLower = lower; }

  constructor(set: PartSet, mat: THREE.Material, scale = 1) {
    const P = set.parts;
    const body = P.get('body')!;
    // where the hips are: the legs' joints if the body's own origin is on the ground (RUSH HOUR's people)
    const legL = P.get('leg_l'), legR = P.get('leg_r');
    this.hipJoint.set(0, legL ? legL.joint.y : body.joint.y, legL ? (legL.joint.z + (legR?.joint.z ?? legL.joint.z)) / 2 : body.joint.z);
    this.group.add(this.root);
    this.root.position.copy(this.hipJoint);
    this.body = new THREE.Mesh(body.geo, mat);
    this.body.position.copy(body.joint).sub(this.hipJoint);
    this.root.add(this.body);
    // the body mesh is drawn from its own origin; arms hang off a pivot at the hips so they follow the torso
    for (const [i, key] of (['leg_l', 'leg_r'] as const).entries()) {
      const L = P.get(key);
      if (!L) continue;
      const m = new THREE.Mesh(L.geo, mat);
      m.position.copy(L.joint).sub(this.hipJoint);
      this.root.add(m);
      this.legs[i] = m;
    }
    for (const [i, key] of (['arm_l', 'arm_r'] as const).entries()) {
      const A = P.get(key);
      if (!A) continue;
      const m = new THREE.Mesh(A.geo, mat);
      // shoulder in body space
      const s = A.joint.clone().sub(body.joint);
      m.position.copy(s);
      this.body.add(m);
      this.arms[i] = m;
      this.shoulder[i] = s;
      // the hand is roughly the lowest point of the arm
      A.geo.computeBoundingBox();
      const bb = A.geo.boundingBox!;
      this.armRest[i] = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.min.y + 0.08, (bb.min.z + bb.max.z) / 2).normalize();
    }
    const armGeo = P.get('arm_l')?.geo;
    this.armLen = armGeo ? (armGeo.boundingBox!.max.y - armGeo.boundingBox!.min.y) - 0.08 : 0.5;
    this.legLen = this.hipJoint.y;
    const bat = P.get('bat');
    if (bat) { this.bat = new THREE.Mesh(bat.geo, mat); this.group.add(this.bat); }
    body.geo.computeBoundingBox();
    this.height = body.geo.boundingBox!.max.y + body.joint.y;
    this.group.scale.setScalar(scale);
    this.group.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
  }

  /** Back to standing straight. */
  rest(): this {
    this.root.position.copy(this.hipJoint); this.root.rotation.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    for (const l of this.legs) l?.rotation.set(0, 0, 0);
    for (const a of this.arms) a?.quaternion.identity();
    this.reachK[0] = this.reachK[1] = 1;
    return this;
  }

  /** Point an arm (0 left, 1 right) along `dir`, given in body space. */
  pointArm(i: number, dir: THREE.Vector3): void {
    const a = this.arms[i]; if (!a) return;
    a.quaternion.setFromUnitVectors(this.armRest[i], tmpV.copy(dir).normalize());
    this.reachK[i] = 1;
  }

  /** Point an arm at a point given in the person's own space (the group's). */
  reachTo(i: number, p: THREE.Vector3): void {
    const a = this.arms[i]; if (!a) return;
    this.group.updateMatrixWorld(true);
    // the point in body space
    tmpM.copy(this.body.matrixWorld).invert();
    tmpV2.copy(p).applyMatrix4(this.group.matrixWorld).applyMatrix4(tmpM);
    tmpV2.sub(this.shoulder[i]);
    const k = Math.min(1, tmpV2.length() / Math.max(0.1, this.armLen));
    this.pointArm(i, tmpV2);
    this.reachK[i] = k;
  }

  // ---------------------------------------------------------------- common movements (t in seconds)

  /** Running (speed 0..1+), arms pumping. */
  run(t: number, speed: number): void {
    const ph = t * (7 + speed * 5), sw = Math.min(1, speed) * 0.9;
    this.rest();
    this.root.position.y = this.hipJoint.y + Math.abs(Math.sin(ph)) * 0.08 * Math.min(1, speed);
    this.body.rotation.x = -0.18 * Math.min(1, speed);
    this.legs[0]?.rotation.set(Math.sin(ph) * sw, 0, 0);
    this.legs[1]?.rotation.set(-Math.sin(ph) * sw, 0, 0);
    this.pointArm(0, tmpV.set(-0.15, -0.8, Math.sin(ph) * 0.9 * sw));
    this.pointArm(1, tmpV.set(0.15, -0.8, -Math.sin(ph) * 0.9 * sw));
  }

  idle(t: number, seed = 0): void {
    this.rest();
    const b = Math.sin(t * 2.1 + seed) * 0.012;
    this.root.position.y = this.hipJoint.y + b;
    this.body.rotation.z = Math.sin(t * 0.9 + seed) * 0.03;
    this.pointArm(0, tmpV.set(-0.18, -1, 0.02));
    this.pointArm(1, tmpV.set(0.18, -1, 0.02));
  }

  /** Fielder walking in: crouched, hands ready. */
  ready(t: number, seed = 0): void {
    this.rest();
    this.root.position.y = this.hipJoint.y - 0.12 + Math.sin(t * 3 + seed) * 0.01;
    this.body.rotation.x = 0.35;
    this.legs[0]?.rotation.set(-0.35, 0, -0.12);
    this.legs[1]?.rotation.set(-0.35, 0, 0.12);
    this.pointArm(0, tmpV.set(-0.25, -0.75, -0.6));
    this.pointArm(1, tmpV.set(0.25, -0.75, -0.6));
  }

  /** Arms up and a hop (k 0..1 through the hop). */
  cheer(t: number, seed = 0): void {
    this.rest();
    this.face = 'grin';
    const hop = Math.max(0, Math.sin(t * 9 + seed)) * 0.12;
    this.root.position.y = this.hipJoint.y + hop;
    this.pointArm(0, tmpV.set(-0.45, 1, Math.sin(t * 9 + seed) * 0.3));
    this.pointArm(1, tmpV.set(0.45, 1, -Math.sin(t * 9 + seed) * 0.3));
    this.legs[0]?.rotation.set(-hop * 2, 0, 0);
    this.legs[1]?.rotation.set(hop, 0, 0);
  }

  clap(t: number, seed = 0): void {
    this.rest();
    const c = Math.sin(t * 16 + seed) * 0.5 + 0.5;
    this.pointArm(0, tmpV.set(0.15 + c * 0.25, -0.2, -0.9));
    this.pointArm(1, tmpV.set(-0.15 - c * 0.25, -0.2, -0.9));
  }

  /** Hands on head (a six went over him, or a dropped catch). */
  despair(t: number): void {
    this.rest();
    this.face = 'pout';
    this.body.rotation.x = -0.12 + Math.sin(t * 2) * 0.03;
    this.pointArm(0, tmpV.set(0.35, 0.75, -0.25));
    this.pointArm(1, tmpV.set(-0.35, 0.75, -0.25));
  }

  /** Sitting on a bench (the crowd): thighs forward. */
  sit(): void {
    this.rest();
    this.root.position.y = this.hipJoint.y * 0.62;
    this.legs[0]?.rotation.set(-1.45, 0, 0);
    this.legs[1]?.rotation.set(-1.45, 0, 0);
    this.pointArm(0, tmpV.set(-0.1, -1, -0.5));
    this.pointArm(1, tmpV.set(0.1, -1, -0.5));
  }

  /** A full-length dive to the side (+1 his right, -1 his left), k 0..1. */
  dive(k: number, side: number): void {
    this.rest();
    const e = Math.min(1, k * 1.6);
    this.root.rotation.z = -side * e * 1.35;
    this.root.position.y = this.hipJoint.y * (1 - e * 0.55);
    this.root.position.x = side * e * 0.6;
    this.pointArm(0, tmpV.set(side * 0.3, 1, -0.4));
    this.pointArm(1, tmpV.set(side * 0.3, 1, -0.4));
    this.legs[0]?.rotation.set(0.3, 0, side * 0.2);
    this.legs[1]?.rotation.set(-0.2, 0, side * 0.3);
  }

  /** Throwing arm back then over (k 0..1). */
  throwBall(k: number): void {
    this.rest();
    const back = k < 0.45 ? k / 0.45 : 1 - (k - 0.45) / 0.55;
    this.body.rotation.y = 0.6 * back - 0.3 * (1 - back);
    this.pointArm(1, tmpV.set(0.4, 0.5 - (1 - back) * 1.2, 0.8 * back - 0.9 * (1 - back)));
    this.pointArm(0, tmpV.set(-0.6, 0.1, -0.7));
    this.legs[0]?.rotation.set(-0.5 * back, 0, 0);
    this.legs[1]?.rotation.set(0.3 * back, 0, 0);
  }
}

// ---------------------------------------------------------------- the rigged batter model (copies the toy's pose)

const WANTED: Record<string, RegExp> = {
  hips: /^(hips|pelvis)$/i,
  spine: /^spine$/i, spine1: /^spine0?1$/i, spine2: /^spine0?2$/i,
  neck: /^neck$/i, head: /^head$/i,
  lThigh: /^left(upleg|thigh)$/i, lShin: /^left(leg|shin|calf)$/i, lFoot: /^leftfoot$/i,
  rThigh: /^right(upleg|thigh)$/i, rShin: /^right(leg|shin|calf)$/i, rFoot: /^rightfoot$/i,
  lUpper: /^left(arm|upperarm)$/i, lFore: /^leftfore?arm$/i, lHand: /^lefthand$/i,
  rUpper: /^right(arm|upperarm)$/i, rFore: /^rightfore?arm$/i, rHand: /^righthand$/i,
};

/** Everything in the puppet's group space (the toy's group space too: same parent, same scale). */
export interface PuppetPose {
  hip: THREE.Vector3;
  torso: THREE.Quaternion;
  head: THREE.Quaternion;
  ankles: [THREE.Vector3, THREE.Vector3];
  knees: [THREE.Vector3, THREE.Vector3];
  hands: [THREE.Vector3, THREE.Vector3];
  elbows: [THREE.Vector3, THREE.Vector3];
  /** Turn the palms in towards the chest (the cast), or to face these directions (group space). */
  palmIn?: boolean;
  palms?: [THREE.Vector3 | null, THREE.Vector3 | null];
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const LOWER = new Set(['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']);
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const qI = new THREE.Quaternion();
const m1 = new THREE.Matrix4();

export class Puppet {
  readonly group = new THREE.Group();
  readonly ok: boolean;
  readonly triangles: number;
  ankleHeight = 0.08;
  hipHeight = 0.8;
  private bones: THREE.Bone[] = [];
  private parent: number[] = [];
  private restP: THREE.Vector3[] = []; private restQ: THREE.Quaternion[] = [];
  private mat: THREE.Matrix4[] = []; private rot: THREE.Quaternion[] = [];
  private prefix = new THREE.Matrix4(); private prefixQ = new THREE.Quaternion();
  private idx: Record<string, number> = {};
  private restRot: Record<string, THREE.Quaternion> = {};
  private palm: Record<string, THREE.Vector3> = {};

  /** `scene`: the GLB scene, standing, facing +Z; it is turned to face -Z like the toys and scaled to `legLength`. */
  /** `modelHeight`: how tall the GLB is as made (the Meshy batter is 1.5 m); `material` replaces every material (the
   *  Blender cast shares one vertex-coloured material). */
  constructor(scene: THREE.Object3D, texture: THREE.Texture | null, height: number, modelHeight = 1.5, material?: THREE.Material) {
    let skinned: THREE.SkinnedMesh | null = null, tris = 0;
    scene.traverse(o => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
      if (m.isSkinnedMesh && !skinned) skinned = m;
      m.castShadow = true;
      m.frustumCulled = false;
      const old = m.material as THREE.MeshStandardMaterial;
      m.material = material ?? toonMaterial(texture ?? old.map ?? null);
    });
    this.triangles = tris;
    const sk = skinned as THREE.SkinnedMesh | null;
    if (!sk) { this.ok = false; return; }
    this.group.add(scene);
    scene.rotation.y = Math.PI;
    const order: THREE.Bone[] = [];
    const rootBones = sk.skeleton.bones.filter(b => !(b.parent as THREE.Bone)?.isBone);
    const walk = (b: THREE.Object3D) => { if ((b as THREE.Bone).isBone) order.push(b as THREE.Bone); for (const c of b.children) walk(c); };
    rootBones.forEach(walk);
    this.bones = order;
    for (const b of order) {
      this.parent.push(order.indexOf(b.parent as THREE.Bone));
      this.restP.push(b.position.clone()); this.restQ.push(b.quaternion.clone());
      this.mat.push(new THREE.Matrix4()); this.rot.push(new THREE.Quaternion());
    }
    for (const key of Object.keys(WANTED)) {
      const i = order.findIndex(b => WANTED[key].test(b.name.replace(/[^a-z0-9]/gi, '').replace(/^mixamorig/i, '')));
      if (i >= 0) this.idx[key] = i;
    }
    const need = ['hips', 'head', 'lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot', 'lUpper', 'lFore', 'lHand', 'rUpper', 'rFore', 'rHand'];
    this.ok = need.every(k => this.idx[k] !== undefined);
    if (!this.ok) return;
    this.setPrefix(order[0]);
    this.fk();
    const P = (k: string, out = new THREE.Vector3()) => out.setFromMatrixPosition(this.mat[this.idx[k]]);
    scene.scale.multiplyScalar(height / modelHeight);
    this.setPrefix(order[0]);
    this.fk();
    this.ankleHeight = (P('lFoot').y + P('rFoot').y) / 2;
    this.hipHeight = (P('lThigh').y + P('rThigh').y) / 2;
    for (const k of Object.keys(this.idx)) this.restRot[k] = this.rot[this.idx[k]].clone();
    this.unweb(sk);
    this.skinned = sk;
    // which way each palm faces at rest, in its hand bone's space. The Tripo characters stand with their arms down
    // and out and their palms towards their legs: square to the forearm, that is away from straight up (checked
    // by eye on Ravi: with "down" the palms came out facing forwards/out when his hands were up).
    for (const [fore, hand] of [['lFore', 'lHand'], ['rFore', 'rHand']]) {
      const along = this.pos(hand, new THREE.Vector3()).sub(this.pos(fore, new THREE.Vector3())).normalize();
      const palm = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
      if (palm.lengthSq() < 0.5) palm.set(0, 0, -1);
      this.palm[hand] = palm.applyQuaternion(this.rot[this.idx[hand]].clone().invert());
    }
    // rest joints (group space) for the toy-driven cast
    const hipC = P('lThigh').add(P('rThigh')).multiplyScalar(0.5);
    this.rest = {
      hip: hipC,
      shoulders: [P('lUpper'), P('rUpper')],
      legLen: P('lThigh').distanceTo(P('lShin')) + P('lShin').distanceTo(P('lFoot')),
      armLen: P('lUpper').distanceTo(P('lFore')) + P('lFore').distanceTo(P('lHand')),
    };
  }

  rest = { hip: new THREE.Vector3(), shoulders: [new THREE.Vector3(), new THREE.Vector3()], legLen: 0.8, armLen: 0.55 };

  private setPrefix(rootBone: THREE.Bone): void {
    this.prefix.identity();
    const chain: THREE.Object3D[] = [];
    for (let o = rootBone.parent; o && o !== this.group; o = o.parent) chain.unshift(o);
    for (const o of chain) { o.updateMatrix(); this.prefix.multiply(o.matrix); }
    this.prefix.decompose(v1, this.prefixQ, v2);
  }

  private fk(from = 0): void {
    for (let i = from; i < this.bones.length; i++) {
      const b = this.bones[i], p = this.parent[i];
      m1.compose(b.position, b.quaternion, b.scale);
      if (p < 0) { this.mat[i].multiplyMatrices(this.prefix, m1); this.rot[i].multiplyQuaternions(this.prefixQ, b.quaternion); }
      else { this.mat[i].multiplyMatrices(this.mat[p], m1); this.rot[i].multiplyQuaternions(this.rot[p], b.quaternion); }
    }
  }

  private pos(key: string, out: THREE.Vector3): THREE.Vector3 { return out.setFromMatrixPosition(this.mat[this.idx[key]]); }

  private setRot(key: string, q: THREE.Quaternion): void {
    const i = this.idx[key], p = this.parent[i];
    q2.copy(p < 0 ? this.prefixQ : this.rot[p]).invert();
    this.bones[i].quaternion.multiplyQuaternions(q2, q);
    this.fk(i);
  }

  private turn(key: string, by: THREE.Quaternion): void {
    q3.multiplyQuaternions(by, this.rot[this.idx[key]]);
    this.setRot(key, q3.clone());
  }

  private point(key: string, child: string, dir: THREE.Vector3): void {
    this.pos(key, v1); this.pos(child, v2);
    v2.sub(v1).normalize();
    v3.copy(dir).normalize();
    if (v3.lengthSq() < 1e-6) return;
    q1.setFromUnitVectors(v2, v3);
    this.turn(key, q1);
  }

  private reach(a: string, b: string, c: string, target: THREE.Vector3, pole: THREE.Vector3): void {
    const root = this.pos(a, new THREE.Vector3());
    const l1 = root.distanceTo(this.pos(b, v1)), l2 = v1.distanceTo(this.pos(c, v2));
    const d = v4.subVectors(target, root);
    const dist = Math.min(Math.max(d.length(), 0.001), l1 + l2 - 0.002);
    d.normalize();
    const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const side = new THREE.Vector3().copy(pole).sub(root).addScaledVector(d, -tmpV.copy(pole).sub(root).dot(d)).normalize();
    const mid = new THREE.Vector3().copy(root).addScaledVector(d, along).addScaledVector(side, h);
    const end = new THREE.Vector3().copy(root).addScaledVector(d, dist);
    this.point(a, b, mid.sub(root));
    this.pos(b, v1);
    this.point(b, c, end.sub(v1));
  }

  pose(t: PuppetPose): void {
    if (!this.ok) return;
    for (let i = 0; i < this.bones.length; i++) { this.bones[i].position.copy(this.restP[i]); this.bones[i].quaternion.copy(this.restQ[i]); }
    this.fk();
    const spines = ['spine', 'spine1', 'spine2'].filter(k => this.idx[k] !== undefined).sort((a, b) => this.idx[a] - this.idx[b]);
    q1.slerpQuaternions(qI, t.torso, 0.35);
    this.turn('hips', q1.clone());
    for (const k of spines) {
      const share = 0.35 + 0.65 * (spines.indexOf(k) + 1) / spines.length;
      q1.slerpQuaternions(qI, t.torso, share);
      this.setRot(k, q3.multiplyQuaternions(q1, this.restRot[k]).clone());
    }
    const hi = this.idx.hips;
    this.pos('lThigh', v1).add(this.pos('rThigh', v2)).multiplyScalar(0.5);
    v3.subVectors(t.hip, v1);
    v1.setFromMatrixPosition(this.mat[hi]).add(v3);
    const p = this.parent[hi];
    m1.copy(p < 0 ? this.prefix : this.mat[p]).invert();
    this.bones[hi].position.copy(v1.applyMatrix4(m1));
    this.fk();
    q1.multiplyQuaternions(t.head, this.restRot.head);
    if (this.idx.neck !== undefined) {
      q2.multiplyQuaternions(t.torso, this.restRot.neck);
      q3.multiplyQuaternions(t.head, this.restRot.neck);
      this.setRot('neck', q2.slerp(q3, 0.5).clone());
    }
    this.setRot('head', q1);
    for (let s = 0; s < 2; s++) {
      const L = s === 0;
      const thigh = L ? 'lThigh' : 'rThigh', shin = L ? 'lShin' : 'rShin', foot = L ? 'lFoot' : 'rFoot';
      this.reach(thigh, shin, foot, t.ankles[s], t.knees[s]);
      q1.multiplyQuaternions(t.torso.clone().slerp(qI, 0.6), this.restRot[foot]);
      this.setRot(foot, q1);
      const upper = L ? 'lUpper' : 'rUpper', fore = L ? 'lFore' : 'rFore', hand = L ? 'lHand' : 'rHand';
      this.reach(upper, fore, hand, t.hands[s], t.elbows[s]);
      if (t.palmIn || t.palms?.[s]) this.facePalm(fore, hand, t.palms?.[s]);
    }
  }

  /** Some Tripo characters were modelled with their arms resting against their sides (Nana), and the mesh joins
   *  arm to body there: raise the arm and a sheet of skin stretches out of the side. Find those joining triangles
   *  by trying the arms in a few big poses (up, out, forward, back, across) and cut any triangle that stretches to
   *  several times its size in one of them. A real shoulder or elbow only stretches a little and stays. */
  private seam = Number(new URLSearchParams(location.search).get('seam')) || 3.5; // ?seam= for testing
  private unweb(sk: THREE.SkinnedMesh): void {
    const g = sk.geometry;
    if (g.userData.unwebbed || !g.index) return;
    g.userData.unwebbed = true;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    if (!pos || !sk.skeleton) return;
    const n = pos.count, src = g.index.array;
    // every position below comes out of the same skinning sum, so rest and test poses are in the same units
    const skin = (out: Float32Array): void => {
      this.group.updateMatrixWorld(true);
      sk.skeleton.update();
      for (let v = 0; v < n; v++) { sk.getVertexPosition(v, v4); out[v * 3] = v4.x; out[v * 3 + 1] = v4.y; out[v * 3 + 2] = v4.z; }
    };
    const rest = new Float32Array(n * 3);
    skin(rest);
    const restEdge = (a: number, b: number): number => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
    const tris = src.length / 3, worst = new Float32Array(tris);
    const lens: number[] = [];
    for (let t = 0; t < src.length; t += 9) lens.push(restEdge(src[t], src[t + 1]));
    lens.sort((x, y) => x - y);
    const typical = lens[lens.length >> 1] || 0.01;
    const saved = this.bones.map(b => b.quaternion.clone());
    const posed = new Float32Array(n * 3), tmp = new THREE.Vector3();
    const D = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
    const poses: [THREE.Vector3, THREE.Vector3][] = [
      [D(0, 1, 0), D(0, 1, 0)], [D(1, 0, 0), D(1, 0, 0)], [D(0, 0, -1), D(0, 0, -1)], [D(0, 0, 1), D(0, -0.5, 1)],
      [D(-0.6, 0.2, -1), D(-1, 0, -0.3)], [D(0.4, 1, 0.5), D(0, 1, 1)],
    ];
    for (const [up, fo] of poses) {
      for (const side of [1, -1]) {
        const k = side > 0 ? 'l' : 'r';
        // mirror x for the right arm (the left arm is on +x in group space for these models, and the test is symmetric)
        const s = Math.sign(this.pos(k + 'Upper', v1).x - this.pos(k === 'l' ? 'rUpper' : 'lUpper', v2).x) || side;
        this.point(k + 'Upper', k + 'Fore', tmp.set(up.x * s, up.y, up.z));
        this.point(k + 'Fore', k + 'Hand', tmp.set(fo.x * s, fo.y, fo.z));
      }
      skin(posed);
      const edge = (a: number, b: number): number => Math.hypot(posed[a * 3] - posed[b * 3], posed[a * 3 + 1] - posed[b * 3 + 1], posed[a * 3 + 2] - posed[b * 3 + 2]);
      for (let t = 0, i = 0; t < src.length; t += 3, i++) {
        const a = src[t], b = src[t + 1], c = src[t + 2];
        for (const [x, y] of [[a, b], [b, c], [c, a]]) {
          const e = edge(x, y);
          if (e < typical * 2.5) continue;
          const r = e / Math.max(restEdge(x, y), typical * 0.25);
          if (r > worst[i]) worst[i] = r;
        }
      }
      this.bones.forEach((b, i) => b.quaternion.copy(saved[i]));
      this.fk();
    }
    this.group.updateMatrixWorld(true);
    sk.skeleton.update();
    const keep: number[] = [];
    let cut = 0;
    for (let t = 0, i = 0; t < src.length; t += 3, i++) {
      if (worst[i] > this.seam) { cut++; continue; }
      keep.push(src[t], src[t + 1], src[t + 2]);
    }
    if (cut) {
      g.setIndex(keep);
      // through a cut you would see the dark outline shell; show the inside of the clothes instead
      for (const m of Array.isArray(sk.material) ? sk.material : [sk.material]) { m.side = THREE.DoubleSide; m.needsUpdate = true; }
    }
    if (cut) console.info('unweb: cut', cut, 'of', tris, 'triangles');
  }

  /** Turn the forearm and hand about the forearm so the palm faces `want` (group space), or, by default, in
   *  towards the chest: palms in over the head, facing the thighs by the sides, facing each other in front. */
  private facePalm(fore: string, hand: string, want?: THREE.Vector3 | null): void {
    const pl = this.palm[hand]; if (!pl) return;
    const h = this.pos(hand, new THREE.Vector3()), f = this.pos(fore, new THREE.Vector3());
    const axis = h.clone().sub(f).normalize();
    const cur = pl.clone().applyQuaternion(this.rot[this.idx[hand]]);
    let target: THREE.Vector3;
    if (want) target = want.clone();
    else {
      const chest = this.pos('lUpper', new THREE.Vector3()).add(this.pos('rUpper', v2)).multiplyScalar(0.5);
      chest.y -= 0.12 * (this.rest.armLen / 0.55);
      target = chest.sub(h);
    }
    cur.addScaledVector(axis, -cur.dot(axis)); target.addScaledVector(axis, -target.dot(axis));
    if (cur.lengthSq() < 1e-6 || target.lengthSq() < 1e-6) return;
    cur.normalize(); target.normalize();
    let ang = Math.acos(Math.max(-1, Math.min(1, cur.dot(target))));
    if (v3.crossVectors(cur, target).dot(axis) < 0) ang = -ang;
    ang = Math.max(-2.2, Math.min(2.2, ang));
    // share the twist between the forearm and the wrist so neither twists like a sweet wrapper
    this.turn(fore, q1.setFromAxisAngle(axis, ang * 0.5).clone());
    this.turn(hand, q1.setFromAxisAngle(axis, ang * 0.5).clone());
  }

  // ---------------------------------------------------------------- real motion clips (0.9.0)

  private mo: { map: number[]; corr: THREE.Quaternion[]; restW: THREE.Quaternion[]; hipY: number; hips: number } | null | undefined;

  /** Line this rig up with the clips' rig: bone by name (spines by order), and a turn per bone that lays its rest
   *  direction along the clip rig's, so arms resting at a different angle still move the same way. */
  private bindMotion(lib: MotionLib): typeof this.mo {
    const norm = (n: string) => n.replace(/^mixamorig:?/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
    const names = this.bones.map(b => norm(b.name));
    const spines = names.map((n, i) => (/^spine/.test(n) ? i : -1)).filter(i => i >= 0);
    const find = (n: string): number => {
      const k = n.toLowerCase();
      if (k === 'spine') return spines[0] ?? -1;
      if (k === 'spine1') return spines[1] ?? -1;
      if (k === 'spine2') return spines[2] ?? -1;
      return names.indexOf(k);
    };
    const map = lib.bones.map(find);
    const need = ['Hips', 'LeftArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg', 'LeftForeArm', 'RightForeArm', 'LeftLeg', 'RightLeg'];
    if (need.some(n => map[lib.bones.indexOf(n)] < 0)) return null;
    const restW: THREE.Quaternion[] = [], restPW: THREE.Vector3[] = [];
    this.bones.forEach((_, i) => {
      const p = this.parent[i];
      restW.push(p < 0 ? this.restQ[i].clone() : restW[p].clone().multiply(this.restQ[i]));
      restPW.push(p < 0 ? this.restP[i].clone() : this.restP[i].clone().applyQuaternion(restW[p]).add(restPW[p]));
    });
    const CHILD: Record<string, string> = {
      Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head',
      LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandMiddle1',
      RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandMiddle1',
      LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase',
    };
    const corr = lib.bones.map((n, b) => {
      const q = new THREE.Quaternion();
      const ti = map[b], c = CHILD[n] ? find(CHILD[n]) : -1;
      if (ti < 0 || c < 0) return q;
      const d = restPW[c].clone().sub(restPW[ti]);
      if (d.lengthSq() < 1e-10) return q;
      return q.setFromUnitVectors(d.normalize(), lib.dirs[b]);
    });
    const hips = map[0];
    return { map, corr, restW, hipY: Math.max(0.05, restPW[hips].y), hips };
  }

  /** Lay motion clips over the pose already set (pose() first): each layer slerps every bone it moves towards the
   *  clip by its weight, in order, so a clip can fade in over the hand-made pose or over the clip before it. */
  motion(lib: MotionLib, layers: { clip: MotionClip; t: number; w: number; lower?: boolean }[]): void {
    if (!this.ok || !layers.length) return;
    if (this.mo === undefined) this.mo = this.bindMotion(lib);
    const mo = this.mo; if (!mo) return;
    for (const L of layers) {
      if (L.w <= 0.001) continue;
      const w = Math.min(1, L.w);
      for (let b = 0; b < lib.bones.length; b++) {
        const ti = mo.map[b]; if (ti < 0) continue;
        if (L.lower && !LOWER.has(lib.bones[b])) continue;      // legs only: the arms keep the hand-made pose
        sampleBone(lib, L.clip, L.t, b, q1);
        q1.multiply(mo.corr[b]).multiply(mo.restW[ti]).premultiply(this.prefixQ);   // the bone's new world turn
        const p = this.parent[ti];
        q2.copy(p < 0 ? this.prefixQ : this.rot[p]).invert().multiply(q1);
        const bone = this.bones[ti];
        bone.quaternion.slerp(q2, w);
        this.rot[ti].multiplyQuaternions(p < 0 ? this.prefixQ : this.rot[p], bone.quaternion);
      }
      sampleHips(L.clip, L.t, v1).multiplyScalar(mo.hipY).add(this.restP[mo.hips]);
      this.bones[mo.hips].position.lerp(v1, w);
    }
    this.fk();
  }

  /** Turn joint `key` (and everything below it) by `angle` about `axis` (group space), on top of the pose. */
  bend(key: string, axis: THREE.Vector3, angle: number): void {
    if (!this.ok || this.idx[key] === undefined || Math.abs(angle) < 1e-5) return;
    this.turn(key, q3.setFromAxisAngle(axis, angle).clone());
  }

  /** Lift or drop the hips (group space metres) on top of the pose (a hop over a clip's run). */
  liftHips(dy: number): void {
    if (!this.ok || Math.abs(dy) < 1e-5) return;
    const hi = this.idx.hips, p = this.parent[hi];
    v1.setFromMatrixPosition(this.mat[hi]); v1.y += dy;
    m1.copy(p < 0 ? this.prefix : this.mat[p]).invert();
    this.bones[hi].position.copy(v1.applyMatrix4(m1));
    this.fk();
  }

  /** Turn the head (and half as much the neck) to look at `at` (group space), up to `max` radians, by weight `w`.
   *  For after a motion clip, which sets the head itself. */
  aimHead(at: THREE.Vector3, max = 1, w = 1): void {
    if (!this.ok || w <= 0) return;
    const hk = 'head';
    if (!this.fwdHead) this.fwdHead = new THREE.Vector3(0, 0, -1).applyQuaternion(this.restRot[hk].clone().invert());
    const cur = v2.copy(this.fwdHead).applyQuaternion(this.rot[this.idx[hk]]);
    cur.y = 0; const want = v3.copy(at).sub(this.pos(hk, v1));
    const wy = want.y; want.y = 0;
    if (cur.lengthSq() < 1e-6 || want.lengthSq() < 1e-6) return;
    cur.normalize(); want.normalize();
    let yaw = Math.atan2(cur.x * want.z - cur.z * want.x, cur.dot(want)) * -1;
    yaw = Math.max(-max, Math.min(max, yaw)) * w;
    const pitch = Math.max(-0.4, Math.min(0.4, Math.atan2(wy, Math.hypot(at.x - v1.x, at.z - v1.z)))) * w * 0.5;
    if (this.idx.neck !== undefined) this.turn('neck', q3.setFromAxisAngle(UP, yaw * 0.4).clone());
    this.turn(hk, q3.setFromAxisAngle(UP, yaw * (this.idx.neck !== undefined ? 0.6 : 1)).clone());
    const side = v4.crossVectors(UP, want).normalize();
    if (side.lengthSq() > 0.5) this.turn(hk, q3.setFromAxisAngle(side, -pitch).clone());
  }
  private fwdHead: THREE.Vector3 | null = null;

  // ---------------------------------------------------------------- smooth joins (0.10.0, animation idea 9)
  // Inertialisation: when a bone jumps in one frame (a pose switched, a clip cut in), keep showing where it was and
  // let that offset melt away over ~0.12 s, so nothing snaps. Smooth fast moves (the bowling arm) aren't jumps:
  // a jump is a change much bigger than the frame before's.
  private sm: { raw: THREE.Quaternion[]; d1: number[]; off: THREE.Quaternion[]; hip: THREE.Vector3; hipD: number; hipOff: THREE.Vector3; rawHip: THREE.Vector3 } | null = null;
  smooth(dt: number): void {
    if (!this.ok || dt <= 0) return;
    const n = this.bones.length, hi = this.idx.hips;
    if (!this.sm) {
      this.sm = { raw: this.bones.map(b => b.quaternion.clone()), d1: new Array(n).fill(0), off: this.bones.map(() => new THREE.Quaternion()),
        hip: new THREE.Vector3(), hipD: 0, hipOff: new THREE.Vector3(), rawHip: this.bones[hi].position.clone() };
      return;
    }
    const S = this.sm, k = 1 - Math.exp(-dt / 0.09), th = 0.22;
    for (let i = 0; i < n; i++) {
      const b = this.bones[i], raw = S.raw[i];
      const d = 2 * Math.acos(Math.min(1, Math.abs(raw.dot(b.quaternion))));
      if (d > th && d > 3 * S.d1[i] + 0.05) {
        // jumped: the offset that puts the bone back where it was shown last frame
        q1.multiplyQuaternions(S.off[i], raw);                          // shown last frame
        S.off[i].copy(q1).multiply(q2.copy(b.quaternion).invert());
      }
      S.d1[i] = d;
      raw.copy(b.quaternion);
      S.off[i].slerp(qI, k);
      if (S.off[i].w < 0.99999) b.quaternion.premultiply(S.off[i]);
    }
    const hp = this.bones[hi].position;
    const dh = hp.distanceTo(S.rawHip) / Math.max(0.3, this.hipHeight);
    if (dh > 0.12 && dh > 3 * S.hipD + 0.02) S.hipOff.add(S.rawHip).sub(hp);
    S.hipD = dh; S.rawHip.copy(hp);
    S.hipOff.multiplyScalar(1 - k);
    hp.add(S.hipOff);
    this.fk();
  }

  // ---------------------------------------------------------------- hair and clothes (0.10.0, idea 10)
  /** How much each vertex sways: x = hair, hat, bun (the outer top of the head), y = coat tails and hems (body
   *  below the hips). Stored as the aFlex attribute; the toon shader moves it by the sway vectors. */
  makeFlex(): boolean {
    const sk = this.skinned; if (!sk || !this.ok) return false;
    const g = sk.geometry;
    if (g.getAttribute('aFlex')) return true;
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), pos = g.getAttribute('position');
    if (!si || !sw || !pos) return false;
    const bones = sk.skeleton.bones;
    const id = (k: string) => (this.idx[k] === undefined ? -1 : bones.indexOf(this.bones[this.idx[k]]));
    const head = id('head'), body = new Set([id('hips'), id('spine'), id('spine1'), id('spine2')].filter(i => i >= 0));
    this.group.updateMatrixWorld(true);
    sk.skeleton.update();
    const H = this.pos('head', new THREE.Vector3()), hipY = this.hipHeight;
    const n = pos.count, flex = new Float32Array(n * 2);
    const wHead = new Float32Array(n), wBody = new Float32Array(n), P: THREE.Vector3[] = [];
    let top = H.y + 0.01, rad = 0.01;
    for (let v = 0; v < n; v++) {
      let wh = 0, wb = 0;
      for (let j = 0; j < 4; j++) { const b = si.getComponent(v, j), w = sw.getComponent(v, j); if (b === head) wh += w; else if (body.has(b)) wb += w; }
      wHead[v] = wh; wBody[v] = wb;
      const p = sk.getVertexPosition(v, new THREE.Vector3()); P.push(p);
      if (wh > 0.9) { top = Math.max(top, p.y); rad = Math.max(rad, Math.hypot(p.x - H.x, p.z - H.z)); }
    }
    const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let v = 0; v < n; v++) {
      const p = P[v];
      if (wHead[v] > 0.5) {
        const up = (p.y - H.y) / (top - H.y), out = Math.hypot(p.x - H.x, p.z - H.z) / rad;
        flex[v * 2] = wHead[v] * ss(0.55, 1.0, Math.max(up, out * 0.9));
      }
      if (wBody[v] > 0.4 && p.y < hipY) flex[v * 2 + 1] = wBody[v] * ss(0, 0.28, (hipY - p.y) / hipY);
    }
    g.setAttribute('aFlex', new THREE.BufferAttribute(flex, 2));
    return true;
  }
  private skinned: THREE.SkinnedMesh | null = null;

  /** The skeleton bone for a joint key ('head', 'lHand', ...), or null. */
  bone(key: string): THREE.Bone | null { return this.idx[key] === undefined ? null : this.bones[this.idx[key]]; }

  joint(key: string, out = new THREE.Vector3()): THREE.Vector3 { return this.idx[key] === undefined ? out.set(0, 0, 0) : this.pos(key, out); }
}

export { UP };
