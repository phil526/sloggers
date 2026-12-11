// The game's Blender models (and the ones borrowed from RUSH HOUR). Everything is inside the single-file page as
// data: addresses, so files are decoded by hand (the Claude artifact page may not fetch data: addresses).
// Each Blender object is baked into ONE geometry with its flat material colours turned into vertex colours, so it
// draws in one call with the game's own lighting (Rush Hour's method).

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const files = import.meta.glob('../../assets/models/*.{glb,jpg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const url = (name: string) => Object.entries(files).find(([k]) => k.endsWith('/' + name))?.[1];
import goldMatcapUrl from '../../assets/rh_matcap_gold.jpg?url';
import motionsUrl from '../../assets/anim/slg_motions.bin?url';
import { parseMotions, setMotions } from './motions';

export async function fetchBytes(u: string): Promise<ArrayBuffer> {
  if (u.startsWith('data:')) {
    const bin = atob(u.slice(u.indexOf(',') + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  const res = await fetch(u);
  if (!res.ok) throw new Error(`asset ${u}: ${res.status}`);
  return res.arrayBuffer();
}

export function loadImage(u: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = u; });
}

const col = new THREE.Color();
const m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), v = new THREE.Vector3();

/** One top-level object of a GLB baked to vertex colours, with its origin at the object's own origin. */
function bake(root: THREE.Object3D, tint?: (name: string, c: THREE.Color) => void): THREE.BufferGeometry | null {
  const inverse = new THREE.Matrix4().makeTranslation(-root.position.x, -root.position.y, -root.position.z);
  const pos: number[] = [], nor: number[] = [], cols: number[] = [], idx: number[] = [];
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
    if (!p || !n) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : p.count, materialIndex: 0 }];
    m4.multiplyMatrices(inverse, mesh.matrixWorld);
    n3.getNormalMatrix(m4);
    // per-vertex colour from whichever group (material) uses the vertex
    const vcol = new Float32Array(p.count * 3);
    const index = g.getIndex();
    for (const gr of groups) {
      const m = mats[gr.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      col.copy(m.color);
      tint?.(m.name, col);
      for (let i = gr.start; i < gr.start + gr.count; i++) {
        const vi = index ? index.getX(i) : i;
        vcol[vi * 3] = col.r; vcol[vi * 3 + 1] = col.g; vcol[vi * 3 + 2] = col.b;
      }
    }
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m4); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(n3).normalize(); nor.push(v.x, v.y, v.z);
      cols.push(vcol[i * 3], vcol[i * 3 + 1], vcol[i * 3 + 2]);
    }
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
  });
  if (!pos.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

export interface PartSet {
  /** Geometry per part (body, leg_l, leg_r, arm_l, arm_r, bat) and the joint each turns about, in the model's space. */
  parts: Map<string, { geo: THREE.BufferGeometry; joint: THREE.Vector3 }>;
}

export class Assets {
  /** Baked geometries by Blender object name (SLG_Pavilion, LDN_Prop_Tree_Round, ...). */
  readonly geo = new Map<string, THREE.BufferGeometry>();
  readonly joint = new Map<string, THREE.Vector3>();
  readonly errors: string[] = [];
  matcapGold: THREE.Texture | null = null;
  /** The batter as a rigged 3D model, when its files are present. */
  batterModel: { scene: THREE.Object3D; texture: THREE.Texture | null } | null = null;
  /** The cast as skinned Blender characters (tools/blender/make_cast.py): slg_cast_<key>.glb scenes by key. */
  readonly castModels = new Map<string, THREE.Object3D>();
  /** The cast as Tripo-made, Tripo-rigged characters (0.6.0): slg_tripo_<key>.glb + .jpg, by key. Preferred over castModels. */
  readonly tripoModels = new Map<string, { scene: THREE.Object3D; texture: THREE.Texture | null }>();

  async load(onProgress: (f: number) => void = () => {}): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const parse = (u: string) => fetchBytes(u).then(buf => new Promise<GLTF>((resolve, reject) => loader.parse(buf, '', resolve, reject)));
    const names = Object.keys(files).map(k => k.split('/').pop()!).filter(n => n.endsWith('.glb') && !n.startsWith('slg_character_') && !n.startsWith('slg_tripo_'));
    const castNames = names.filter(n => n.startsWith('slg_cast_'));
    let done = 0;
    await Promise.all(names.map(async n => {
      try {
        const g = await parse(url(n)!);
        if (castNames.includes(n)) { this.castModels.set(n.slice(9, -4), g.scene); onProgress(++done / (names.length + 2)); return; }
        g.scene.updateWorldMatrix(true, true);
        for (const child of g.scene.children) {
          const geo = bake(child);
          if (geo) { this.geo.set(child.name, geo); this.joint.set(child.name, child.position.clone()); }
        }
      } catch (e) { this.errors.push(n + ': ' + e); }
      onProgress(++done / (names.length + 2));
    }));
    const gold = await loadImage(goldMatcapUrl);
    if (gold) { this.matcapGold = new THREE.Texture(gold); this.matcapGold.colorSpace = THREE.SRGBColorSpace; this.matcapGold.needsUpdate = true; }
    const bm = url('slg_character_batter.glb'), bt = url('slg_character_batter.jpg');
    if (bm) {
      try {
        const [g, img] = await Promise.all([parse(bm), bt ? loadImage(bt) : Promise.resolve(null)]);
        let texture: THREE.Texture | null = null;
        if (img) { texture = new THREE.Texture(img); texture.flipY = false; texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; texture.needsUpdate = true; }
        this.batterModel = { scene: g.scene, texture };
      } catch (e) { this.errors.push('batter model: ' + e); }
    }
    try { setMotions(parseMotions(await fetchBytes(motionsUrl))); } catch (e) { this.errors.push('motions: ' + e); }
    const tripo = Object.keys(files).map(k => k.split('/').pop()!).filter(n => n.startsWith('slg_tripo_') && n.endsWith('.glb'));
    await Promise.all(tripo.map(async n => {
      const key = n.slice(10, -4), tu = url(`slg_tripo_${key}.jpg`);
      try {
        const [g, img] = await Promise.all([parse(url(n)!), tu ? loadImage(tu) : Promise.resolve(null)]);
        let texture: THREE.Texture | null = null;
        if (img) { texture = new THREE.Texture(img); texture.flipY = false; texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; texture.needsUpdate = true; }
        this.tripoModels.set(key, { scene: g.scene, texture });
      } catch (e) { this.errors.push(n + ': ' + e); }
    }));
    onProgress(1);
  }

  get(name: string): THREE.BufferGeometry | null { return this.geo.get(name) ?? null; }

  /** The parts of a person: SLG_Ravi_body, SLG_Ravi_arm_l ... or LDN_Pedestrian_Granny_body ... */
  person(prefix: string): PartSet | null {
    const parts = new Map<string, { geo: THREE.BufferGeometry; joint: THREE.Vector3 }>();
    for (const p of ['body', 'leg_l', 'leg_r', 'arm_l', 'arm_r', 'bat']) {
      const g = this.geo.get(`${prefix}_${p}`);
      if (g) parts.set(p, { geo: g, joint: this.joint.get(`${prefix}_${p}`)!.clone() });
    }
    return parts.has('body') ? { parts } : null;
  }
}
