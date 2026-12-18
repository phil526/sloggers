// SLOGGERS (working title): an arcade cricket batting game. Camera behind the batter, cute toy cricketers in the
// RUSH HOUR style, three bowlers with tricks, sixes that smash things.

import { personaIdle } from './render/idles';
import * as THREE from 'three';
import { Assets } from './render/assets';
import { World } from './render/world';
import { FX } from './render/fx';
import { Audio } from './audio/audio';
import { Input } from './input';
import { Game } from './game';
import { UI } from './ui';
import { DOWNSWING } from './sim/physics';

const VERSION = '0.11.1';
const q = new URLSearchParams(location.search);

async function boot(): Promise<void> {
  const app = document.getElementById('app')!;
  const pre = document.getElementById('preboot');
  const say = (t: string) => { const d = pre?.firstElementChild; if (d) d.innerHTML = t; };
  say('LOADING SLOGGERS…<small>Rolling the pitch</small>');

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const small = Math.min(innerWidth, innerHeight) < 500;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 2 : 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  app.appendChild(renderer.domElement);

  const assets = new Assets();
  await assets.load(f => say(`LOADING SLOGGERS… ${Math.round(f * 100)}%<small>Rolling the pitch</small>`));
  if (assets.errors.length) console.warn('asset problems', assets.errors);

  const world = new World(assets);
  world.scenery.host.renderer = renderer;
  const fx = new FX(world.scene);
  const audio = new Audio();
  const input = new Input();
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 900);
  const ui = new UI(document.body, input, audio);
  const game = new Game(world, fx, audio, input, camera, assets, ui);
  ui.attach(game);

  const fit = () => {
    const w = innerWidth, h = innerHeight, a = w / h;
    renderer.setSize(w, h);
    camera.aspect = a;
    // keep at least ~40 degrees across in portrait so the bowler and the batter both fit
    const hfov = 40 * Math.PI / 180;
    camera.fov = a < 1 ? Math.min(78, 2 * Math.atan(Math.tan(hfov / 2) / a) * 180 / Math.PI) : 46;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', fit);
  fit();

  (window as unknown as Record<string, unknown>).__slg = { game, ui, input, world, assets, renderer, camera, fx, audio, VERSION, idles: personaIdle };
  pre?.remove();

  const auto = q.get('autostart');
  if (auto !== null) { ui.show('none'); game.start((auto || 'ravi') as 'ravi', (q.get('mode') || 'match') as 'match'); }
  const bot = q.has('bot');
  const fixed = q.has('test') ? 1 / 30 : 0;          // tests: every frame is 1/30 s, however slow the test browser

  let botPlan: { off: number; shot: 'swing' | 'slog'; aim: number; vert: number; step: number } | null = null;
  let last = performance.now();
  const faceAt = new THREE.Vector3();
  const frame = (now: number) => {
    const dt = fixed || (now - last) / 1000; last = now;
    if (bot && game.phase === 'ball' && !game.swing && game.f) {
      const mix = q.get('bot') === 'mix';
      const b = botPlan ??= { off: mix ? (Math.random() - 0.5) * 0.32 : -0.004, shot: mix ? (Math.random() < 0.5 ? 'slog' : 'swing') as 'slog' : (q.get('bot')?.startsWith('slog') ? 'slog' : 'swing'), aim: mix ? Math.round(Math.random() * 2 - 1) : q.get('bot') === 'slogaim' ? (Math.random() < 0.5 ? -1 : 1) : 0, vert: mix ? Math.round(Math.random() * 2 - 1) : 0, step: mix && Math.random() < 0.25 ? (Math.random() < 0.6 ? 1 : -1) : 0 };
      input.touchAim = b.aim; input.touchVert = b.vert;
      if (b.step && game.step === 0 && game.ballT < game.cT - 0.4) input.press(b.step > 0 ? 'stepIn' : 'stepBack');
      if (game.ballT >= game.cT - DOWNSWING + b.off) {
        if (b.shot === 'slog') { input.touchSlog(true); input.touchSlog(false); } else input.press('swing');
        botPlan = null;
      }
    }
    game.update(dt);
    game.cast.sync();
    fx.update(dt, camera);
    const head = game.rig.puppet?.bone('head');
    if (head) world.bigScreen.update(renderer, world.scene, head.getWorldPosition(faceAt));
    renderer.render(world.scene, camera);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch(e => {
  const d = document.getElementById('preboot')?.firstElementChild;
  if (d) d.innerHTML = 'SLOGGERS COULD NOT START<small>' + String(e?.message || e).replace(/[<&]/g, ' ') + '</small>';
  console.error(e);
});
