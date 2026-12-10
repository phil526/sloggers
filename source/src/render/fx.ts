// Effects: small gold hit stars (Philip's house style: no big white comic bursts, no white speed lines), flames on
// a fireball or super shot, dust where the ball pitches, glass shards, splinters, confetti and the ball's trail.

import * as THREE from 'three';

function tex(draw: (g: CanvasRenderingContext2D, s: number) => void, s = 64): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = s;
  draw(c.getContext('2d')!, s);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const STAR = tex((g, s) => {
  g.translate(s / 2, s / 2);
  g.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.2 : s * 0.46, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g.closePath();
  const gr = g.createRadialGradient(0, -4, 2, 0, 0, s * 0.5); gr.addColorStop(0, '#fff6c8'); gr.addColorStop(0.5, '#ffc526'); gr.addColorStop(1, '#e08a00');
  g.fillStyle = gr; g.fill(); g.lineWidth = 3; g.strokeStyle = '#a85a00'; g.stroke();
});
const PUFF = tex((g, s) => { const gr = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); });
const SHARD = tex((g, s) => { g.fillStyle = 'rgba(210,240,255,0.95)'; g.beginPath(); g.moveTo(s * 0.5, 2); g.lineTo(s - 6, s * 0.7); g.lineTo(8, s - 4); g.closePath(); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); });
const SQUARE = tex((g, s) => { g.fillStyle = '#fff'; g.fillRect(s * 0.2, s * 0.3, s * 0.6, s * 0.4); });

type Kind = 'star' | 'flame' | 'dust' | 'shard' | 'confetti' | 'smoke' | 'chip';

interface P { sp: THREE.Sprite; vel: THREE.Vector3; life: number; age: number; size: number; grow: number; spin: number; grav: number; kind: Kind }

export class FX {
  readonly group = new THREE.Group();
  private pool: P[] = [];
  private mats: Record<Kind, THREE.SpriteMaterial>;
  readonly trail: THREE.Mesh;
  private trailPts: THREE.Vector3[] = [];
  trailLen = 10;
  trailColour = new THREE.Color(0xffa826);   // warm gold, never white speed lines

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const m = (map: THREE.Texture, additive = false, color = 0xffffff) => new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.mats = {
      star: m(STAR), flame: m(PUFF, false, 0xff7a1a), dust: m(PUFF, false, 0xd8c08a), shard: m(SHARD), confetti: m(SQUARE), smoke: m(PUFF, false, 0x777777), chip: m(SQUARE, false, 0xf2e6c8),
    };
    for (let i = 0; i < 360; i++) {
      const sp = new THREE.Sprite(this.mats.star); sp.visible = false; this.group.add(sp);
      this.pool.push({ sp, vel: new THREE.Vector3(), life: 0, age: 1, size: 1, grow: 0, spin: 0, grav: 0, kind: 'star' });
    }
    // the ball's trail: a thin ribbon, fading towards its tail
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 2 * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(24 * 2 * 4), 4));
    const idx: number[] = [];
    for (let i = 0; i < 23; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.trail = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending, toneMapped: false }));
    this.trail.frustumCulled = false;
    scene.add(this.trail);
  }

  private spawn(kind: Kind, at: THREE.Vector3, vel: THREE.Vector3, life: number, size: number, grav = 0, grow = 0, color?: THREE.ColorRepresentation): void {
    const p = this.pool.find(q => q.age >= q.life) ?? this.pool[0];
    p.kind = kind; p.age = 0; p.life = life; p.size = size; p.grow = grow; p.grav = grav; p.spin = (Math.random() - 0.5) * 8;
    p.vel.copy(vel);
    p.sp.material = color !== undefined ? (this.mats[kind].clone() as THREE.SpriteMaterial) : this.mats[kind];
    if (color !== undefined) (p.sp.material as THREE.SpriteMaterial).color.set(color);
    p.sp.position.copy(at); p.sp.visible = true; p.sp.scale.setScalar(size);
  }

  /** A small ring of gold stars where the bat met the ball. */
  hitStars(at: THREE.Vector3, power: number): void {
    const n = 5 + Math.round(power * 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.8 + 0.3, (Math.random() - 0.5) * 0.6).multiplyScalar(2.2 + power * 2.5);
      this.spawn('star', at, v, 0.45 + Math.random() * 0.2, 0.13 + power * 0.06, 2.5);
    }
  }

  dust(at: THREE.Vector3, k = 1): void {
    for (let i = 0; i < 6 * k; i++) this.spawn('dust', at.clone().setY(0.05), new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.4 + Math.random() * 0.6, (Math.random() - 0.5) * 1.6), 0.6, 0.25, 0, 1.2);
  }

  flame(at: THREE.Vector3, vel: THREE.Vector3, big = false): void {
    for (let i = 0; i < (big ? 3 : 2); i++) {
      const v = vel.clone().multiplyScalar(-0.08).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8));
      this.spawn('flame', at.clone().addScaledVector(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5), 0.08), v, 0.32 + Math.random() * 0.18, big ? 0.5 : 0.3, -1, -0.5, i % 2 ? 0xffc526 : 0xff5a1a);
    }
  }

  shards(at: THREE.Vector3, n = 26): void {
    for (let i = 0; i < n; i++) this.spawn('shard', at, new THREE.Vector3((Math.random() - 0.5) * 9, Math.random() * 7, (Math.random() - 0.5) * 9), 1.4, 0.35 + Math.random() * 0.35, 12);
  }

  splinters(at: THREE.Vector3): void {
    for (let i = 0; i < 14; i++) this.spawn('chip', at, new THREE.Vector3((Math.random() - 0.5) * 4, 1 + Math.random() * 4, 1 + Math.random() * 3), 0.9, 0.06 + Math.random() * 0.05, 10);
  }

  smoke(at: THREE.Vector3): void {
    for (let i = 0; i < 10; i++) this.spawn('smoke', at, new THREE.Vector3((Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3), 1.6, 1.4, -0.5, 2);
  }

  /** Leaves shaken out of a tree. */
  leaves(at: THREE.Vector3, n = 24): void {
    const cols = [0x3e8e35, 0x6fb83a, 0xe0a030, 0xc8502a];
    for (let i = 0; i < n; i++) this.spawn('confetti', at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3)), new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2), 3.2, 0.22 + Math.random() * 0.1, 1.2, 0, cols[i % cols.length]);
  }

  /** A puff of chalk where the ball lands on a crease line. */
  chalk(at: THREE.Vector3): void {
    for (let i = 0; i < 7; i++) this.spawn('dust', at.clone().setY(0.05), new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.7, (Math.random() - 0.5) * 1.2), 0.7, 0.18, 0, 1.4, 0xf8f6ee);
  }

  /** A puff of steam from an angry bowler's ears. */
  steam(at: THREE.Vector3): void {
    for (let i = 0; i < 2; i++) this.spawn('smoke', at.clone().add(new THREE.Vector3((i ? 0.12 : -0.12), 0, 0)), new THREE.Vector3((i ? 0.5 : -0.5), 1.1 + Math.random() * 0.4, 0), 0.7, 0.18, -0.3, 0.8, 0xf4f4f4);
  }

  confetti(at: THREE.Vector3, n = 80): void {
    const cols = [0xe4002b, 0xffc526, 0x1f8fe0, 0x49d86a, 0xffffff, 0xb46bff];
    for (let i = 0; i < n; i++) this.spawn('confetti', at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 3, (Math.random() - 0.5) * 4)), new THREE.Vector3((Math.random() - 0.5) * 6, 4 + Math.random() * 6, (Math.random() - 0.5) * 6), 2.6, 0.12 + Math.random() * 0.06, 4, 0, cols[i % cols.length]);
  }

  /** Feed the ball's position every frame while it should leave a trail; `null` lets the trail shrink away. */
  feedTrail(p: THREE.Vector3 | null): void {
    if (p) this.trailPts.unshift(p.clone()); else this.trailPts.pop();
    if (this.trailPts.length > this.trailLen) this.trailPts.length = this.trailLen;
    // a short comet tail, never a long streak: cut it at about 2.5 m
    let len = 0;
    for (let i = 1; i < this.trailPts.length; i++) { len += this.trailPts[i].distanceTo(this.trailPts[i - 1]); if (len > 1.8) { this.trailPts.length = i + 1; break; } }
  }

  clearTrail(): void { this.trailPts.length = 0; }

  update(dt: number, camera: THREE.Camera): void {
    for (const p of this.pool) {
      if (p.age >= p.life) { if (p.sp.visible) p.sp.visible = false; continue; }
      p.age += dt;
      p.vel.y -= p.grav * dt;
      if (p.kind === 'confetti') p.vel.multiplyScalar(1 - dt * 1.8);
      p.sp.position.addScaledVector(p.vel, dt);
      if (p.sp.position.y < 0.02 && p.grav > 0) { p.sp.position.y = 0.02; p.vel.set(0, 0, 0); }
      const k = p.age / p.life;
      p.sp.scale.setScalar(Math.max(0.001, p.size * (1 + p.grow * k)));
      (p.sp.material as THREE.SpriteMaterial).rotation += p.spin * dt;
      (p.sp.material as THREE.SpriteMaterial).opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    }
    // ribbon facing the camera
    const pos = this.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colr = this.trail.geometry.getAttribute('color') as THREE.BufferAttribute;
    const pts = this.trailPts, n = pts.length;
    const camPos = (camera as THREE.PerspectiveCamera).position;
    const side = new THREE.Vector3(), dir = new THREE.Vector3(), view = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      const p = pts[Math.min(i, Math.max(0, n - 1))] ?? new THREE.Vector3(0, -50, 0);
      const q = pts[Math.min(i + 1, Math.max(0, n - 1))] ?? p;
      dir.subVectors(p, q); view.subVectors(camPos, p);
      side.crossVectors(dir, view).normalize().multiplyScalar(0.085 * (1 - i / Math.max(n, 1)));
      if (!isFinite(side.x)) side.set(0, 0, 0);
      pos.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z);
      pos.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
      const a = n > 1 && i < n ? 0.55 * (1 - i / n) : 0;
      colr.setXYZW(i * 2, this.trailColour.r, this.trailColour.g, this.trailColour.b, a);
      colr.setXYZW(i * 2 + 1, this.trailColour.r, this.trailColour.g, this.trailColour.b, a);
    }
    pos.needsUpdate = true; colr.needsUpdate = true;
  }
}
