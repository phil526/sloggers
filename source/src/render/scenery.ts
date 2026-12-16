// 0.3.0, the ground-visuals update: a ground for each bowler (the village garden party, the seaside, the floodlit
// stadium), light that moves from afternoon to sunset (or into the night), a shader sky with drifting clouds and
// their shadows, birds, a breeze, bunting, life beyond the rope (picnics, deckchairs, a dog, kids, an ice-cream
// van), pitch detail (footmarks, a club crest, pitch marks) and grass tufts round the square.

import * as THREE from 'three';
import type { Assets } from './assets';
import { RIM } from './toon';
import { Person } from './people';
import { BOUNDARY_R, FIELD_CENTRE } from '../sim/physics';

export type GroundId = 'village' | 'seaside' | 'stadium';

const deg = Math.PI / 180;
const round = (a: number, r: number, y = 0) => new THREE.Vector3(FIELD_CENTRE.x + Math.sin(a * deg) * r, y, FIELD_CENTRE.z - Math.cos(a * deg) * r);
const faceCentre = (o: THREE.Object3D) => { o.rotation.y = Math.atan2(FIELD_CENTRE.x - o.position.x, FIELD_CENTRE.z - o.position.z); };
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- light through the day

interface Look {
  top: number; horizon: number; bottom: number;
  sun: number; sunI: number; elev: number; azim: number;       // degrees; azimuth 0 = from behind the bowler
  hemiSky: number; hemiGround: number; hemiI: number;
  fog: number; exposure: number; night: number; clouds: number;
}
const LOOKS: Record<string, Look> = {
  afternoon: { top: 0x2f7fd8, horizon: 0xcfe6f6, bottom: 0x6a8f4a, sun: 0xfff1d6, sunI: 2.6, elev: 52, azim: 210, hemiSky: 0xcfe8ff, hemiGround: 0x5a7a3a, hemiI: 1.25, fog: 0xcfe3f0, exposure: 1.05, night: 0, clouds: 1 },
  golden: { top: 0x3c78c8, horizon: 0xffd9a0, bottom: 0x6a7f3e, sun: 0xffc98a, sunI: 2.5, elev: 20, azim: 235, hemiSky: 0xffe1b8, hemiGround: 0x5e6a32, hemiI: 1.05, fog: 0xf2d6ac, exposure: 1.08, night: 0, clouds: 1 },
  sunset: { top: 0x37508f, horizon: 0xff9a5a, bottom: 0x4f5a30, sun: 0xff9a5c, sunI: 2.1, elev: 8, azim: 245, hemiSky: 0xffb48a, hemiGround: 0x4a4a30, hemiI: 0.9, fog: 0xe8a070, exposure: 1.12, night: 0, clouds: 0.85 },
  dusk: { top: 0x1c2a5a, horizon: 0x8a6a9a, bottom: 0x2a3a26, sun: 0xd8e4ff, sunI: 2.2, elev: 58, azim: 140, hemiSky: 0x8a9ad0, hemiGround: 0x3a4a30, hemiI: 0.9, fog: 0x5a5a80, exposure: 1.08, night: 0.4, clouds: 0.5 },
  night: { top: 0x070b1c, horizon: 0x1c2848, bottom: 0x10180f, sun: 0xf2f6ff, sunI: 2.5, elev: 62, azim: 135, hemiSky: 0x7a8ab8, hemiGround: 0x2a3a26, hemiI: 0.85, fog: 0x141c34, exposure: 1.1, night: 1, clouds: 0.25 },
};
const GROUND_TIMES: Record<GroundId, [string, string]> = { seaside: ['afternoon', 'golden'], village: ['golden', 'sunset'], stadium: ['dusk', 'night'] };
export const GROUND_NAME: Record<GroundId, string> = { village: 'DUNMORE C.C. · GARDEN PARTY', seaside: 'SANDBAY C.C. · BY THE SEA', stadium: 'GOOGLY PARK · UNDER THE LIGHTS' };

const ca = new THREE.Color(), cb = new THREE.Color();
const mixHex = (a: number, b: number, k: number, out: THREE.Color) => out.set(ca.set(a).lerp(cb.set(b), k));

// ---------------------------------------------------------------- the scenery

export interface SceneryHost {
  scene: THREE.Scene; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; mat: THREE.Material;
  grassMats: THREE.Material[]; renderer?: THREE.WebGLRenderer;
}

export class Scenery {
  readonly groups: Record<GroundId, THREE.Group> = { village: new THREE.Group(), seaside: new THREE.Group(), stadium: new THREE.Group() };
  /** Things that only belong to the village and seaside (the far tree ring, the hills): hidden at the stadium. */
  readonly countryside = new THREE.Group();
  ground: GroundId = 'village';
  readonly skyMat: THREE.ShaderMaterial;
  private clouds: THREE.Object3D[] = [];
  private cloudMat: THREE.MeshLambertMaterial | null = null;
  private cloudUniforms = { uCloud: { value: null as THREE.Texture | null }, uCloudOff: { value: new THREE.Vector2() }, uCloudK: { value: 0.22 } };
  private birds: { m: THREE.Mesh; a: number; r: number; h: number; sp: number; scatter: THREE.Vector3; flap: number }[] = [];
  private scatterT = -1;
  private bunting: { o: THREE.Object3D; seed: number }[] = [];
  readonly trees: { m: THREE.Object3D; r: number; h: number; shake: number; seed: number; base: number }[] = [];
  private boats: THREE.Object3D[] = [];
  private sheep: { m: THREE.Object3D; seed: number }[] = [];
  private seaMat: THREE.MeshLambertMaterial | null = null;
  private floodLamps: THREE.Mesh[] = [];
  private beamMat: THREE.ShaderMaterial | undefined;
  readonly dog: THREE.Object3D | null = null;
  private dogHome = new THREE.Vector3(); private dogGoal: THREE.Vector3 | null = null; private dogBack = 0;
  private kids: Person[] = [];
  readonly iceVan: THREE.Object3D | null = null;
  private pitchMarks: THREE.Mesh[] = []; private markNext = 0;
  readonly crest: THREE.Mesh;
  private crestTex: Partial<Record<GroundId, THREE.Texture>> = {};
  private blades: THREE.InstancedMesh | null = null;
  private bladeU = { uTime: { value: 0 } };
  private look: Look = { ...LOOKS.afternoon };
  /** 0..1: how rainy the light is (set by World.setWeather): duller sky, softer sun, more cloud. */
  wet = 0;
  private lastK = 0;

  constructor(public host: SceneryHost, private assets: Assets) {
    const s = host.scene;
    for (const g of Object.values(this.groups)) s.add(g);
    s.add(this.countryside);

    // the sky: a gradient dome with the sun's glow and, at night, stars
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, night: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform vec3 top, horizon, bottom, sunCol, sunDir; uniform float night; varying vec3 vDir;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.55, h), 0.8)) : mix(horizon, bottom, smoothstep(0.0, 0.08, -h));
          float s = max(dot(d, normalize(sunDir)), 0.0);
          c += sunCol * (pow(s, 600.0) * 2.5 + pow(s, 12.0) * 0.35) * (1.0 - night);
          if (night > 0.0 && h > 0.05) {
            vec2 g = vec2(atan(d.z, d.x) * 60.0, h * 90.0); vec2 id = floor(g); vec2 f = fract(g) - 0.5;
            float st = step(0.985, h21(id)) * smoothstep(0.12, 0.0, length(f));
            c += vec3(st) * night * (0.6 + 0.4 * h21(id + 3.1));
          }
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), this.skyMat);
    sky.renderOrder = -10;
    s.add(sky);

    // clouds: soft sprites drifting high up; the same pattern darkens the grass as their shadows pass
    const cloudTex = canvasTex(256, 128, g => {
      for (let i = 0; i < 14; i++) {
        const x = 40 + Math.random() * 176, y = 50 + Math.random() * 40, r = 22 + Math.random() * 28;
        const gr = g.createRadialGradient(x, y, 2, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
      }
    });
    // Blender puffs (slg_props.glb), lit by the sun; painted sprites only if the models are missing
    const cloudGeo = ['SLG_Cloud_A', 'SLG_Cloud_B', 'SLG_Cloud_C'].map(n => assets.get(n)).filter(Boolean) as THREE.BufferGeometry[];
    if (cloudGeo.length) this.cloudMat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, transparent: true, emissive: 0x9aa4b4 });
    for (let i = 0; i < 14; i++) {
      const a = hash(i + 1) * 360, r = 160 + hash(i + 9) * 220;
      let c: THREE.Object3D;
      if (this.cloudMat) {
        c = new THREE.Mesh(cloudGeo[i % cloudGeo.length], this.cloudMat);
        c.scale.setScalar(1.2 + hash(i + 2) * 1.1);
        c.rotation.y = hash(i + 6) * Math.PI * 2;
      } else {
        c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false }));
        const w = 60 + hash(i + 2) * 60; c.scale.set(w, w * 0.45, 1);
      }
      c.position.copy(round(a, r, 70 + hash(i + 4) * 60));
      this.clouds.push(c); s.add(c);
    }
    const shadowTex = canvasTex(256, 256, g => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 26; i++) {
        const x = Math.random() * 256, y = Math.random() * 256, r = 18 + Math.random() * 34;
        for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
          const gr = g.createRadialGradient(x + ox, y + oy, 2, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
        }
      }
    }, true);
    shadowTex.colorSpace = THREE.NoColorSpace;
    this.cloudUniforms.uCloud.value = shadowTex;
    for (const m of host.grassMats) this.cloudShadows(m);

    this.buildVillage();
    this.buildSeaside();
    this.buildStadium();
    this.buildNightRig();
    this.buildLife();
    this.buildBirds();
    this.buildBunting();
    // the club crest painted on the grass, off side of the pitch (where the batting camera sees it)
    this.crest = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.crest.rotation.x = -Math.PI / 2; this.crest.position.set(9.5, 0.02, -14);
    this.crest.receiveShadow = true;
    s.add(this.crest);
    this.cloudShadows(this.crest.material as THREE.Material);
    // pitch marks: where the ball has landed this match
    const markTex = canvasTex(64, 64, g => { const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(90,60,30,0.7)'); gr.addColorStop(1, 'rgba(90,60,30,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.42), new THREE.MeshBasicMaterial({ map: markTex, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = 0.016; m.visible = false; s.add(m); this.pitchMarks.push(m);
    }
    this.buildBlades();
    this.setGround('village');
    this.setTime(0);
  }

  /** Cloud shadows sliding over a ground material. */
  private cloudShadows(m: THREE.Material): void {
    const u = this.cloudUniforms;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec2 vCloudUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCloudUv = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = 'uniform sampler2D uCloud; uniform vec2 uCloudOff; uniform float uCloudK; varying vec2 vCloudUv;\n' +
        sh.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.rgb *= 1.0 - uCloudK * texture2D(uCloud, vCloudUv * 0.0045 + uCloudOff).r;\n#include <dithering_fragment>');
    };
    m.needsUpdate = true;
  }

  private mesh(name: string, at: THREE.Vector3, scale = 1, face = true): THREE.Mesh | null {
    const g = this.assets.get(name);
    if (!g) return null;
    const m = new THREE.Mesh(g, this.host.mat);
    m.position.copy(at); m.scale.setScalar(scale);
    if (face) { faceCentre(m); m.rotation.y += Math.PI; }   // village kit fronts export as -Z
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  // ---------------------------------------------------------------- the three grounds

  private buildVillage(): void {
    const g = this.groups.village;
    const add = (o: THREE.Object3D | null) => { if (o) g.add(o); return o; };
    // skyline beyond the trees: the church behind the bowler's arm, the pub and cottages, sheep on the hills
    add(this.mesh('SLG_Church', round(-14, 150), 1.4));
    add(this.mesh('SLG_Pub', round(24, 118), 1.2));
    for (const [a, r] of [[36, 124], [-28, 128], [-40, 120], [14, 132]]) add(this.mesh('SLG_Cottage', round(a, r), 1.2));
    for (let i = 0; i < 10; i++) {
      const m = add(this.mesh('SLG_Sheep', round(-60 + i * 13 + hash(i) * 6, 210 + hash(i + 5) * 30, 0), 2.2));
      if (m) { m.rotation.y = hash(i + 2) * 6; m.position.y = this.hillHeight(m.position); this.sheep.push({ m, seed: i * 1.3 }); }
    }
    // a river winding behind the trees on the off side, with a rowing boat
    const pts: THREE.Vector3[] = [];
    for (let a = -10; a <= 120; a += 5) pts.push(round(a, 96 + Math.sin(a * 0.09) * 6, 0.04));
    const river = new THREE.Mesh(this.ribbon(pts, 9), new THREE.MeshLambertMaterial({ color: 0x4f9fd0, emissive: 0x0a2440 }));
    river.receiveShadow = true;
    g.add(river);
    const boat = add(this.mesh('SLG_Boat', round(30, 96), 1.4, false));
    if (boat) this.boats.push(boat);
    // the garden party: a gazebo, rose beds and clipped hedges by the tea tent and pavilion
    add(this.mesh('SLG_Gazebo', round(-128, BOUNDARY_R + 12), 1.1));
    for (let i = 0; i < 10; i++) add(this.mesh('SLG_RoseBush', round(-150 + i * 6.5, BOUNDARY_R + 7.5 + (i % 2) * 1.2), 1.1));
    for (const a of [-44, -36, 136, 144]) add(this.mesh('SLG_Hedge', round(a, BOUNDARY_R + 8.5), 1));
  }

  private buildSeaside(): void {
    const g = this.groups.seaside;
    const add = (o: THREE.Object3D | null) => { if (o) g.add(o); return o; };
    // the sea fills everything behind the bowler's end, past a strip of sand
    const sand = new THREE.Mesh(new THREE.RingGeometry(BOUNDARY_R + 40, BOUNDARY_R + 62, 64, 1, 0.22 * Math.PI, 0.56 * Math.PI), new THREE.MeshLambertMaterial({ color: 0xe8d29a }));
    sand.rotation.x = -Math.PI / 2; sand.position.set(FIELD_CENTRE.x, 0.03, FIELD_CENTRE.z); sand.receiveShadow = true;
    g.add(sand);
    const seaTex = canvasTex(256, 256, c => {
      c.fillStyle = '#2f86c8'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.25})`; c.fillRect(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 14, 2); }
    }, true);
    seaTex.repeat.set(30, 30);
    this.seaMat = new THREE.MeshLambertMaterial({ map: seaTex, emissive: 0x0a2a48 });
    const sea = new THREE.Mesh(new THREE.RingGeometry(BOUNDARY_R + 60, 600, 64, 1, 0.2 * Math.PI, 0.6 * Math.PI), this.seaMat);
    sea.rotation.x = -Math.PI / 2; sea.position.set(FIELD_CENTRE.x, 0.06, FIELD_CENTRE.z);
    g.add(sea);
    const pier = add(this.mesh('SLG_Pier', round(22, BOUNDARY_R + 92), 1.3, false));
    if (pier) { pier.rotation.y = Math.atan2(pier.position.x - FIELD_CENTRE.x, pier.position.z - FIELD_CENTRE.z) + Math.PI; }
    add(this.mesh('SLG_Lighthouse', round(-34, BOUNDARY_R + 120), 1.6));
    for (const a of [-16, 6, 34]) add(this.mesh('SLG_BeachHuts', round(a, BOUNDARY_R + 50), 1.1));
    const boat = add(this.mesh('SLG_Boat', round(-6, BOUNDARY_R + 110), 2.4, false));
    if (boat) this.boats.push(boat);
    // white cliffs either side of the bay, rocks in the shallows, sailing boats out at sea
    for (const [a, r, sc] of [[-52, BOUNDARY_R + 150, 1.6], [58, BOUNDARY_R + 165, 1.8]] as const) add(this.mesh('SLG_Cliff', round(a, r), sc));
    for (const [a, r] of [[-24, BOUNDARY_R + 74], [40, BOUNDARY_R + 80], [12, BOUNDARY_R + 96]] as const) add(this.mesh('SLG_Rocks', round(a, r), 1.2));
    for (const [a, r] of [[-20, BOUNDARY_R + 140], [16, BOUNDARY_R + 190], [44, BOUNDARY_R + 128]] as const) {
      const sb = add(this.mesh('SLG_Sailboat', round(a, r), 2.2, false));
      if (sb) this.boats.push(sb);
    }
  }

  private buildStadium(): void {
    const g = this.groups.stadium;
    // the outer bowl closes the stadium in; city towers rise beyond it with their windows lit
    const bowl = this.mesh('SLG_Bowl', new THREE.Vector3(FIELD_CENTRE.x, 0, FIELD_CENTRE.z), 1, false);
    if (bowl) { bowl.castShadow = false; g.add(bowl); }
    const winMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    for (const [a, r, n] of [[-30, 230, 'A'], [20, 260, 'B'], [70, 240, 'A'], [140, 250, 'B'], [-150, 235, 'A'], [-95, 255, 'B'], [110, 265, 'A'], [-60, 270, 'B']] as const) {
      const c = this.mesh(`SLG_City_${n}`, round(a, r), 1.4);
      if (!c) continue;
      c.castShadow = false; g.add(c);
      const lg = this.assets.get(`SLG_CityLights_${n}`);
      if (lg) { const l = new THREE.Mesh(lg, winMat); l.position.copy(c.position); l.rotation.copy(c.rotation); l.scale.copy(c.scale); g.add(l); }
    }
    // stands all round behind the boards, leaving gaps where the pavilion, scoreboard, tent and car park are
    for (let a = -180; a < 180; a += 15) {
      if ((a > -80 && a < -40) || (a > -120 && a < -96) || (a > 36 && a < 62) || (a > 74 && a < 126) || Math.abs(a) < 8) continue;
      const m = this.mesh('SLG_Stand', round(a, BOUNDARY_R + 22), 1);
      if (m) { m.scale.x = 0.62; g.add(m); }
    }
    for (const a of [-40, 40, -140, 140]) this.floodlight(g, a, BOUNDARY_R + 34, 1.1);
  }

  /** A floodlight mast with its glowing lamps and a faint beam (the lamps only show after dark). */
  private floodlight(g: THREE.Group, a: number, r: number, scale: number): void {
    const m = this.mesh('SLG_Floodlight', round(a, r), scale);
    if (!m) return;
    g.add(m);
    // the lamps glow: a halo sprite at the top of each mast
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(64, 64, c => { const gr = c.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,250,230,1)'); gr.addColorStop(0.3, 'rgba(255,245,215,0.5)'); gr.addColorStop(1, 'rgba(255,245,215,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64); }), transparent: true, depthWrite: false, fog: false }));
    halo.position.copy(m.position).add(new THREE.Vector3(0, 35 * scale / 1.1, 0)); halo.scale.setScalar(22);
    g.add(halo); this.floodLamps.push(halo as unknown as THREE.Mesh);
    // 0.7.0 bloom: a wide soft glow round each lamp and a faint beam of light down onto the field
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo.material.map, color: 0xbfd4ff, transparent: true, opacity: 0.35, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    glow.position.copy(halo.position); glow.scale.setScalar(70);
    g.add(glow); this.floodLamps.push(glow as unknown as THREE.Mesh);
    const top = halo.position.clone(), aim = new THREE.Vector3(FIELD_CENTRE.x * 0.5 + top.x * 0.15, 0, FIELD_CENTRE.z * 0.5 + top.z * 0.15);
    const len = top.distanceTo(aim);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 22, len, 24, 1, true), this.beamMat ??= new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main() { vY = uv.y; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main() { float side = pow(abs(dot(vN, vV)), 1.5); float a = vY * vY * 0.07 * side; gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * a, 1.0); }',
    }));
    beam.position.copy(top).add(aim).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(aim).normalize());
    g.add(beam); this.floodLamps.push(beam);
  }

  /** 0.11.0 night matches: masts for the village and the seaside, shown only when a match there is played at night. */
  readonly nightRig = new THREE.Group();
  night = false;
  private buildNightRig(): void {
    this.host.scene.add(this.nightRig);
    for (const a of [-48, 48, -132, 132]) this.floodlight(this.nightRig, a, BOUNDARY_R + 24, 0.85);
    this.nightRig.visible = false;
  }
  setNight(on: boolean): void { this.night = on; this.nightRig.visible = on && this.ground !== 'stadium'; }

  /** Life beyond the rope, at every ground: picnics, deckchairs, a dog, kids having their own game, an ice-cream van. */
  private buildLife(): void {
    const s = this.host.scene;
    const add = (o: THREE.Object3D | null) => { if (o) s.add(o); return o; };
    for (const a of [-8, 9, -58, 120]) add(this.mesh('SLG_Picnic', round(a, BOUNDARY_R + 7.5), 1.4));
    for (const [a, r] of [[-12, 6.8], [-10, 7.4], [12, 6.8], [14.5, 7.2], [36, 7], [-36, 7.2], [-170, 7], [170, 7]] as const) {
      const m = add(this.mesh('SLG_Deckchair', round(a, BOUNDARY_R + r), 1.5));
      if (m) m.rotation.y += (hash(a) - 0.5) * 0.6;
    }
    (this as { iceVan: THREE.Object3D | null }).iceVan = add(this.mesh('SLG_IceVan', round(24, BOUNDARY_R + 13), 1.3));
    if (this.iceVan) this.iceVan.rotation.y += Math.PI / 2;
    const dog = add(this.mesh('SLG_Dog', round(-6, BOUNDARY_R + 7), 1.3, false));
    (this as { dog: THREE.Object3D | null }).dog = dog;
    if (dog) { this.dogHome.copy(dog.position); faceCentre(dog); }
    // kids playing their own game behind the bowler's arm, off to the leg side
    const sets = ['Student', 'Jogger', 'Shopper'].map(k => this.assets.person('LDN_Pedestrian_' + k)).filter(Boolean);
    sets.forEach((set, i) => {
      const p = new Person(set!, this.host.mat, 0.6);
      p.group.position.copy(round(-24 + i * 2.2, BOUNDARY_R + 15 + (i === 1 ? 6 : 0)));
      p.group.rotation.y = i === 1 ? Math.atan2(-Math.sin(-24 * deg), Math.cos(-24 * deg)) : 0;
      s.add(p.group); this.kids.push(p);
    });
  }

  private buildBirds(): void {
    const g = this.assets.get('SLG_Gull');
    if (!g) return;
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(g, this.host.mat);
      m.scale.setScalar(2.2);
      this.host.scene.add(m);
      this.birds.push({ m, a: i * 40 + hash(i) * 20, r: 40 + hash(i + 3) * 30, h: 24 + hash(i + 6) * 10, sp: 7 + hash(i + 8) * 4, scatter: new THREE.Vector3(), flap: hash(i) * 6 });
    }
  }

  /** Strings of bunting along the pavilion front and round the tea tent. */
  private buildBunting(): void {
    const cols = [0xe4002b, 0xffffff, 0x1f3a7a, 0xffc526, 0x1e8e4a];
    const buntGeo = this.assets.get('SLG_Bunting');
    const line = (a0: number, a1: number, r: number, h: number) => {
      const p0 = round(a0, r, h), p1 = round(a1, r, h);
      if (buntGeo) {
        const m = new THREE.Mesh(buntGeo, this.host.mat);
        m.scale.set(p0.distanceTo(p1) / 8, 1, 1);
        const piv = new THREE.Group();
        piv.position.copy(p0).lerp(p1, 0.5);
        piv.rotation.y = Math.atan2(-(p1.z - p0.z), p1.x - p0.x);
        piv.add(m);
        this.host.scene.add(piv);
        this.bunting.push({ o: m, seed: a0 });
        return;
      }
      const geo = new THREE.BufferGeometry();
      const pos: number[] = [], col: number[] = [];
      const n = Math.max(6, Math.round(p0.distanceTo(p1) / 0.8));
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const x = (k - 0.5) * p0.distanceTo(p1), sag = -Math.sin(Math.PI * k) * 0.9;
        pos.push(x - 0.3, sag, 0, x + 0.3, sag, 0, x, sag - 0.55, 0);
        c.set(cols[i % cols.length]);
        for (let j = 0; j < 3; j++) col.push(c.r, c.g, c.b);
      }
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => [0, 0.8, 0.6][i % 3]), 3));
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      const piv = new THREE.Group();
      piv.position.copy(p0).lerp(p1, 0.5);
      piv.rotation.y = Math.atan2(-(p1.z - p0.z), p1.x - p0.x);
      piv.add(m);
      this.host.scene.add(piv);
      this.bunting.push({ o: m, seed: a0 });
    };
    line(-74, -50, BOUNDARY_R + 9, 5.2);
    line(-116, -100, BOUNDARY_R + 8, 3.6);
    line(-20, -4, BOUNDARY_R + 4.6, 2.4);
    line(4, 20, BOUNDARY_R + 4.6, 2.4);
    line(140, 160, BOUNDARY_R + 4.6, 2.4);
  }

  /** Grass tufts round the square, swaying in the breeze (0.7.0: lusher, lit from above on both sides, gusts that
   *  roll across the outfield). */
  private buildBlades(): void {
    const tuft = new THREE.BufferGeometry();
    const p: number[] = [], c: number[] = [];
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + 0.3, w = 0.018, h = 0.05 + (i % 3) * 0.018, off = 0.03;
      const ox = Math.cos(a * 2.3) * off, oz = Math.sin(a * 2.3) * off;
      const dx = Math.cos(a) * w, dz = Math.sin(a) * w;
      p.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox + Math.cos(a + 1.6) * 0.025, h, oz + Math.sin(a + 1.6) * 0.025);
      c.push(0.1, 0.3, 0.05, 0.1, 0.3, 0.05, 0.34, 0.62, 0.14);
    }
    tuft.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    tuft.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    // lit like the ground under them
    tuft.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const u = this.bladeU;
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float gust = 0.5 + 0.5 * sin(uTime * 1.1 - ip.x * 0.09 - ip.z * 0.06);
        float sway = sin(uTime * 2.6 + ip.x * 0.4 + ip.z * 0.3) * 0.35 + gust * 0.9;
        transformed.x += sway * position.y * 0.55;
        transformed.z += gust * position.y * 0.25;`);
      // both sides lit from above (a back face would otherwise be lit from below and go black)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize( vNormal );');
    };
    const N = 7000;
    const im = new THREE.InstancedMesh(tuft, mat, N);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    let n = 0;
    for (let i = 0; n < N && i < N * 4; i++) {
      const a = hash(i * 3.1) * Math.PI * 2, r = 2.6 + Math.pow(hash(i * 7.7), 0.7) * 34;
      const x = Math.sin(a) * r, z = -10 - Math.cos(a) * r;
      if (Math.abs(x) < 1.75 && z > -22.6 && z < 2.6) continue;      // keep off the pitch
      if (z > 1.5 && Math.abs(x) < 4) continue;                     // nothing right under the camera
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, hash(i) * 6.28);
      const k = 0.9 + hash(i * 1.9) * 0.9; sc.set(k * 1.2, k, k * 1.2);
      m4.compose(new THREE.Vector3(x, 0, z), q, sc);
      im.setMatrixAt(n++, m4);
    }
    im.count = n;
    im.receiveShadow = true;
    this.blades = im;
    this.host.scene.add(im);
  }

  private ribbon(pts: THREE.Vector3[], w: number): THREE.BufferGeometry {
    const pos: number[] = [], idx: number[] = [];
    pts.forEach((p, i) => {
      const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
      const dx = q.x - o.x, dz = q.z - o.z, l = Math.hypot(dx, dz) || 1;
      pos.push(p.x - dz / l * w / 2, p.y, p.z + dx / l * w / 2, p.x + dz / l * w / 2, p.y, p.z - dx / l * w / 2);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  /** The far hills are half-spheres; sheep stand on them. */
  private hillHeight(p: THREE.Vector3): number { void p; return 9; }

  private crestFor(id: GroundId): THREE.Texture {
    const name = { village: ['DUNMORE', 'C.C.'], seaside: ['SANDBAY', 'C.C.'], stadium: ['GOOGLY', 'PARK'] }[id];
    const col = { village: '#1f3a7a', seaside: '#0f7fb8', stadium: '#7a1630' }[id];
    return this.crestTex[id] ??= canvasTex(256, 256, g => {
      g.translate(128, 128);
      g.beginPath(); g.moveTo(-90, -100); g.lineTo(90, -100); g.lineTo(90, 10); g.quadraticCurveTo(90, 80, 0, 115); g.quadraticCurveTo(-90, 80, -90, 10); g.closePath();
      g.fillStyle = col; g.fill(); g.lineWidth = 10; g.strokeStyle = '#fff6df'; g.stroke();
      g.fillStyle = '#ffc526'; g.font = '900 36px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText(name[0], 0, -48); g.fillText(name[1], 0, 76);
      // crossed bats and a ball
      g.strokeStyle = '#fff6df'; g.lineWidth = 12; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-40, -20); g.lineTo(40, 45); g.moveTo(40, -20); g.lineTo(-40, 45); g.stroke();
      g.fillStyle = '#e4002b'; g.beginPath(); g.arc(0, 10, 13, 0, Math.PI * 2); g.fill();
    });
  }

  // ---------------------------------------------------------------- switching and the time of day

  setGround(id: GroundId): void {
    this.ground = id;
    for (const [k, g] of Object.entries(this.groups)) g.visible = k === id;
    this.nightRig.visible = this.night && id !== 'stadium';
    this.countryside.visible = id !== 'stadium';
    // by the sea: no trees or hills in the way of the view out past the bowler
    for (const o of this.countryside.children) {
      const a = Math.atan2(o.position.x - FIELD_CENTRE.x, -(o.position.z - FIELD_CENTRE.z)) * 180 / Math.PI;
      const r = Math.hypot(o.position.x - FIELD_CENTRE.x, o.position.z - FIELD_CENTRE.z);
      o.visible = !(id === 'seaside' && Math.abs(a) < 56 && r > BOUNDARY_R + 4);
    }
    (this.crest.material as THREE.MeshLambertMaterial).map = this.crestFor(id);
    (this.crest.material as THREE.MeshLambertMaterial).needsUpdate = true;
    for (const b of this.birds) b.m.visible = id !== 'stadium';
    for (const m of this.pitchMarks) m.visible = false;
  }

  /** k: how far through the innings (0 first ball .. 1 last), for the light. */
  setTime(k: number): void {
    this.lastK = k;
    const [a, b] = this.night && this.ground !== 'stadium' ? ['night', 'night'] : GROUND_TIMES[this.ground];
    const A = LOOKS[a], B = LOOKS[b];
    const L = this.look;
    const num = (x: keyof Look) => (A[x] as number) + ((B[x] as number) - (A[x] as number)) * k;
    for (const key of ['sunI', 'elev', 'azim', 'hemiI', 'exposure', 'night', 'clouds'] as const) (L[key] as number) = num(key);
    const w = this.wet * (1 - L.night * 0.6);
    L.clouds = Math.min(1, L.clouds + w * 0.8);
    const u = this.skyMat.uniforms;
    mixHex(A.top, B.top, k, u.top.value); mixHex(A.horizon, B.horizon, k, u.horizon.value); mixHex(A.bottom, B.bottom, k, u.bottom.value);
    if (w > 0) { u.top.value.lerp(new THREE.Color(0x7d8a9c), w * 0.7); u.horizon.value.lerp(new THREE.Color(0xb9c1c8), w * 0.6); }
    const sun = this.host.sun;
    mixHex(A.sun, B.sun, k, sun.color); sun.intensity = L.sunI * (1 - w * 0.5);
    if (w > 0) sun.color.lerp(new THREE.Color(0xdfe6ee), w * 0.5);
    const el = L.elev * deg, az = L.azim * deg;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    sun.position.copy(sun.target.position).addScaledVector(dir, 90);
    u.sunDir.value.copy(dir); u.sunCol.value.copy(sun.color); u.night.value = L.night;
    const hemi = this.host.hemi;
    mixHex(A.hemiSky, B.hemiSky, k, hemi.color); mixHex(A.hemiGround, B.hemiGround, k, hemi.groundColor); hemi.intensity = L.hemiI;
    const fog = this.host.scene.fog as THREE.Fog;
    mixHex(A.fog, B.fog, k, fog.color);
    if (w > 0) fog.color.lerp(new THREE.Color(0xaab4bf), w * 0.6);
    if (this.host.renderer) this.host.renderer.toneMappingExposure = L.exposure;
    if (this.cloudMat) {
      this.cloudMat.opacity = Math.min(1, 1.05 * L.clouds + 0.15);
      this.cloudMat.emissive.copy(sun.color).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(L.night > 0.5 ? 0.12 : 0.42);
    } else for (const c of this.clouds) {
      const m = (c as THREE.Sprite).material;
      m.opacity = 0.9 * L.clouds;
      m.color.copy(sun.color).lerp(new THREE.Color(0xffffff), 0.5).multiplyScalar(L.night > 0.5 ? 0.35 : 1);
    }
    this.cloudUniforms.uCloudK.value = 0.22 * L.clouds * (1 - L.night);
    for (const l of this.floodLamps) l.visible = L.night > 0.2;
    // the cartoon rim light: the sun's colour by day, cool blue under the floodlights
    RIM.colour.value.copy(sun.color).lerp(new THREE.Color(0xa8c8ff), Math.min(1, L.night * 1.4));
    RIM.strength.value = (0.5 + 0.25 * L.night) * (1 - w * 0.4);
    document.documentElement.dataset.ground = this.ground;
  }

  /** Dark enough for floodlights (and fireworks). */
  get dark(): boolean { return this.look.night > 0.5; }

  /** Light again at the same time of day (after the weather changes). */
  refresh(): void { this.setTime(this.lastK); }

  /** A ball has pitched here: leave a mark. */
  pitchMark(x: number, z: number): void {
    const m = this.pitchMarks[this.markNext++ % this.pitchMarks.length];
    m.position.set(x, 0.016, z); m.rotation.z = (hash(x * 13 + z) - 0.5) * 0.6; m.visible = true;
  }
  clearMarks(): void { for (const m of this.pitchMarks) m.visible = false; }

  /** A six or four: the birds take off, and the dog runs for the ball. */
  scatterBirds(): void {
    this.scatterT = 0;
    for (const b of this.birds) b.scatter.set((hash(b.a) - 0.5) * 30, 14 + hash(b.r) * 10, (hash(b.h) - 0.5) * 30);
  }
  fetch(at: THREE.Vector3): void {
    if (!this.dog) return;
    this.dogGoal = at.clone().setY(0); this.dogBack = 0; this.dogPath.length = 0;
  }
  /** A crowd moment (0.8.0): the dog gets loose and zig-zags across the outfield, then trots home. Returns false
   *  if there is no dog here or it is busy. */
  invade(rand: () => number): boolean {
    if (!this.dog) return false;
    const a0 = Math.atan2(this.dogHome.x - FIELD_CENTRE.x, -(this.dogHome.z - FIELD_CENTRE.z));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 5; i++) {
      const a = a0 + (i - 2) * 0.35 + (rand() - 0.5) * 0.2, r = 30 + (i % 2) * 14 + rand() * 6;
      pts.push(new THREE.Vector3(FIELD_CENTRE.x + Math.sin(a) * r, 0, FIELD_CENTRE.z - Math.cos(a) * r));
    }
    this.dogGoal = pts.shift()!; this.dogPath = pts; this.dogBack = 0;
    return true;
  }
  private dogPath: THREE.Vector3[] = [];

  addTree(m: THREE.Object3D, scale: number): void {
    this.trees.push({ m, r: 2.2 * scale, h: 5.5 * scale, shake: 0, seed: hash(m.position.x + m.position.z) * 6, base: m.rotation.z });
  }
  /** Did something fly into a tree? Returns the tree (and starts it shaking). */
  hitTree(p: THREE.Vector3): { m: THREE.Object3D } | null {
    for (const t of this.trees) {
      if (!t.m.visible || !t.m.parent?.visible) continue;
      const dx = p.x - t.m.position.x, dz = p.z - t.m.position.z;
      if (dx * dx + dz * dz < t.r * t.r && p.y > t.h * 0.35 && p.y < t.h * 1.1) { if (t.shake < 0.5) { t.shake = 1; return t; } return null; }
    }
    return null;
  }

  update(t: number, dt: number): void {
    // clouds drift, their shadows slide with them
    for (const c of this.clouds) { c.position.x += dt * 1.6; if (c.position.x > 400) c.position.x -= 800; }
    this.cloudUniforms.uCloudOff.value.set(-t * 0.0072, 0.0);
    this.bladeU.uTime.value = t;
    if (this.seaMat?.map) this.seaMat.map.offset.set(t * 0.004, t * 0.0025);
    // birds circle; after a big hit they scatter upwards and drift back
    if (this.scatterT >= 0) { this.scatterT += dt; if (this.scatterT > 6) this.scatterT = -1; }
    const sk = this.scatterT < 0 ? 0 : Math.sin(Math.min(1, this.scatterT / 6) * Math.PI);
    for (const b of this.birds) {
      b.a += dt * b.sp * (1 + sk);
      const p = round(b.a, b.r, b.h);
      b.m.position.copy(p).addScaledVector(b.scatter, sk);
      b.m.rotation.set(0, -b.a * deg + Math.PI / 2, 0);
      b.m.rotation.z = Math.sin(t * (sk > 0 ? 14 : 5) + b.flap) * (sk > 0 ? 0.5 : 0.25);
    }
    // the breeze: trees and bunting sway; a tree that was hit shakes hard
    for (const tr of this.trees) {
      tr.shake = Math.max(0, tr.shake - dt * 0.8);
      tr.m.rotation.z = tr.base + Math.sin(t * 0.9 + tr.seed) * 0.012 + Math.sin(t * 26) * 0.08 * tr.shake;
    }
    for (const b of this.bunting) b.o.rotation.x = Math.sin(t * 2.2 + b.seed) * 0.25;
    for (const s of this.sheep) s.m.rotation.x = Math.max(0, Math.sin(t * 0.7 + s.seed)) * 0.12;      // grazing
    for (const bt of this.boats) { bt.position.y = 0.05 + Math.sin(t * 1.5) * 0.08; bt.rotation.z = Math.sin(t * 1.2) * 0.05; bt.rotation.y = Math.sin(t * 0.1) * 0.6; }
    // the dog: trots out to the ball after a boundary, then back to the picnic
    const d = this.dog;
    if (d) {
      const goal = this.dogGoal ?? this.dogHome;
      const v = new THREE.Vector3().subVectors(goal, d.position); v.y = 0;
      const dist = v.length();
      if (dist > 0.3) {
        const sp = this.dogGoal ? 7 : 3;
        d.position.addScaledVector(v.normalize(), Math.min(dist, sp * dt));
        d.rotation.y = Math.atan2(v.x, v.z);
        d.position.y = Math.abs(Math.sin(t * 16)) * 0.08;
      } else if (this.dogGoal && this.dogPath.length) {
        this.dogGoal = this.dogPath.shift()!;            // on the pitch: on to the next zig or zag
      } else if (this.dogGoal) {
        this.dogBack += dt;
        d.position.y = Math.abs(Math.sin(t * 8)) * 0.15;              // a happy bounce
        if (this.dogBack > 1.6) this.dogGoal = null;
      } else d.position.y = 0;
    }
    // the kids' game: one bowls, one swings, one keeps wicket
    this.kids.forEach((p, i) => {
      const ph = (t * 0.8) % 3;
      p.rest();
      if (i === 0) { const k = Math.min(1, ph); p.pointArm(1, new THREE.Vector3(0, Math.cos(k * Math.PI * 1.5), -Math.sin(k * Math.PI * 1.5))); }
      else if (i === 1) { const k = ph > 1 && ph < 1.4 ? (ph - 1) / 0.4 : ph >= 1.4 ? 1 : 0; p.pointArm(0, new THREE.Vector3(-0.6 + k * 1.2, 0.4 - k * 0.6, -0.6)); p.pointArm(1, new THREE.Vector3(-0.5 + k * 1.2, 0.4 - k * 0.6, -0.6)); }
      else { p.root.position.y = p.hipJoint.y * 0.7; p.pointArm(0, new THREE.Vector3(0.1, -0.3, -1)); p.pointArm(1, new THREE.Vector3(-0.1, -0.3, -1)); }
    });
  }
}
