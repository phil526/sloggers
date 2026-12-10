// Everyone on the field apart from the hero: the three bowlers, nine fielders, the keeper, the umpire and the
// non-striker. All are Blender toy figures (tools/blender/make_players.py) moved by hand each frame.

import * as THREE from 'three';
import type { Assets } from './assets';
import { Person } from './people';
import { type Fielder, fieldPositions, type BowlerDef } from '../sim/physics';

const tv = new THREE.Vector3();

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
  readonly umpireHome = new THREE.Vector3(-0.25, 0, -21.4);
  readonly nonStrikerHome = new THREE.Vector3(-1.25, 0, -19.0);

  constructor(assets: Assets, mat: THREE.Material) {
    for (const id of ['ravi', 'tilly', 'nana'] as const) {
      const set = assets.person('SLG_' + id[0].toUpperCase() + id.slice(1));
      if (!set) continue;
      const p = new Person(set, mat, 1);
      p.group.visible = false;
      this.group.add(p.group);
      this.bowlers.set(id, p);
    }
    const kinds = ['SLG_Fielder_a', 'SLG_Fielder_b', 'SLG_Fielder_c'];
    fieldPositions().forEach((f, i) => {
      const set = assets.person(kinds[i % 3]);
      if (!set) return;
      const p = new Person(set, mat, 1);
      blobShadow(p.group);
      this.group.add(p.group);
      this.fielders.push(new FielderView(p, f, i * 1.37));
    });
    const k = assets.person('SLG_Keeper');
    if (k) { this.keeper = new Person(k, mat, 1); this.group.add(this.keeper.group); }
    const u = assets.person('SLG_Umpire');
    if (u) { this.umpire = new Person(u, mat, 1); this.group.add(this.umpire.group); }
    const b = assets.person('SLG_Batter');
    if (b) { this.nonStriker = new Person(b, mat, 1); this.group.add(this.nonStriker.group); }
    this.reset();
  }

  /** Data for the simulation: where the fielders stand now. */
  fieldData(): Fielder[] { return this.fielders.map(f => ({ id: f.data.id, pos: { x: f.pos.x, y: 0, z: f.pos.z } })); }

  reset(fielders = true): void {
    if (fielders) for (const f of this.fielders) { f.pos.copy(f.home); f.mode = 'idle'; f.modeT = 0; }
    if (this.keeper) { this.keeper.group.position.copy(this.keeperHome); this.keeper.group.rotation.y = 0; }
    if (this.umpire) { this.umpire.group.position.copy(this.umpireHome); faceDir(this.umpire.group, 0, 1); }
    if (this.nonStriker) { this.nonStriker.group.position.copy(this.nonStrikerHome); faceDir(this.nonStriker.group, 0, 1); }
  }

  showBowler(id: BowlerDef['id'] | null): Person | null {
    for (const [k, p] of this.bowlers) p.group.visible = k === id;
    return id ? this.bowlers.get(id) ?? null : null;
  }

  /** Fielders between balls: walk back to their marks, crouch as the bowler comes in. */
  updateFielders(t: number, dt: number, ballAt: THREE.Vector3 | null, crouch: boolean): void {
    for (const f of this.fielders) {
      f.modeT += dt;
      const p = f.p;
      if (f.mode === 'idle' || f.mode === 'ready') {
        tv.subVectors(f.home, f.pos); tv.y = 0;
        const d = tv.length();
        if (d > 0.05) {
          const step = Math.min(d, dt * 7);
          f.pos.addScaledVector(tv.normalize(), step);
          faceDir(p.group, tv.x, tv.z);
          p.run(t + f.seed, 0.6);
        } else {
          faceDir(p.group, -f.pos.x * 0.6, -f.pos.z - 1);
          if (crouch) p.ready(t, f.seed); else p.idle(t, f.seed);
        }
      }
      p.group.position.copy(f.pos);
      if (ballAt && (f.mode === 'idle' || f.mode === 'ready')) { /* eyes on the ball: turn a little */ }
    }
  }

  /** Keeper: crouched behind the stumps; rises to take the ball. */
  updateKeeper(t: number, mode: 'crouch' | 'stand' | 'take' | 'cheer', k = 0): void {
    const p = this.keeper; if (!p) return;
    if (mode === 'cheer') { p.cheer(t); return; }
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
    p.idle(t, 3);
    if (signal === 'out') p.pointArm(1, tv.set(0.1, 1, -0.2));
    else if (signal === 'six') { p.pointArm(0, tv.set(-0.1, 1, 0)); p.pointArm(1, tv.set(0.1, 1, 0)); }
    else if (signal === 'four') { const w = Math.sin(t * 9) * 0.6; p.pointArm(1, tv.set(1, 0.1, w)); }
  }
}
