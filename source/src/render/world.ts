// The village green: grass with mowing stripes, the pitch, stumps, the rope, the pavilion and scoreboard, the tea
// tent, the car park, trees, a crowd on benches and the blimp. Models come from Blender (tools/blender/) and
// RUSH HOUR (its pedestrians, cars and trees).

import * as THREE from 'three';
import type { Assets } from './assets';
import { Person, partMaterial } from './people';
import { BOUNDARY_R, FIELD_CENTRE } from '../sim/physics';
import { Scenery, type GroundId } from './scenery';
import { Weather, umbrella, type WeatherKind } from './weather';
import { BigScreen } from './bigscreen';

export interface Target {
  id: 'pavilion' | 'scoreboard' | 'car' | 'marquee' | 'blimp' | 'sightscreen' | 'icevan';
  /** Bounding box in world space (the blimp's is updated as it flies). */
  box: THREE.Box3;
  obj: THREE.Object3D;
  label: string;
  hits: number;
}

const deg = Math.PI / 180;
const FLAG_COLOURS = [0xe4002b, 0x1f3a7a, 0xffc526, 0x1e8e4a, 0xff7db8];

/** A point on the field: angle from straight (degrees, + off side) and distance from the batter. */
export function polar(a: number, d: number, y = 0): THREE.Vector3 { return new THREE.Vector3(Math.sin(a * deg) * d, y, -Math.cos(a * deg) * d); }
/** A point on a circle round the middle of the ground at this angle (0 = behind the bowler). */
export function round(a: number, r: number, y = 0): THREE.Vector3 { return new THREE.Vector3(FIELD_CENTRE.x + Math.sin(a * deg) * r, y, FIELD_CENTRE.z - Math.cos(a * deg) * r); }

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat !== 1) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

export class World {
  readonly scene = new THREE.Scene();
  readonly sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  readonly targets: Target[] = [];
  readonly crowd: { p: Person; seed: number; base: THREE.Vector3; angle: number; flag: THREE.Object3D | null; catchT: number; duckT: number; spillT: number; brolly: THREE.Object3D | null }[] = [];
  readonly weather: Weather;
  bigScreen!: BigScreen;
  readonly hemi = new THREE.HemisphereLight(0xcfe8ff, 0x5a7a3a, 1.25);
  readonly grassMats: THREE.Material[] = [];
  scenery!: Scenery;
  private waveT = -1;
  private runUpStrip!: THREE.Mesh;
  readonly stumps: THREE.Mesh[] = [];        // batter's end: off, middle, leg
  readonly bails: THREE.Mesh[] = [];
  readonly farStumps: THREE.Object3D = new THREE.Group();
  readonly blimp = new THREE.Group();
  readonly cars: THREE.Object3D[] = [];
  readonly glass: THREE.Mesh | null = null;
  readonly pavilion = new THREE.Group();
  readonly marquee = new THREE.Group();
  readonly scoreCanvas = document.createElement('canvas');
  readonly scoreTex: THREE.CanvasTexture;
  readonly mat = partMaterial();
  readonly bounceMark: THREE.Mesh;
  readonly ring: THREE.Mesh;
  private flagCloth: THREE.Object3D | null = null;
  blimpAngle = 200;
  blimpPop = 0;

  constructor(private assets: Assets) {
    const s = this.scene;
    // (the sky dome, clouds and the light through the day live in scenery.ts)
    s.fog = new THREE.Fog(0xcfe3f0, 120, 400);
    s.add(this.hemi);
    this.sun.position.set(-40, 70, 30);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 10; sc.far = 200;
    this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.02;
    this.sun.target.position.set(0, 0, -10);
    s.add(this.sun, this.sun.target);

    this.buildGround();
    this.buildPitch();
    this.buildRope();
    this.buildDressing();
    this.buildCrowd();
    this.scoreCanvas.width = 512; this.scoreCanvas.height = 208;
    this.scoreTex = new THREE.CanvasTexture(this.scoreCanvas);
    this.scoreTex.colorSpace = THREE.SRGBColorSpace;
    this.buildScoreboard();

    // the marker where the ball will pitch, and a ring round the batter's hitting zone
    this.bounceMark = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.26, 32), new THREE.MeshBasicMaterial({ color: 0xffc526, transparent: true, opacity: 0, depthWrite: false }));
    this.bounceMark.rotation.x = -Math.PI / 2; this.bounceMark.position.y = 0.025;
    s.add(this.bounceMark);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    s.add(this.ring);
    this.weather = new Weather(s);
    this.scenery = new Scenery({ scene: s, sun: this.sun, hemi: this.hemi, mat: this.mat, grassMats: this.grassMats }, assets);
    this.bigScreen = new BigScreen(this.scenery.groups.stadium);
    for (const t of this.treeList) this.scenery.addTree(t.m, t.s);
    for (const o of this.farThings) { o.removeFromParent(); this.scenery.countryside.add(o); }
    const van = this.scenery.iceVan;
    if (van) this.targets.push({ id: 'icevan', box: new THREE.Box3().setFromObject(van), obj: van, label: 'ICE-CREAM VAN', hits: 0 });
  }

  private treeList: { m: THREE.Object3D; s: number }[] = [];
  private farThings: THREE.Object3D[] = [];

  setGround(id: GroundId): void { this.scenery.setGround(id); }

  private mesh(name: string, at?: THREE.Vector3, rotY = 0, scale = 1): THREE.Mesh | null {
    const g = this.assets.get(name);
    if (!g) return null;
    const m = new THREE.Mesh(g, this.mat);
    if (at) m.position.copy(at);
    m.rotation.y = rotY; m.scale.setScalar(scale);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  private buildGround(): void {
    // mown stripes across the outfield, darker rough outside the rope
    const tex = canvasTexture(512, 512, g => {
      g.fillStyle = '#5dab3a'; g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#56a236' : '#68b843'; g.fillRect(i * 64, 0, 64, 512); }
      // speckles
      for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(40,90,20,0.18)' : 'rgba(190,230,120,0.14)'; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(10, 10);
    const grass = new THREE.Mesh(new THREE.CircleGeometry(BOUNDARY_R + 6, 96), new THREE.MeshLambertMaterial({ map: tex }));
    this.grassMats.push(grass.material);
    grass.rotation.x = -Math.PI / 2; grass.position.set(FIELD_CENTRE.x, 0, FIELD_CENTRE.z);
    grass.receiveShadow = true;
    this.scene.add(grass);
    const outer = new THREE.Mesh(new THREE.RingGeometry(BOUNDARY_R + 5.9, 400, 96), new THREE.MeshLambertMaterial({ color: 0x4f8f33 }));
    this.grassMats.push(outer.material);
    outer.rotation.x = -Math.PI / 2; outer.position.set(FIELD_CENTRE.x, -0.01, FIELD_CENTRE.z);
    outer.receiveShadow = true;
    this.scene.add(outer);
    // inner circle markers (white discs at 30 yards)
    for (let a = 0; a < 360; a += 12) {
      const d = new THREE.Mesh(new THREE.CircleGeometry(0.22, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      d.rotation.x = -Math.PI / 2; d.position.copy(round(a, 27.4, 0.02));
      this.scene.add(d);
    }
  }

  private buildPitch(): void {
    const tex = canvasTexture(128, 1024, g => {
      g.fillStyle = '#d8c98e'; g.fillRect(0, 0, 128, 1024);
      for (let i = 0; i < 5000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(150,120,60,0.15)' : 'rgba(255,250,210,0.18)'; g.fillRect(Math.random() * 128, Math.random() * 1024, 2, 3); }
      // worn patches where bowlers land and batters stand
      for (const y of [70, 954]) { const gr = g.createRadialGradient(64, y, 4, 64, y, 60); gr.addColorStop(0, 'rgba(160,120,70,0.55)'); gr.addColorStop(1, 'rgba(160,120,70,0)'); g.fillStyle = gr; g.fillRect(0, y - 60, 128, 120); }
      // bowlers' footmarks outside the off stump at the far end, and the batter's guard marks
      for (let i = 0; i < 26; i++) {
        const x = 78 + Math.random() * 30, y = 70 + Math.random() * 120;
        g.fillStyle = `rgba(120,85,45,${0.25 + Math.random() * 0.3})`;
        g.beginPath(); g.ellipse(x, y, 4 + Math.random() * 3, 7 + Math.random() * 4, Math.random() - 0.5, 0, Math.PI * 2); g.fill();
      }
      for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(120,85,45,0.35)'; g.beginPath(); g.ellipse(52 + Math.random() * 18, 905 + Math.random() * 30, 3, 6, 0, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = 'rgba(110,80,40,0.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(60, 940); g.lineTo(60, 965); g.stroke();
      g.strokeStyle = '#fbfbf4'; g.lineWidth = 3;
      // creases: the pitch runs 22 m in this picture (1024 px), stumps 1 m in from each end
      const pz = (m: number) => 1024 - (m + 1) / 22 * 1024;      // metres from the batter's stumps to the picture
      for (const [stumpZ, dir] of [[0, -1], [20.12, 1]] as [number, number][]) {
        const y0 = pz(stumpZ), y1 = pz(stumpZ - dir * 1.22);
        g.beginPath(); g.moveTo(8, y1); g.lineTo(120, y1); g.stroke();           // popping crease
        g.beginPath(); g.moveTo(30, y0); g.lineTo(98, y0); g.stroke();           // bowling crease
        g.beginPath(); g.moveTo(30, y0); g.lineTo(30, y1 - dir * 6); g.moveTo(98, y0); g.lineTo(98, y1 - dir * 6); g.stroke();
      }
    });
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 22), new THREE.MeshLambertMaterial({ map: tex }));
    pitch.rotation.x = -Math.PI / 2; pitch.position.set(0, 0.012, -10.06 + 0.0);
    pitch.position.z = 1 - 11;          // runs from z = +1 to z = -21
    pitch.receiveShadow = true;
    this.scene.add(pitch);
    this.grassMats.push(pitch.material);
    // the bowlers' run-up: a worn strip of grass behind the far stumps
    const runTex = canvasTexture(64, 256, g => {
      const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, 'rgba(150,120,70,0)'); gr.addColorStop(1, 'rgba(150,120,70,0.55)');
      g.fillStyle = gr; g.fillRect(14, 0, 36, 256);
      for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(120,90,50,${Math.random() * 0.3 * (i / 300)})`; g.fillRect(14 + Math.random() * 36, Math.random() * 256, 3, 4); }
    });
    const runUp = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ map: runTex, transparent: true, depthWrite: false }));
    runUp.position.y = 0.014; runUp.receiveShadow = true;
    this.runUpStrip = runUp;
    this.setRunUp([{ x: 0.5, z: -21 }, { x: 0.5, z: -33 }]);
    this.scene.add(runUp);
    this.grassMats.push(runUp.material);
    // stumps and bails at both ends
    const stumpGeo = this.assets.get('SLG_Stump'), bailGeo = this.assets.get('SLG_Bail');
    const sm = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const z of [0, -20.12]) {
      for (let i = -1; i <= 1; i++) {
        const m = stumpGeo ? new THREE.Mesh(stumpGeo, sm) : new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.71, 8).translate(0, 0.355, 0), new THREE.MeshLambertMaterial({ color: 0xf2e6c8 }));
        m.position.set(i * 0.1, 0, z); m.castShadow = true;
        if (z === 0) { this.scene.add(m); this.stumps.push(m); } else { this.farStumps.add(m); }
      }
      for (let i = 0; i < 2; i++) {
        const b = bailGeo ? new THREE.Mesh(bailGeo, sm) : new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 6).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xf2e6c8 }));
        b.position.set(-0.05 + i * 0.1, 0.72, z); b.castShadow = true;
        if (z === 0) { this.scene.add(b); this.bails.push(b); } else this.farStumps.add(b);
      }
    }
    this.scene.add(this.farStumps);
  }

  /** The worn strip of grass along the bowler's run-up (0.10.1: it follows each bowler's curve). Points run from
   *  just behind the far stumps out to the mark. */
  setRunUp(pts: { x: number; z: number }[], width = 1.5): void {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    let at = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      const nx = dz / l * width / 2, nz = -dx / l * width / 2;
      if (i > 0) at += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      const v = at / len;
      pos.push(p.x - nx, 0, p.z - nz, p.x + nx, 0, p.z + nz);
      uv.push(0, v, 1, v);
      if (i > 0) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, j) => (j % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    this.runUpStrip.geometry.dispose();
    this.runUpStrip.geometry = g;
  }

  resetStumps(): void {
    this.stumps.forEach((m, i) => { m.position.set((i - 1) * 0.1, 0, 0); m.rotation.set(0, 0, 0); m.visible = true; });
    this.bails.forEach((b, i) => { b.position.set(-0.05 + i * 0.1, 0.72, 0); b.rotation.set(0, 0, 0); });
  }

  private buildRope(): void {
    const pts: THREE.Vector3[] = [];
    for (let a = 0; a <= 360; a += 2) pts.push(round(a, BOUNDARY_R, 0.08));
    const ropeModel = this.mesh('SLG_Rope', new THREE.Vector3(FIELD_CENTRE.x, 0, FIELD_CENTRE.z));
    if (ropeModel) { ropeModel.castShadow = false; this.scene.add(ropeModel); }
    else {
      const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 360, 0.09, 6, true), new THREE.MeshLambertMaterial({ color: 0xffffff }));
      rope.castShadow = false;
      this.scene.add(rope);
    }
    // sponsor-free advertising boards: bright club colours just outside the rope
    const colours = [0xe4002b, 0x1f3a7a, 0xffc526, 0x1e8e4a];
    for (let a = 0, i = 0; a < 360; a += 6, i++) {
      // Blender boards (made-up sponsors) facing the middle; plain boxes if the models are missing
      const model = this.mesh(`SLG_Board_${i % 4}`, round(a + 3, BOUNDARY_R + 3.2, 0));
      let b: THREE.Object3D;
      if (model) { b = model; b.lookAt(FIELD_CENTRE.x, 0, FIELD_CENTRE.z); b.rotateY(Math.PI); }
      else {
        b = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.9, 0.12), new THREE.MeshLambertMaterial({ color: colours[i % 4] }));
        b.position.copy(round(a + 3, BOUNDARY_R + 3.2, 0.45)); b.lookAt(FIELD_CENTRE.x, 0.45, FIELD_CENTRE.z);
      }
      // leave gaps where the sight screens stand
      if (Math.abs(((a + 3) % 360) - 0) < 10 || Math.abs(((a + 3) % 360) - 180) < 10) continue;
      this.scene.add(b);
    }
  }

  private buildDressing(): void {
    const s = this.scene;
    const face = (o: THREE.Object3D) => { const dx = FIELD_CENTRE.x - o.position.x, dz = FIELD_CENTRE.z - o.position.z; o.rotation.y = Math.atan2(dx, dz); };
    // pavilion on the leg side, behind deep midwicket
    const pav = this.mesh('SLG_Pavilion');
    if (pav) {
      this.pavilion.add(pav);
      const glass = this.mesh('SLG_Pavilion_Glass');
      if (glass) { (glass.material as THREE.Material) = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0xffffff }); this.pavilion.add(glass); (this as { glass: THREE.Mesh | null }).glass = glass; }
      this.pavilion.position.copy(round(-62, BOUNDARY_R + 16));
      face(this.pavilion);
      s.add(this.pavilion);
      this.targets.push({ id: 'pavilion', box: new THREE.Box3().setFromObject(this.pavilion), obj: this.pavilion, label: 'PAVILION WINDOW', hits: 0 });
    }
    // sight screens behind both ends
    for (const [z, flip] of [[-20.12 - (BOUNDARY_R - 10) - 4.5, 0], [10 + 0, 1]] as [number, number][]) {
      const ss = this.mesh('SLG_Sightscreen', new THREE.Vector3(0, 0, z), flip ? Math.PI : 0);
      if (!ss) continue;
      if (flip) ss.position.z = FIELD_CENTRE.z + BOUNDARY_R + 4.5;
      else ss.position.z = FIELD_CENTRE.z - BOUNDARY_R - 4.5;
      s.add(ss);
      if (!flip) this.targets.push({ id: 'sightscreen', box: new THREE.Box3().setFromObject(ss), obj: ss, label: 'SIGHT SCREEN', hits: 0 });
    }
    // scoreboard off side, beyond long off
    // (built in buildScoreboard so its face can carry the live score)
    // tea tent at square leg
    const mq = this.mesh('SLG_Marquee');
    if (mq) {
      this.marquee.add(mq);
      this.marquee.position.copy(round(-108, BOUNDARY_R + 11)); face(this.marquee);
      s.add(this.marquee);
      this.targets.push({ id: 'marquee', box: new THREE.Box3().setFromObject(this.marquee), obj: this.marquee, label: 'TEA TENT', hits: 0 });
    }
    // roller and flag by the pavilion
    const roller = this.mesh('SLG_Roller', round(-44, BOUNDARY_R + 9)); if (roller) { face(roller); roller.rotation.y += 0.4; s.add(roller); }
    const flag = this.mesh('SLG_Flag', round(-78, BOUNDARY_R + 12)); if (flag) { s.add(flag); this.flagCloth = flag; }
    // car park on the off side: RUSH HOUR's cars in a row
    const carNames = ['LDN_Vehicle_Car_Hatchback', 'LDN_Vehicle_Taxi_Black', 'LDN_Vehicle_Van_Delivery', 'LDN_Vehicle_Car_Hatchback', 'LDN_Vehicle_Taxi_Black'];
    carNames.forEach((n, i) => {
      const c = this.mesh(n, round(82 + i * 9, BOUNDARY_R + 10));
      if (!c) return;
      face(c); c.rotation.y += Math.PI / 2;
      s.add(c); this.cars.push(c);
      this.targets.push({ id: 'car', box: new THREE.Box3().setFromObject(c), obj: c, label: 'CAR', hits: 0 });
    });
    // trees all round, two rings, left out where the buildings stand
    const trees = ['LDN_Prop_Tree_Round', 'LDN_Prop_Tree_Plane', 'LDN_Prop_Tree_Young'];
    const r = (n: number) => (Math.sin(n * 91.7) * 43758.5453) % 1;
    for (let a = 0; a < 360; a += 7) {
      const aa = ((a + 540) % 360) - 180;
      if (aa > -80 && aa < -40) continue;             // pavilion
      if (aa > -120 && aa < -96) continue;            // tent
      if (aa > 40 && aa < 60) continue;               // scoreboard
      if (aa > 76 && aa < 124) continue;              // car park
      if (Math.abs(aa) < 8 || Math.abs(aa) > 172) continue;    // sight screens
      const k = Math.abs(r(a));
      const t = this.mesh(trees[Math.floor(k * 3)], round(a + k * 4, BOUNDARY_R + 18 + k * 14), k * 6, 1.5 + k * 0.9);
      if (t) { s.add(t); this.treeList.push({ m: t, s: 1.5 + k * 0.9 }); this.farThings.push(t); }
    }
    for (let a = 3; a < 360; a += 11) {
      const k = Math.abs(r(a + 7));
      const t = this.mesh(trees[Math.floor(k * 2)], round(a, BOUNDARY_R + 40 + k * 20), k * 6, 2.2 + k);
      if (t) { s.add(t); this.treeList.push({ m: t, s: 2.2 + k }); this.farThings.push(t); }
    }
    // the blimp, circling high over the ground
    const bl = this.mesh('SLG_Blimp');
    if (bl) { bl.castShadow = false; this.blimp.add(bl); s.add(this.blimp); this.targets.push({ id: 'blimp', box: new THREE.Box3(), obj: this.blimp, label: 'BLIMP', hits: 0 }); }
    // far hills
    const hills = ['SLG_Hill_A', 'SLG_Hill_B', 'SLG_Hill_C'];
    if (this.assets.get(hills[0])) {
      // Blender hills: a patchwork of fields, hedgerows, copses and farms all round the ground
      for (let a = 0, i = 0; a < 360; a += 24, i++) {
        const h = this.mesh(hills[i % 3], round(a + (i % 2) * 6, 270 + (i % 3) * 35));
        if (!h) continue;
        const sc = 1.35 + (i % 4) * 0.15;
        h.scale.set(sc, sc * 0.5, sc);   // gentle downs, not cliffs
        h.lookAt(FIELD_CENTRE.x, 0, FIELD_CENTRE.z); h.rotateY(Math.PI);
        h.castShadow = false;
        s.add(h); this.farThings.push(h);
      }
    } else for (let a = 0; a < 360; a += 20) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(60 + (a % 3) * 20, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: a % 40 ? 0x6f9b52 : 0x7fa860 }));
      h.scale.y = 0.35; h.position.copy(round(a, 280 + (a % 60)));
      s.add(h); this.farThings.push(h);
    }
  }

  private buildScoreboard(): void {
    const sb = this.mesh('SLG_Scoreboard');
    if (!sb) return;
    const g = new THREE.Group();
    g.add(sb);
    // the live numbers on the black panel (8.4 x 3.4 m at 5 m up, facing +z in its own space)
    const face = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 3.3), new THREE.MeshBasicMaterial({ map: this.scoreTex }));
    face.position.set(0, 5.0, 0.37);
    g.add(face);
    g.position.copy(round(48, BOUNDARY_R + 12));
    g.rotation.y = Math.atan2(FIELD_CENTRE.x - g.position.x, FIELD_CENTRE.z - g.position.z);
    this.scene.add(g);
    this.targets.push({ id: 'scoreboard', box: new THREE.Box3().setFromObject(g), obj: g, label: 'SCOREBOARD', hits: 0 });
  }

  private shown = [-1, -1, -1];
  private flipFrom = [0, 0, 0];
  private flipT = [1, 1, 1];
  private last: [number, number, number, number] = [0, 0, 0, 0];
  private flipScore(dt: number): void {
    if (this.flipT.every(f => f >= 1)) return;
    for (let i = 0; i < 3; i++) this.flipT[i] = Math.min(1, this.flipT[i] + dt * 3);
    this.drawScore(0);
  }

  /** Writes the score on the scoreboard; changed numbers flip over like split-flap cards. */
  private welcomeOn = false;
  /** The main menu: the scoreboard says hello instead of the score. */
  welcome(): void {
    this.welcomeOn = true;
    const g = this.scoreCanvas.getContext('2d')!;
    g.fillStyle = '#1b2026'; g.fillRect(0, 0, 512, 208);
    g.textAlign = 'center';
    g.font = '900 78px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#ffc526';
    g.fillText('WELCOME', 256, 104);
    g.font = '700 26px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#9fd0ff';
    g.fillText('DUNMORE C.C. · SLOGGERS DAY', 256, 160);
    this.scoreTex.needsUpdate = true;
  }

  score(runs: number, wkts: number, target: number, ballsLeft: number, scramble = 0): void {
    this.welcomeOn = false;
    const vals = [runs, wkts, Math.max(0, target - runs)];
    vals.forEach((v, i) => { if (this.shown[i] !== v) { this.flipFrom[i] = this.shown[i] < 0 ? v : this.shown[i]; this.shown[i] = v; this.flipT[i] = this.shown[i] === this.flipFrom[i] ? 1 : 0; } });
    this.last = [runs, wkts, target, ballsLeft];
    this.drawScore(scramble);
  }

  private drawScore(scramble: number): void {
    if (this.welcomeOn) return;
    const [runs, wkts, target, ballsLeft] = this.last;
    const g = this.scoreCanvas.getContext('2d')!;
    g.fillStyle = '#1b2026'; g.fillRect(0, 0, 512, 208);
    g.font = '700 26px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#ffc526';
    g.fillText('TOTAL', 128, 34); g.fillText('WKTS', 300, 34); g.fillText('NEED', 430, 34);
    g.font = '900 96px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#ffffff';
    const sc = (n: number) => scramble > 0 ? String(Math.floor(Math.random() * 999)) : String(n);
    const xs = [128, 300, 430], vals = [runs, wkts, Math.max(0, target - runs)];
    for (let i = 0; i < 3; i++) {
      const f = this.flipT[i];
      // first half: the old number folds down; second half: the new one folds open
      const v = scramble > 0 || f >= 1 ? sc(vals[i]) : f < 0.5 ? String(this.flipFrom[i]) : String(vals[i]);
      const sy = f >= 1 ? 1 : Math.max(0.05, Math.abs(Math.cos(f * Math.PI)));
      g.save(); g.translate(xs[i], 96); g.scale(1, sy); g.fillText(v, 0, 34); g.restore();
      if (f < 1) { g.fillStyle = '#000'; g.fillRect(xs[i] - 70, 93, 140, 4); g.fillStyle = '#ffffff'; }
    }
    g.font = '700 26px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#9fd0ff';
    g.fillText(`TARGET ${target}  ·  BALLS LEFT ${ballsLeft}`, 256, 186);
    this.scoreTex.needsUpdate = true;
  }

  private buildCrowd(): void {
    const kinds = ['Builder', 'Chef', 'Commuter', 'Granny', 'Jogger', 'Shopper', 'Student', 'Tourist'];
    const sets = kinds.map(k => this.assets.person('LDN_Pedestrian_' + k)).filter(Boolean);
    if (!sets.length) return;
    const bench = this.assets.get('LDN_Prop_Bench');
    let n = 0;
    // groups of benches round the rope, mostly where the camera looks (in front of the batter)
    const spots = [-150, -130, -30, -18, 18, 30, 64, 130, 150, 160, -165];
    for (const a of spots) {
      for (let k = -1; k <= 1; k++) {
        const base = round(a + k * 2.6, BOUNDARY_R + 5.2);
        const yaw = Math.atan2(FIELD_CENTRE.x - base.x, FIELD_CENTRE.z - base.z);
        if (bench) { const b = new THREE.Mesh(bench, this.mat); b.position.copy(base); b.rotation.y = yaw; b.castShadow = true; this.scene.add(b); }
        for (let j = -1; j <= 1; j += 2) {
          if ((n + j) % 5 === 0) { n++; continue; }
          const set = sets[(n * 7 + j * 3 + 11) % sets.length]!;
          const p = new Person(set, this.mat, 0.92);
          const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(j * 0.45);
          p.group.position.copy(base).add(side);
          p.group.position.y = 0.12;
          // the RUSH HOUR people face +Y in Blender (-Z here): turn them to face the middle
          p.group.rotation.y = yaw + Math.PI;
          p.sit();
          this.scene.add(p.group);
          // every third fan has a flag to wave
          let flag: THREE.Object3D | null = null;
          if (n % 3 === 0 && p.arms[1]) {
            flag = new THREE.Group();
            const fm = this.mesh(`SLG_FanFlag_${n % FLAG_COLOURS.length}`);
            if (fm) { fm.castShadow = false; flag.add(fm); }
            else {
              const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 5).translate(0, 0.35, 0), new THREE.MeshLambertMaterial({ color: 0x8a5a32 }));
              const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.28).translate(0.21, 0.55, 0), new THREE.MeshLambertMaterial({ color: FLAG_COLOURS[n % FLAG_COLOURS.length], side: THREE.DoubleSide }));
              flag.add(stick, cloth);
            }
            flag.position.copy(p.armRest[1]).multiplyScalar(p.armLen);
            p.arms[1].add(flag);
          }
          let brolly: THREE.Object3D | null = null;
          if (n % 3 !== 0) { brolly = umbrella(n); brolly.position.set(0.08, 0.42, 0); brolly.rotation.z = ((n * 37) % 10 / 10 - 0.5) * 0.4; p.group.add(brolly); }
          this.crowd.push({ p, seed: n * 1.7, base: p.group.position.clone(), angle: a + k * 2.6, flag, catchT: -1, duckT: -1, spillT: -1, brolly });
          n++;
        }
      }
    }
  }

  /** Crowd mood: 0 idle, 1 clapping, 2 on their feet cheering, 3 groan. */
  crowdMood = 0;
  crowdUntil = 0;

  /** A Mexican wave round the ground (a big combo). */
  wave(t: number): void { if (this.waveT < 0 || t - this.waveT > 6) this.waveT = t; }

  /** A six landing in the crowd: the nearest fan within 4 m catches it. Returns true if someone did. */
  crowdCatch(p: THREE.Vector3, t: number): boolean {
    let best: (typeof this.crowd)[number] | null = null, bd = 16;
    for (const c of this.crowd) { const d = (c.base.x - p.x) ** 2 + (c.base.z - p.z) ** 2; if (d < bd) { bd = d; best = c; } }
    if (!best) return false;
    best.catchT = t;
    return true;
  }

  /** 0.11.0 ball-cam: the nearest fan (within `r` m) dashes over to where a big six will come down, to catch it or
   *  get soaked. They go back to their seat a few seconds later. Returns where they stand, or null. */
  private borrowed: { c: World['crowd'][number]; home: THREE.Vector3; yaw: number; until: number } | null = null;
  borrowFan(p: THREE.Vector3, t: number, r = 90): THREE.Vector3 | null {
    this.returnFan();
    let best: (typeof this.crowd)[number] | null = null, bd = r * r;
    for (const c of this.crowd) { const d = (c.base.x - p.x) ** 2 + (c.base.z - p.z) ** 2; if (d < bd && !c.flag) { bd = d; best = c; } }
    if (!best) return null;
    this.borrowed = { c: best, home: best.base.clone(), yaw: best.p.group.rotation.y, until: t + 6 };
    const inward = new THREE.Vector3(-p.x, 0, -10 - p.z).normalize();
    best.base.set(p.x + inward.x * 0.9, this.scenery.ground === 'stadium' ? Math.max(0, p.y - 1.2) : 0, p.z + inward.z * 0.9);
    best.p.group.position.copy(best.base);
    best.p.group.rotation.y = Math.atan2(-inward.x, -inward.z);     // facing the field
    return best.base;
  }
  private returnFan(): void {
    const b = this.borrowed; if (!b) return;
    b.c.base.copy(b.home); b.c.p.group.position.copy(b.home); b.c.catchT = -1; b.c.spillT = -1;
    b.c.p.group.rotation.y = b.yaw;
    this.borrowed = null;
  }

  /** 0.11.0 ball-cam: the fan nearest where a big six comes down (within `r` m), or null. */
  fanNear(p: THREE.Vector3, r = 8): THREE.Vector3 | null {
    let best: (typeof this.crowd)[number] | null = null, bd = r * r;
    for (const c of this.crowd) { const d = (c.base.x - p.x) ** 2 + (c.base.z - p.z) ** 2; if (d < bd) { bd = d; best = c; } }
    return best ? best.base : null;
  }
  /** That fan's drink goes everywhere: arms flung out, soaked. Returns where the drink was, or null. */
  crowdSpill(p: THREE.Vector3, t: number, r = 8): THREE.Vector3 | null {
    let best: (typeof this.crowd)[number] | null = null, bd = r * r;
    for (const c of this.crowd) { const d = (c.base.x - p.x) ** 2 + (c.base.z - p.z) ** 2; if (d < bd) { bd = d; best = c; } }
    if (!best) return null;
    best.spillT = t; best.duckT = -1;
    return best.base.clone().setY(best.base.y + 1.1);
  }
  /** A catch by the fan nearest the ball, looking further than crowdCatch (the ball-cam always finds someone). */
  crowdCatchNear(p: THREE.Vector3, t: number, r = 8): boolean {
    let best: (typeof this.crowd)[number] | null = null, bd = r * r;
    for (const c of this.crowd) { const d = (c.base.x - p.x) ** 2 + (c.base.z - p.z) ** 2; if (d < bd) { bd = d; best = c; } }
    if (!best) return false;
    best.catchT = t; best.duckT = -1;
    return true;
  }

  /** A big hit coming down into the crowd: everyone near where it lands ducks, hands over heads. */
  crowdDuck(p: THREE.Vector3, t: number): void {
    for (const c of this.crowd) if ((c.base.x - p.x) ** 2 + (c.base.z - p.z) ** 2 < 100 && c.catchT < 0) c.duckT = t;
  }

  /** Sunshine, a drizzle (umbrellas up) or a rainbow after a shower. */
  setWeather(kind: WeatherKind): void {
    this.weather.set(kind);
    this.scenery.wet = this.weather.wet;
    this.scenery.refresh();
    for (const c of this.crowd) if (c.brolly) c.brolly.visible = kind === 'drizzle';
  }

  update(t: number, dt: number, camera?: THREE.Camera): void {
    if (this.borrowed && t > this.borrowed.until) this.returnFan();
    this.scenery.update(t, dt);
    if (camera) this.weather.update(t, dt, camera);
    this.flipScore(dt);
    const mood = t < this.crowdUntil ? this.crowdMood : 0;
    const waveAt = this.waveT >= 0 ? ((t - this.waveT) * 110) % 720 - 180 : 1e9;      // degrees round the ground
    if (this.waveT >= 0 && t - this.waveT > 6.5) this.waveT = -1;
    for (const c of this.crowd) {
      if (c.flag) c.flag.rotation.z = mood === 2 || mood === 1 ? Math.sin(t * 10 + c.seed) * 0.6 : 0;
      if (c.catchT >= 0 && t - c.catchT < 2.5) {
        // got it! both hands up, ball held high
        c.p.rest(); c.p.pointArm(0, new THREE.Vector3(-0.2, 1, 0.1)); c.p.pointArm(1, new THREE.Vector3(0.2, 1, 0.1));
        c.p.group.position.y = c.base.y + 0.25 + Math.abs(Math.sin((t - c.catchT) * 8)) * 0.15;
        continue;
      }
      if (c.spillT >= 0 && t - c.spillT < 2.8) {
        // soaked! arms flung wide, shaking it off, then a sad look down
        const k = t - c.spillT;
        c.p.rest(); c.p.pointArm(0, new THREE.Vector3(-1, 0.25 + Math.sin(k * 18) * 0.15, 0.2)); c.p.pointArm(1, new THREE.Vector3(1, 0.25 - Math.sin(k * 18) * 0.15, 0.2));
        c.p.body.rotation.z = Math.sin(k * 22) * 0.12 * Math.max(0, 1 - k / 2); c.p.body.rotation.x = k > 1.6 ? 0.35 : -0.1;
        c.p.group.position.y = c.base.y + 0.2;
        continue;
      } else if (c.spillT >= 0) c.spillT = -1;
      if (c.duckT >= 0 && t - c.duckT < 1.6) {
        // duck! hands over heads, heads down
        const k = Math.min(1, (t - c.duckT) * 6) * Math.min(1, (1.6 - (t - c.duckT)) * 3);
        c.p.sit(); c.p.body.rotation.x = 0.55 * k;
        c.p.pointArm(0, new THREE.Vector3(0.25, 0.9, -0.4)); c.p.pointArm(1, new THREE.Vector3(-0.25, 0.9, -0.4));
        c.p.group.position.y = c.base.y;
        continue;
      } else if (c.duckT >= 0) c.duckT = -1;
      let da = Math.abs(((c.angle - waveAt) % 360 + 540) % 360 - 180);
      if (this.waveT >= 0 && da < 14) {
        const k = 1 - da / 14;
        c.p.rest(); c.p.pointArm(0, new THREE.Vector3(-0.3, 1, 0)); c.p.pointArm(1, new THREE.Vector3(0.3, 1, 0));
        c.p.group.position.y = c.base.y + 0.3 * k;
        continue;
      }
      void da;
      if (mood === 2) { c.p.cheer(t, c.seed); c.p.group.position.y = c.base.y + 0.25; }
      else if (mood === 1) { c.p.sit(); c.p.clap(t, c.seed); c.p.root.position.y = c.p.hipJoint.y * 0.62; c.p.legs.forEach(l => l?.rotation.set(-1.45, 0, 0)); c.p.group.position.y = c.base.y; }
      else if (mood === 3) { c.p.sit(); c.p.pointArm(0, new THREE.Vector3(0.3, 0.8, -0.3)); c.p.pointArm(1, new THREE.Vector3(-0.3, 0.8, -0.3)); c.p.group.position.y = c.base.y; }
      else { c.p.sit(); c.p.body.rotation.z = Math.sin(t * 0.7 + c.seed) * 0.05; c.p.group.position.y = c.base.y; }
    }
    // the blimp circles slowly at 34 m; after a pop it tumbles away and comes back
    const b = this.blimp;
    if (this.blimpPop > 0) {
      this.blimpPop -= dt;
      b.rotation.z += dt * 3; b.rotation.x += dt * 1.3;
      b.position.y -= dt * 6;
      b.position.x += dt * 12;
      b.scale.multiplyScalar(1 - dt * 0.35);
      if (this.blimpPop <= 0) { b.rotation.set(0, 0, 0); b.scale.setScalar(1); this.blimpAngle = 120; }
    } else {
      this.blimpAngle += dt * 1.6;
      const p = round(this.blimpAngle, 66, 30 + Math.sin(t * 0.3) * 2);
      b.position.copy(p);
      b.rotation.y = -this.blimpAngle * deg + Math.PI;      // nose along its path
      b.rotation.z = Math.sin(t * 0.8) * 0.04;
    }
    const tb = this.targets.find(x => x.id === 'blimp');
    if (tb) tb.box.setFromCenterAndSize(b.position, new THREE.Vector3(12, 7, 12));
    if (this.flagCloth) this.flagCloth.rotation.y = Math.sin(t * 1.3) * 0.25;
  }

  /** Where the blimp will be `ahead` seconds from now (for steering a super shot at it). */
  blimpAhead(ahead: number): THREE.Vector3 {
    return round(this.blimpAngle + ahead * 1.6, 66, 30);
  }
}
