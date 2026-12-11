// The cartoon look for the characters (0.7.0, visual idea 1 + 6): soft three-step cel shading, a warm rim of light
// round the edges, and a thin dark outline (an inverted hull: the mesh again, pushed out along its normals and drawn
// back faces only). The outline goes only on the people near the camera; the fielders get the shading and rim.

import * as THREE from 'three';

let ramp: THREE.DataTexture | null = null;
/** Three soft steps of light: shadow, mid, lit. */
function gradient(): THREE.DataTexture {
  if (ramp) return ramp;
  const d = new Uint8Array([120, 120, 120, 255, 200, 200, 200, 255, 255, 255, 255, 255]);
  ramp = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;
  return ramp;
}

/** Shared rim colour and strength, set per ground (warm by day, cool blue under the floodlights). */
export const RIM = { colour: { value: new THREE.Color(0xffd9a0) }, strength: { value: 0.55 } };

/** A toon material with a rim light, for a textured (Tripo/Meshy) character. */
/** Sway vectors for one character's hair and clothes (mesh space), moved by its aFlex attribute (0.10.0). */
export interface Sway { hair: { value: THREE.Vector3 }; cloth: { value: THREE.Vector3 } }
export function newSway(): Sway { return { hair: { value: new THREE.Vector3() }, cloth: { value: new THREE.Vector3() } }; }

const SWAY_VS = (pre: string) => pre
  .replace('#include <common>', '#include <common>\nattribute vec2 aFlex;\nuniform vec3 uHair;\nuniform vec3 uCloth;')
  .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n  transformed += uHair * aFlex.x + uCloth * aFlex.y;');

export function toonMaterial(map: THREE.Texture | null, color: THREE.ColorRepresentation = 0xffffff, sway?: Sway): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ map, color, gradientMap: gradient() });
  m.onBeforeCompile = sh => {
    sh.uniforms.uRimCol = RIM.colour; sh.uniforms.uRimK = RIM.strength;
    if (sway) { sh.uniforms.uHair = sway.hair; sh.uniforms.uCloth = sway.cloth; sh.vertexShader = SWAY_VS(sh.vertexShader); }
    sh.fragmentShader = 'uniform vec3 uRimCol;\nuniform float uRimK;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
      float rimF = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
      outgoingLight += uRimCol * uRimK * smoothstep(0.55, 0.95, rimF) * (0.35 + 0.65 * diffuseColor.rgb);
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (sway ? 'slg-toon-rim-sway' : 'slg-toon-rim');
  return m;
}

const thick = { value: 0.012 };
const scaled = new Map<number, THREE.MeshBasicMaterial>();
/** The outline material (dark warm brown, never pure black) for a model whose bind-pose height is `h` model units. */
function outlineFor(h: number): THREE.MeshBasicMaterial {
  const k = Math.round(h * 100) / 100;
  let m = scaled.get(k);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: 0x2a1a12, side: THREE.BackSide });
    m.onBeforeCompile = sh => {
      sh.uniforms.uThick = thick;
      sh.vertexShader = 'uniform float uThick;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += normalize(normal) * uThick * ${(k / 1.5).toFixed(4)};`);
    };
    m.customProgramCacheKey = () => 'slg-outline-' + k;
    scaled.set(k, m);
  }
  return m;
}

/** Give every skinned mesh under `root` an outline twin that shares its geometry and skeleton. */
export function addOutline(root: THREE.Object3D, sway?: Sway): THREE.Object3D[] {
  const made: THREE.Object3D[] = [];
  const list: THREE.SkinnedMesh[] = [];
  root.traverse(o => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && !m.userData.outline) list.push(m); });
  for (const sk of list) {
    sk.geometry.computeBoundingBox();
    const bb = sk.geometry.boundingBox!;
    const h = Math.max(bb.max.y - bb.min.y, bb.max.z - bb.min.z, bb.max.x - bb.min.x);
    let om = outlineFor(h);
    if (sway) {
      // the outline sways with the hair it outlines
      const k = Math.round(h * 100) / 100;
      om = new THREE.MeshBasicMaterial({ color: 0x2a1a12, side: THREE.BackSide });
      om.onBeforeCompile = sh => {
        sh.uniforms.uThick = thick; sh.uniforms.uHair = sway.hair; sh.uniforms.uCloth = sway.cloth;
        sh.vertexShader = SWAY_VS('uniform float uThick;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed += normalize(normal) * uThick * ${(k / 1.5).toFixed(4)};`));
      };
      om.customProgramCacheKey = () => 'slg-outline-sway-' + k;
    }
    const o = new THREE.SkinnedMesh(sk.geometry, om);
    o.bind(sk.skeleton, sk.bindMatrix);
    o.userData.outline = true;
    o.frustumCulled = false;
    o.castShadow = false; o.receiveShadow = false;
    o.position.copy(sk.position); o.quaternion.copy(sk.quaternion); o.scale.copy(sk.scale);
    sk.parent!.add(o);
    made.push(o);
  }
  return made;
}

/** How thick the outline is (metres for a 1.5 m model); 0 hides it. */
export function setOutline(m: number): void { thick.value = m; }
