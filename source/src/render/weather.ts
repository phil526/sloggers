// Weather for each match (0.7.0, visual idea 8): sunshine, a summer drizzle (soft blue-grey streaks round the
// camera, umbrellas up in the crowd, a duller sky) or a rainbow over the ground after a shower. The light itself is
// dimmed in Scenery.setTime by `wet`.

import * as THREE from 'three';

export type WeatherKind = 'sun' | 'drizzle' | 'rainbow';

const RAIN_N = 700;
const BOX = { x: 26, y: 14, z: 26 };

export class Weather {
  readonly group = new THREE.Group();
  kind: WeatherKind = 'sun';
  private rain: THREE.LineSegments;
  private drops: Float32Array;
  private speed: Float32Array;
  private rainbow: THREE.Mesh;
  private rainMat: THREE.LineBasicMaterial;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    // rain: short slanted streaks that fall inside a box that follows the camera
    this.drops = new Float32Array(RAIN_N * 3);
    this.speed = new Float32Array(RAIN_N);
    for (let i = 0; i < RAIN_N; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * BOX.x;
      this.drops[i * 3 + 1] = Math.random() * BOX.y;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * BOX.z;
      this.speed[i] = 9 + Math.random() * 4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_N * 6), 3));
    this.rainMat = new THREE.LineBasicMaterial({ color: 0xb4c4d8, transparent: true, opacity: 0.38, depthWrite: false, fog: false });
    this.rain = new THREE.LineSegments(g, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.group.add(this.rain);

    // the rainbow: a wide soft arc far beyond the bowler's end, partly below the horizon
    const arc = new THREE.RingGeometry(150, 172, 96, 1, 0, Math.PI);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uK: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uK; varying vec2 vP;
        vec3 band(float t) { return clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0); }
        void main() {
          float r = (length(vP) - 150.0) / 22.0;
          float edge = smoothstep(0.0, 0.18, r) * smoothstep(1.0, 0.82, r);
          float foot = smoothstep(0.0, 60.0, vP.y);
          vec3 c = band(1.0 - r) * 0.85;
          gl_FragColor = vec4(c * edge * foot * uK * 0.42, 1.0);
        }`,
    });
    this.rainbow = new THREE.Mesh(arc, mat);
    this.rainbow.position.set(40, -80, -330);
    this.rainbow.rotation.y = -0.18;
    this.rainbow.visible = false;
    this.rainbow.renderOrder = -1;
    this.group.add(this.rainbow);
  }

  set(kind: WeatherKind): void {
    this.kind = kind;
    this.rain.visible = kind === 'drizzle';
    this.rainbow.visible = kind === 'rainbow';
  }

  /** How wet the light is (0..1), for the sky and sun. */
  get wet(): number { return this.kind === 'drizzle' ? 1 : this.kind === 'rainbow' ? 0.2 : 0; }

  update(t: number, dt: number, camera: THREE.Camera): void {
    if (this.rainbow.visible) (this.rainbow.material as THREE.ShaderMaterial).uniforms.uK.value = 0.75 + 0.25 * Math.sin(t * 0.3);
    if (!this.rain.visible) return;
    const pos = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array, d = this.drops;
    const c = camera.position;
    const wind = 1.6;
    for (let i = 0; i < RAIN_N; i++) {
      d[i * 3 + 1] -= this.speed[i] * dt;
      d[i * 3] += wind * dt;
      if (d[i * 3 + 1] < 0) { d[i * 3 + 1] += BOX.y; d[i * 3] = (Math.random() - 0.5) * BOX.x; d[i * 3 + 2] = (Math.random() - 0.5) * BOX.z; }
      if (d[i * 3] > BOX.x / 2) d[i * 3] -= BOX.x;
      // wrap round the camera so the box goes where it goes
      const x = c.x + d[i * 3], y = Math.max(0, c.y - 4) + d[i * 3 + 1], z = c.z + d[i * 3 + 2];
      const len = 0.32;
      a[i * 6] = x; a[i * 6 + 1] = y; a[i * 6 + 2] = z;
      a[i * 6 + 3] = x - wind / this.speed[i] * len; a[i * 6 + 4] = y + len; a[i * 6 + 5] = z;
    }
    pos.needsUpdate = true;
  }
}

/** One umbrella, for a fan in the crowd (colour from a cheerful set). */
export function umbrella(i: number): THREE.Group {
  const cols = [0xe4002b, 0x1f8fe0, 0xffc526, 0x49d86a, 0xb46bff, 0xff7a1a, 0xffffff];
  const g = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.3, 8, 1, true), new THREE.MeshLambertMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide }));
  canopy.position.y = 0.95;
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 5), new THREE.MeshLambertMaterial({ color: 0x3a2a1a }));
  stick.position.y = 0.5;
  g.add(canopy, stick);
  g.visible = false;
  return g;
}
