// Faces that react (0.6.0): the Tripo characters' faces are painted into their textures, so expressions are laid
// over them on the head bone: skin-coloured eyelids that blink, and a mouth patch that grins, gasps or pouts. Where
// each part sits per character comes from tools/tripo/face_pick.py (faces-data.ts).

import * as THREE from 'three';
import { FACES, type FaceData } from './faces-data';

export type Mood = '' | 'grin' | 'pout' | 'gasp';

const mouthTex = new Map<string, THREE.CanvasTexture>();

/** The mouth patch: skin with soft edges and the expression drawn on it. */
function mouthTexture(mood: Exclude<Mood, ''>, skin: string): THREE.CanvasTexture {
  const key = mood + skin;
  let t = mouthTex.get(key);
  if (t) return t;
  const W = 128, H = 80, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  // skin, fading out at the edges so it melts into the painted face
  const gr = g.createRadialGradient(W / 2, W / 2, 8, W / 2, W / 2, W / 2);
  const sk = '#' + new THREE.Color(skin).multiplyScalar(0.93).getHexString();
  gr.addColorStop(0, sk); gr.addColorStop(0.45, sk); gr.addColorStop(0.75, sk + '90'); gr.addColorStop(1, sk + '00');
  g.save(); g.scale(1, H / W); g.fillStyle = gr; g.fillRect(0, 0, W, W); g.restore();
  g.lineCap = 'round'; g.lineJoin = 'round';
  const dark = '#3a1410', tongue = '#e0606a', teeth = '#fffaf2';
  if (mood === 'grin') {
    // a big open D smile with teeth and a tongue
    g.beginPath(); g.moveTo(26, 30); g.quadraticCurveTo(64, 36, 102, 30); g.quadraticCurveTo(96, 70, 64, 70); g.quadraticCurveTo(32, 70, 26, 30); g.closePath();
    g.fillStyle = dark; g.fill();
    g.save(); g.clip();
    g.fillStyle = teeth; g.fillRect(20, 24, 88, 14);
    g.fillStyle = tongue; g.beginPath(); g.ellipse(64, 70, 22, 12, 0, 0, Math.PI * 2); g.fill();
    g.restore();
    g.strokeStyle = dark; g.lineWidth = 4; g.beginPath(); g.moveTo(22, 28); g.quadraticCurveTo(64, 36, 106, 28); g.stroke();
  } else if (mood === 'gasp') {
    // a round O
    g.fillStyle = dark; g.beginPath(); g.ellipse(64, 42, 15, 20, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = tongue; g.beginPath(); g.ellipse(64, 54, 9, 6, 0, 0, Math.PI * 2); g.fill();
  } else {
    // a little wobbly frown, bottom lip pushed out
    g.strokeStyle = dark; g.lineWidth = 6; g.beginPath(); g.moveTo(40, 50); g.quadraticCurveTo(64, 28, 88, 50); g.stroke();
    g.strokeStyle = '#00000030'; g.lineWidth = 5; g.beginPath(); g.moveTo(50, 58); g.quadraticCurveTo(64, 50, 78, 58); g.stroke();
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  mouthTex.set(key, t);
  return t;
}

const lidTex = new Map<string, THREE.CanvasTexture>();
/** An eyelid: a disc of skin, a little darker at the top, with a line of lashes along its lower edge. */
function lidTexture(skin: string): THREE.CanvasTexture {
  let t = lidTex.get(skin);
  if (t) return t;
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  // shaded like a rounded lid, not a flat coin: lighter in the middle, darker at the rim and the top
  const base = new THREE.Color(skin).multiplyScalar(0.9);
  const hex = (k: number) => '#' + base.clone().multiplyScalar(k).getHexString();
  const rg = g.createRadialGradient(S / 2, S * 0.62, 2, S / 2, S / 2, S / 2);
  rg.addColorStop(0, hex(1.04)); rg.addColorStop(0.6, hex(0.94)); rg.addColorStop(1, hex(0.7));
  g.fillStyle = rg; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2); g.fill();
  const tg = g.createLinearGradient(0, 0, 0, S * 0.6);
  tg.addColorStop(0, '#00000040'); tg.addColorStop(1, '#00000000');
  g.fillStyle = tg; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2a120c'; g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 4, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  lidTex.set(skin, t);
  return t;
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), m4 = new THREE.Matrix4();

export class FaceKit {
  private readonly lids: THREE.Object3D[] = [];
  private readonly mouth: THREE.Mesh;
  private readonly mats: Record<Exclude<Mood, ''>, THREE.MeshLambertMaterial>;
  private nextBlink: number;
  private blinkT = -1;
  mood: Mood = '';

  /** `head`: the head bone. Returns null for characters without face data. */
  static make(key: string, head: THREE.Bone | null, seed: number): FaceKit | null {
    const d = FACES[key];
    return d && head ? new FaceKit(d, head, seed) : null;
  }

  private constructor(d: FaceData, head: THREE.Bone, seed: number) {
    // a frame on the head bone whose +Z looks out of the face and +Y is up
    const frame = new THREE.Group();
    const z = v1.fromArray(d.fwd).normalize(), y0 = v2.fromArray(d.up);
    const x = v3.crossVectors(y0, z).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    m4.makeBasis(x, y, z);
    frame.quaternion.setFromRotationMatrix(m4);
    head.add(frame);
    const inv = frame.quaternion.clone().invert();
    const toFrame = (p: number[]) => new THREE.Vector3().fromArray(p).applyQuaternion(inv);
    const lidMat = new THREE.MeshLambertMaterial({ map: lidTexture(d.skin), transparent: true, alphaTest: 0.05, side: THREE.DoubleSide });
    const R = d.eyeR * 1.18;
    const lidGeo = new THREE.PlaneGeometry(R * 2, R * 2);
    lidGeo.translate(0, -R, 0);                              // hinge along the top
    for (const e of d.eyes) {
      const hinge = new THREE.Group();
      hinge.position.copy(toFrame(e)).add(v1.set(0, R, d.eyeR * 0.55));
      const lid = new THREE.Mesh(lidGeo, lidMat);
      lid.renderOrder = 2;
      hinge.add(lid);
      hinge.scale.y = 0.001; hinge.visible = false;
      frame.add(hinge);
      this.lids.push(hinge);
    }
    this.mats = {
      grin: new THREE.MeshLambertMaterial({ map: mouthTexture('grin', d.skin), transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      gasp: new THREE.MeshLambertMaterial({ map: mouthTexture('gasp', d.skin), transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      pout: new THREE.MeshLambertMaterial({ map: mouthTexture('pout', d.skin), transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    };
    const w = d.mouthW * 1.3;
    this.mouth = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 80 / 128), this.mats.grin);
    this.mouth.position.copy(toFrame(d.mouth)).add(v1.set(0, 0, d.mouthW * 0.18));
    this.mouth.renderOrder = 2;
    this.mouth.visible = false;
    frame.add(this.mouth);
    this.nextBlink = 1 + (seed * 7.31 % 1) * 3;
  }

  /** Once a frame: `t` seconds of game time. */
  update(t: number, mood: Mood): void {
    this.mood = mood;
    if (mood) { this.mouth.visible = true; this.mouth.material = this.mats[mood]; } else this.mouth.visible = false;
    // blink every 2-5 s (a double blink now and then); eyes squeeze shut a little while grinning
    if (this.blinkT < 0 && t >= this.nextBlink) this.blinkT = t;
    let k = 0;
    if (this.blinkT >= 0) {
      const u = (t - this.blinkT) / 0.16;
      k = u < 0.5 ? u * 2 : Math.max(0, 2 - u * 2);
      if (u >= 1) { this.blinkT = -1; this.nextBlink = t + 2 + Math.random() * 3 - (Math.random() < 0.15 ? 1.8 : 0); }
    }
    if (t < this.nextBlink - 10) this.nextBlink = t + 1;   // game time went back (new match)
    if (mood === 'grin') k = Math.max(k, 0.25);
    if (mood === 'pout') k = Math.max(k, 0.2);
    for (const l of this.lids) { l.visible = k > 0.02; l.scale.y = Math.max(0.001, k); }
  }
}
