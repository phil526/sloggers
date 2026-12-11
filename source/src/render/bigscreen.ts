// The big screen at Googly Park (0.7.0, visual idea 9): high above the stands beyond the bowler, it shows a live
// close-up of the batter's face from in front, and flashes up SIX!, FOUR!, OUT! and SUPER SHOT! when they happen.
// The close-up is a small render (256 x 144) every third frame with a short far plane, so it costs little.

import * as THREE from 'three';
import { BOUNDARY_R, FIELD_CENTRE } from '../sim/physics';

const W = 256, H = 144;

export class BigScreen {
  readonly group = new THREE.Group();
  private rt = new THREE.WebGLRenderTarget(W, H, { colorSpace: THREE.SRGBColorSpace });
  private cam = new THREE.PerspectiveCamera(30, W / H, 0.3, 14);
  private live: THREE.MeshBasicMaterial;
  private card: THREE.MeshBasicMaterial;
  private cardCanvas = document.createElement('canvas');
  private cardTex: THREE.CanvasTexture;
  private cardUntil = 0;
  private frame = 0;
  private screen: THREE.Mesh;

  constructor(parent: THREE.Object3D) {
    const a = 20 * Math.PI / 180, r = BOUNDARY_R + 30;
    this.group.position.set(FIELD_CENTRE.x + Math.sin(a) * r, 0, FIELD_CENTRE.z - Math.cos(a) * r);
    this.group.lookAt(FIELD_CENTRE.x, 0, FIELD_CENTRE.z);
    parent.add(this.group);
    // two legs and a dark frame
    const dark = new THREE.MeshLambertMaterial({ color: 0x1a1d28 });
    for (const x of [-5.5, 5.5]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 15, 0.8), dark);
      leg.position.set(x, 7.5, -0.6); this.group.add(leg);
    }
    const box = new THREE.Mesh(new THREE.BoxGeometry(17.2, 10.2, 1), dark);
    box.position.set(0, 20, -0.6); this.group.add(box);
    this.live = new THREE.MeshBasicMaterial({ map: this.rt.texture, toneMapped: false, fog: false });
    this.cardCanvas.width = 512; this.cardCanvas.height = 288;
    this.cardTex = new THREE.CanvasTexture(this.cardCanvas); this.cardTex.colorSpace = THREE.SRGBColorSpace;
    this.card = new THREE.MeshBasicMaterial({ map: this.cardTex, toneMapped: false, fog: false });
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), this.live);
    this.screen.position.set(0, 20, -0.08);
    this.group.add(this.screen);
    // a lower-third bar over the live picture
    const bar = document.createElement('canvas'); bar.width = 512; bar.height = 288;
    const g = bar.getContext('2d')!;
    g.fillStyle = 'rgba(122,22,48,0.92)'; g.fillRect(0, 232, 512, 44);
    g.fillStyle = '#ffc526'; g.fillRect(0, 228, 512, 4);
    g.font = '900 26px Inter, Arial, sans-serif'; g.fillStyle = '#fff'; g.textBaseline = 'middle';
    g.fillText('ON STRIKE', 18, 255);
    g.fillStyle = '#ffc526'; g.textAlign = 'right'; g.fillText('GOOGLY PARK', 494, 255);
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    for (let y = 0; y < 288; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
    const bt = new THREE.CanvasTexture(bar); bt.colorSpace = THREE.SRGBColorSpace;
    const over = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), new THREE.MeshBasicMaterial({ map: bt, transparent: true, toneMapped: false, fog: false, depthWrite: false }));
    over.position.set(0, 20, 0.0);
    this.screen.userData.over = over;
    this.group.add(over);
  }

  /** Flash a big word up for a couple of seconds. */
  show(text: string, colour = '#ffc526', now = performance.now() / 1000): void {
    const g = this.cardCanvas.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 0, 288); gr.addColorStop(0, '#2a0f3a'); gr.addColorStop(1, '#7a1630');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 288);
    for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? 'rgba(255,197,38,0.08)' : 'rgba(255,255,255,0.04)'; g.beginPath(); g.moveTo(256, 144); g.arc(256, 144, 400, i / 14 * Math.PI * 2, (i + 1) / 14 * Math.PI * 2); g.fill(); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const size = text.length > 6 ? 84 : 132;
    g.font = `italic 900 ${size}px Inter, Arial, sans-serif`;
    g.lineWidth = 14; g.strokeStyle = '#1a0a10'; g.strokeText(text, 256, 150);
    g.fillStyle = colour; g.fillText(text, 256, 150);
    this.cardTex.needsUpdate = true;
    this.screen.material = this.card;
    (this.screen.userData.over as THREE.Object3D).visible = false;
    this.cardUntil = now + 2.4;
  }

  /** Render the live close-up now and then (only while the screen can be seen). */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, face: THREE.Vector3, now = performance.now() / 1000): void {
    if (!this.group.visible || !this.group.parent?.visible) return;
    if (this.cardUntil && now > this.cardUntil) { this.cardUntil = 0; this.screen.material = this.live; (this.screen.userData.over as THREE.Object3D).visible = true; }
    if (this.cardUntil || (this.frame++ % 3)) return;
    this.cam.position.set(face.x + 0.35, face.y + 0.05, face.z - 2.4);
    this.cam.lookAt(face.x, face.y - 0.08, face.z);
    const auto = renderer.shadowMap.autoUpdate, old = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x1c2848, 1);
    this.screen.visible = false;
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, this.cam);
    renderer.setRenderTarget(old);
    this.screen.visible = true;
    renderer.setClearColor(clear, ca);
    renderer.shadowMap.autoUpdate = auto;
  }
}
