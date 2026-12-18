// The match: a bowler runs in, the ball flies, the player swings (or slogs), the fielders chase and the crowd
// reacts. One run chase per bowler: score the target before the balls or wickets run out.

import * as THREE from 'three';
import type { WeatherKind } from './render/weather';
import {
  type BowlerDef, BOWLERS, bowl, fly, at, type Delivery, type Flight, type ShotType, grade, type Grade, DOWNSWING,
  launch, play, type HitPlay, hitAt, hitDuration, aimAt, v3, type V3, CONTACT_Z, rng, G, crossAt, shotFor, WINDOW,
  FIELD_CENTRE, BOUNDARY_R, type DeliveryKind,
} from './sim/physics';
import { loadSave, storeSave, batOf, kitOf, type Save, newTally, type Tally, MISSIONS, MISSION_FIRST, MISSION_AGAIN, type KitDef } from './meta';
import type { World, Target } from './render/world';
import type { FX } from './render/fx';
import type { Audio, Sfx } from './audio/audio';
import type { Input, Press } from './input';
import { celebrate } from './render/celebrate';
import { BatterRig, KEYS, BAT_SPOT, STYLE_LABEL, type ShotStyle } from './render/batter';
import { personaIdle } from './render/idles';
import { motions } from './render/motions';
import { Cast, faceDir, type FielderView } from './render/cast';
import { GROUND_NAME, type GroundId } from './render/scenery';
import { type ModeId, type Rules, rulesFor, planOver, today, dailyBowler, SMASH_TIME, SMASH_OUT_COST, ENDLESS_PACE_STEP, ENDLESS_PACE_MAX } from './modes';

/** Which ground each bowler plays at. */
export const GROUND_OF: Record<BowlerDef['id'], GroundId> = { ravi: 'seaside', tilly: 'village', nana: 'stadium' };
import type { Person } from './render/people';

/** The weather for a match: ?weather=sun|drizzle|rainbow, sunshine in tests, otherwise a roll (no rainbow at night). */
function pickWeather(ground: string): WeatherKind {
  const q = new URLSearchParams(location.search).get('weather');
  if (q === 'sun' || q === 'drizzle' || q === 'rainbow') return q;
  if (new URLSearchParams(location.search).has('test')) return 'sun';
  const r = Math.random();
  if (ground === 'stadium') return r < 0.35 ? 'drizzle' : 'sun';
  return r < 0.5 ? 'sun' : r < 0.75 ? 'drizzle' : 'rainbow';
}

export type Phase = 'menu' | 'intro' | 'ready' | 'runup' | 'ball' | 'hit' | 'after' | 'over' | 'replay';

export interface MatchStats {
  bowler: BowlerDef;
  runs: number; wkts: number; balls: number;
  fours: number; sixes: number; smashes: number; perfects: number; bestCombo: number; supers: number;
  coins: number; won: boolean;
  log: string[];
  /** 0.11.0: where each scoring shot went (for the wagon wheel), the mode, and a new best in it. */
  shots: { x: number; z: number; runs: number }[];
  mode: ModeId; newBest: boolean; player: 1 | 2;
}

export interface UIHooks {
  hud(g: Game): void;
  stamp(text: string, kind: 'six' | 'four' | 'out' | 'runs' | 'smash' | 'super' | 'win' | 'dot'): void;
  timing(text: string, kind: 'perfect' | 'good' | 'edge' | 'miss'): void;
  call(text: string): void;
  intro(b: BowlerDef, ground: string): void;
  /** Six-cam: soft blur round the edges while a six flies. */
  sixcam(on: boolean): void;
  glint(superShot?: boolean): void;
  replay(on: boolean): void;
  results(s: MatchStats): void;
  bonus(text: string): void;
  /** The shot the player has chosen right now, the SLOG charge (0..1) and the footwork. */
  shot(label: string, charge: number, step: number): void;
  /** "Tap SWING for another run" while the batters can run (null hides it). */
  runPrompt(next: number | null): void;
  /** Last-ball drama banner (null hides it). */
  drama(text: string | null): void;
  mission(text: string): void;
  /** 0.11.0: the walk-out name card (after the bowler reaches the mark). */
  walkout(b: BowlerDef | null, ground?: string, info?: string): void;
  /** 0.11.0: the TV-style score bar between balls (null hides it). */
  tvbar(g: Game | null): void;
}

/** How the bowler's hand glows just before the ball is let go: the tell. */
const TELL: Partial<Record<DeliveryKind, number>> = {
  fireball: 0xff5a1a, bouncer: 0xff2050, yorker: 0xffe030, spin: 0x3cc8ff, drifter: 0x00e5ff, moon: 0xeef4ff, wobble: 0xb46bff, sneaky: 0x49d86a,
};
const SHOT_LABEL: Record<ShotType, string> = { drive: 'DRIVE', loft: 'LOFT', ground: 'ALONG THE GROUND', slog: 'SLOG', scoop: 'SCOOP', super: 'SUPER SHOT' };
const MOOD: Record<BowlerDef['id'], [string, string]> = {
  ravi: ['ROCKET RAVI IS FURIOUS! FASTER BALLS, MORE FIREBALLS', 'RAVI HAS COOLED DOWN'],
  tilly: ['TWIRLY TILLY IS IN A TWIST! EXTRA SPIN', 'TILLY HAS UNWOUND'],
  nana: ["NANA GOOGLY HAS LOST HER RAG! EXPECT ANYTHING", 'NANA HAS HAD A CUP OF TEA'],
};
const SECTOR_NAMES = ['FINE LEG', 'SQUARE LEG', 'MIDWICKET', 'MID-ON', 'MID-OFF', 'COVER', 'POINT', 'THIRD MAN'];
const sectorOf = (azDeg: number) => { let a = azDeg; while (a <= -180) a += 360; while (a > 180) a -= 360; return Math.max(0, Math.min(7, Math.floor((a + 180) / 45))); };
/** Running between the wickets. */
const RUN_LEN = 17.7, RUN_SPEED = 8.5;
const runTime = (n: number) => 0.15 + n * RUN_LEN / RUN_SPEED;

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
const toV = (p: V3, out = new THREE.Vector3()) => out.set(p.x, p.y, p.z);

/** Camera spots. */
const BAT_CAM = new THREE.Vector3(0.45, 1.95, 2.7);
const BAT_LOOK = new THREE.Vector3(-0.15, 0.35, -12);
const DRAMA_CAM = new THREE.Vector3(0.15, 1.75, 1.35);
const REL0 = v3(0.9, 2.2, -18.6);
const WALK_T = 2.4, INTRO_T = 4.7;
const WALK_FROM = [2.6, -6] as const;          // where the walk-out starts, from the mark              // 0.11.0 walk-out: walking to the mark, then the name card and pose           // a release point before the first ball is bowled
const DRAMA_LOOK = new THREE.Vector3(-0.3, 1.0, -14);

/** A kit colour swap on the batter's texture: navy pixels take the trim colour, cream ones the whites. */
function recolour(src: THREE.Texture, kit: KitDef): THREE.Texture {
  const img = src.image as HTMLImageElement | ImageBitmap;
  const w = (img as HTMLImageElement).naturalWidth || img.width, h = (img as HTMLImageElement).naturalHeight || img.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img as CanvasImageSource, 0, 0);
  const data = g.getImageData(0, 0, w, h), px = data.data;
  const bytes = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const T = kit.trim !== null ? bytes(kit.trim) : null, W = kit.whites !== null ? bytes(kit.whites) : null;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    if (T) {
      const m = Math.max(0, Math.min(1, (b - Math.max(r, gg) - 18) / 36));
      if (m > 0) {
        const shade = Math.min(1.6, b / 122);
        px[i] = r + (Math.min(255, T[0] * shade) - r) * m; px[i + 1] = gg + (Math.min(255, T[1] * shade) - gg) * m; px[i + 2] = b + (Math.min(255, T[2] * shade) - b) * m;
        continue;
      }
    }
    if (W) {
      const lo = Math.min(r, gg, b), hi = Math.max(r, gg, b);
      const m = Math.max(0, Math.min(1, (lo - 170) / 40)) * (hi - lo < 60 ? 1 : 0);
      if (m > 0) {
        const shade = (r + gg + b) / 3 / 232;
        px[i] = r + (Math.min(255, W[0] * shade) - r) * m; px[i + 1] = gg + (Math.min(255, W[1] * shade) - gg) * m; px[i + 2] = b + (Math.min(255, W[2] * shade) - b) * m;
      }
    }
  }
  g.putImageData(data, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export const COMBO_MAX = 6;
/** Hit-stop on a perfect or super hit (18 Dec 2026): about one frame (~16 ms) of freeze, then full speed. */
export const HIT_STOP = 0.016;

export class Game {
  phase: Phase = 'menu';
  bowler: BowlerDef = BOWLERS[0];
  stats!: MatchStats;
  combo = 0;
  superReady = false;
  save: Save = loadSave();
  get coinsTotal(): number { return this.save.coins; }
  tally: Tally = newTally();
  missionsDone: boolean[] = [false, false, false];
  /** SLOG held down: charging power. */
  charge = { on: false, t: 0 };
  get chargeK(): number { return this.charge.on ? Math.min(1, this.charge.t / 0.9) : 0; }
  /** Footwork this ball: 1 down the pitch, -1 rocked back. */
  step = 0;
  /** Where and when the bat meets the ball this time (footwork moves it). */
  cT = 0; cP: V3 = v3();
  /** Balls left of the bowler's temper (0 = calm), and how wound up they are getting. */
  angry = 0; private temper = 0;
  /** Runs scored into each of 8 slices of the ground, for the reactive field. */
  private heat = new Array(8).fill(0); private heatAir = new Array(8).fill(0); private covered = new Array(8).fill(0);
  private lastAz = 0; private lastAir = false;
  drama = false;
  private lifeUsed = false;
  private tell: THREE.Sprite;
  private steamEvery = 0; private heartEvery = 0;
  // running between the wickets
  private runOpen = false; private runsCalled = 0; private runDist = 0; private runSafe = 0; private runShort = 9; private runLucky = false;
  private runFrozen = false; private throwAt = -1; private runResolved = false;
  ease = 1;
  aidMarker = true;
  paused = false;
  timeScale = 1;
  private slowUntil = 0;
  /** Hit-stop (18 Dec 2026): real seconds of freeze left after a big bat-on-ball contact; about one frame. */
  private hitStop = 0;
  private realT = 0;
  t = 0;                                   // game time (slowed in slow motion)
  phaseT = 0;
  ballNo = 0;
  needText = '';
  // 0.11.0 modes
  mode: ModeId = 'match';
  rules: Rules = { target: 24, balls: 12, wickets: 3 };
  private plan: Delivery[] | null = null;
  private paceUp = 1;
  smashLeft = 0; mult = 1;
  private lit: Target | null = null;
  private beacon!: THREE.Sprite;
  duo: { p1: MatchStats | null; seed: number; player: 1 | 2 } = { p1: null, seed: 0, player: 1 };
  /** Night matches (0.11.0): 'day', 'night' or 'mix' (about one match in three at night). */
  nightPref: 'day' | 'night' | 'mix' = 'mix';
  private walkCard = false;
  private camSnapNext = false;
  private bigSix = false; private fanAt: THREE.Vector3 | null = null;
  get over(): number { return this.stats ? Math.floor(Math.max(0, this.stats.balls - 1) / 6) : 0; }

  readonly rig: BatterRig;
  readonly cast: Cast;
  readonly ball: THREE.Mesh;
  readonly ballShadow: THREE.Mesh;
  private bowlerP: Person | null = null;
  private rand: () => number;

  // the delivery in play
  d: Delivery | null = null;
  f: Flight | null = null;
  ballT = 0;
  swing: { shot: ShotType; press: number; err: number; grade: Grade; aim: number; power: number } | null = null;
  private swingStyle: ShotStyle = '';
  private bowlerFace: '' | 'grin' | 'pout' | 'gasp' = ''; private bowlerFaceUntil = 0;
  private dogBall = -1;
  private readonly batterHead = new THREE.Vector3();
  private celebT0 = -1; private celebAt = new THREE.Vector3(); private celebYaw = 0; private despT0 = -1;
  hit: HitPlay | null = null;
  hitT = 0;
  private hitDone = false;
  private resolved = false;
  private afterFor = 1.4;
  private throwArc: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number } | null = null;
  private holder: FielderView | null = null;
  private smashed = new Set<Target>();
  private blimpHit = false;
  private superTarget: Target | null = null;
  private umpSignal: 'none' | 'out' | 'four' | 'six' = 'none';
  private keeperTake = -1;
  private bowled = false;
  private stumpFly: { m: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  private shake = 0;
  private camMode: 'menu' | 'intro' | 'bat' | 'follow' | 'six' | 'ballcam' | 'replay' = 'menu';
  /** The best shot of the match, for the replay at the end. */
  private best: { hp: HitPlay; score: number; super: boolean } | null = null;
  private ducked = false;
  private menuSnap = false;
  private readonly releaseGap = new THREE.Vector3();
  private replayT = 0; private replayCam = new THREE.Vector3(); private replaySide = new THREE.Vector3(1, 0, 0); private replayDone = false;
  private camPos = new THREE.Vector3(30, 22, 30);
  private camLook = new THREE.Vector3(0, 0, -10);
  private followFrom = new THREE.Vector3();
  private bowlerStart = new THREE.Vector3();
  private bowlerAt = new THREE.Vector3();
  private bowlerMood: 'run' | 'idle' | 'cheer' | 'despair' = 'idle';
  private flameEvery = 0;
  private lifted = false;
  private readyFor = 0.75;
  private ranDone = false;

  constructor(
    readonly world: World, readonly fx: FX, readonly audio: Audio, readonly input: Input,
    readonly camera: THREE.PerspectiveCamera, assets: import('./render/assets').Assets, readonly ui: UIHooks,
  ) {
    const seed = Number(new URLSearchParams(location.search).get('seed'));
    this.rand = seed ? rng(seed) : Math.random;
    this.rig = new BatterRig(assets, world.mat);
    world.scene.add(this.rig.group);
    this.cast = new Cast(assets, world.mat);
    world.scene.add(this.cast.group);
    // the ball: bright red with a white seam, a touch bigger than life so it reads on a phone
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c4141d'; g.fillRect(0, 0, 128, 64);
    g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, 0, 128, 18);
    g.strokeStyle = '#fff4dc'; g.lineWidth = 3; g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(0, 30); g.lineTo(128, 30); g.stroke();
    g.beginPath(); g.moveTo(0, 35); g.lineTo(128, 35); g.stroke();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), new THREE.MeshLambertMaterial({ map: tex, emissive: 0x330000 }));
    this.ball.castShadow = false;
    world.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.07, 18), new THREE.MeshBasicMaterial({ color: 0x0c2a0c, transparent: true, opacity: 0.45, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    world.scene.add(this.ballShadow);
    // the tell: a coloured glow in the bowler's hand
    const tc = document.createElement('canvas'); tc.width = tc.height = 64;
    const tg = tc.getContext('2d')!, gr = tg.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    tg.fillStyle = gr; tg.fillRect(0, 0, 64, 64);
    tg.strokeStyle = 'rgba(255,255,255,0.95)'; tg.lineWidth = 4; tg.beginPath(); tg.arc(32, 32, 22, 0, Math.PI * 2); tg.stroke();
    const tt = new THREE.CanvasTexture(tc); tt.colorSpace = THREE.SRGBColorSpace;
    this.tell = new THREE.Sprite(new THREE.SpriteMaterial({ map: tt, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
    this.tell.visible = false;
    this.tell.renderOrder = 5;
    world.scene.add(this.tell);
    // 0.11.0 Target Smash: a bobbing gold arrow over the lit target
    const bc = document.createElement('canvas'); bc.width = bc.height = 128;
    const bg = bc.getContext('2d')!;
    bg.fillStyle = '#ffc526'; bg.strokeStyle = '#7a3e00'; bg.lineWidth = 8; bg.lineJoin = 'round';
    bg.beginPath(); bg.moveTo(40, 8); bg.lineTo(88, 8); bg.lineTo(88, 62); bg.lineTo(116, 62); bg.lineTo(64, 120); bg.lineTo(12, 62); bg.lineTo(40, 62); bg.closePath(); bg.fill(); bg.stroke();
    const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
    this.beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: bt, transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false }));
    this.beacon.scale.setScalar(5); this.beacon.visible = false; this.beacon.renderOrder = 6;
    world.scene.add(this.beacon);
    this.applyLook();
    this.toMenu();
  }

  // ---------------------------------------------------------------- flow

  toMenu(): void {
    this.phase = 'menu'; this.camMode = 'menu'; this.input.enabled = false; this.paused = false;
    this.input.dropSlog(); this.charge.on = false; this.tell.visible = false;
    this.setDrama(false); this.ui.runPrompt(null); this.ui.sixcam(false); this.ui.replay(false);
    this.beacon.visible = false; this.ui.tvbar(null);
    this.world.scenery.setNight(false);
    this.world.setGround('village'); this.world.setWeather('sun'); this.world.scenery.setTime(0.2); this.world.scenery.clearMarks();
    this.audio.setScene('village', 'menu');
    this.bowlerP = this.cast.showBowler(null);
    this.ball.visible = false; this.ballShadow.visible = false;
    this.cast.reset(); this.rig.place(); this.rig.go(KEYS.stance, 0.3);
    this.world.resetStumps(); this.stumpFly.length = 0;
    this.world.score(0, 0, 0, 0);
    this.world.welcome();
    this.menuSnap = true;
    this.fx.clearTrail();
  }

  /** Start a match. `mode` picks the way to play (0.11.0); `chase` is player 2's target in a 2-player game. */
  start(id: BowlerDef['id'], mode: ModeId = 'match', chase = 0): void {
    this.mode = mode;
    if (mode === 'endless') id = 'ravi';
    if (mode === 'smash') id = 'tilly';
    if (mode === 'daily') id = dailyBowler().id;
    this.bowler = BOWLERS.find(b => b.id === id) ?? BOWLERS[0];
    this.rules = rulesFor(mode, this.bowler, chase);
    this.paceUp = 1; this.mult = 1; this.smashLeft = mode === 'smash' ? SMASH_TIME : 0; this.lit = null; this.beacon.visible = false;
    if (mode === 'daily') this.plan = planOver(this.bowler.id, today().seed, 0.9);
    else if (mode === 'duo') { if (chase === 0) { this.duo = { p1: null, seed: 1 + Math.floor(Math.random() * 1e6), player: 1 }; } else this.duo.player = 2; this.plan = planOver(this.bowler.id, this.duo.seed, this.ease); }
    else this.plan = null;
    this.stats = { bowler: this.bowler, runs: 0, wkts: 0, balls: 0, fours: 0, sixes: 0, smashes: 0, perfects: 0, bestCombo: 0, supers: 0, coins: 0, won: false, log: [], shots: [], mode, newBest: false, player: mode === 'duo' ? this.duo.player : 1 };
    this.combo = 0; this.superReady = false; this.ballNo = 0;
    this.tally = newTally(); this.missionsDone = [false, false, false];
    this.angry = 0; this.temper = 0; this.lifeUsed = false; this.setDrama(false);
    const q = new URLSearchParams(location.search);
    this.dogBall = q.has('dog') ? 1 : q.has('test') ? -1 : 3 + Math.floor(Math.random() * Math.max(1, (isFinite(this.rules.balls) ? this.rules.balls : 18) - 6));
    this.heat.fill(0); this.heatAir.fill(0); this.covered.fill(0);
    for (const f of this.cast.fielders) f.home.set(f.data.pos.x, 0, f.data.pos.z);
    this.applyLook();
    this.bowlerP = this.cast.showBowler(this.bowler.id);
    this.cast.reset();
    this.world.resetStumps(); this.stumpFly.length = 0;
    this.world.blimpPop = 0;
    this.paused = false;
    this.setPhase('intro');
    this.camMode = 'intro';
    this.placeBowler(0);
    this.paintRunUp();
    // night matches (0.11.0): Ravi's and Tilly's grounds under floodlights now and then (the stadium is always lit)
    const night = this.nightPref === 'night' || q.has('night') || (this.nightPref === 'mix' && !q.has('day') && this.rand() < 0.34);
    this.world.scenery.setNight(GROUND_OF[this.bowler.id] !== 'stadium' && night);
    this.world.setGround(GROUND_OF[this.bowler.id]);
    this.world.setWeather(pickWeather(GROUND_OF[this.bowler.id]));
    this.audio.setScene(GROUND_OF[this.bowler.id], this.bowler.id === 'nana' ? 'boss' : 'match');
    this.world.scenery.setTime(0); this.world.scenery.clearMarks();
    this.best = null; this.replayDone = false;
    this.walkCard = false;
    this.camSnapNext = true;
    this.input.enabled = true;                // a press skips the walk-out
    this.updateScore();
    this.audio.play('applause', 0.5);
  }

  /** Player 2's turn in a 2-player game: the same over, chasing player 1's score. */
  startDuo2(): void {
    if (!this.duo.p1) return;
    this.start(this.duo.p1.bowler.id, 'duo', this.duo.p1.runs + 1);
  }

  /** What the walk-out card says under the name. */
  private modeInfo(): string {
    const R = this.rules;
    switch (this.mode) {
      case 'endless': return `ENDLESS · BAT UNTIL YOU'RE OUT · BEST ${this.save.best.endless}`;
      case 'smash': return `TARGET SMASH · ${SMASH_TIME} SECONDS · HIT THE LIT TARGET · BEST ${this.save.best.smash}`;
      case 'daily': return `DAILY CHALLENGE ${today().key} · ONE OVER, 2 WICKETS${this.save.daily.date === today().key && this.save.daily.best >= 0 ? ` · YOUR BEST ${this.save.daily.best}` : ''}`;
      case 'duo': return this.duo.player === 1 ? 'PLAYER 1 · ONE OVER, 2 WICKETS · SET A SCORE' : `PLAYER 2 · NEED ${R.target} OFF 6 TO WIN`;
      default: return `CHASE ${R.target} OFF ${R.balls} BALLS`;
    }
  }

  private setPhase(p: Phase): void { this.phase = p; this.phaseT = 0; this.ui.hud(this); }

  private nextBall(): void {
    const s = this.stats;
    const R = this.rules;
    if (R.target > 0 && s.runs >= R.target) return this.finish(true);
    if (this.mode === 'smash') { if (this.smashLeft <= 0) return this.finish(true); }
    else if (s.wkts >= R.wickets || s.balls >= R.balls) return this.finish(R.target <= 0);
    // endless (0.11.0): a new bowler every over, and the pace creeps up
    if (this.mode === 'endless' && s.balls > 0 && s.balls % 6 === 0) {
      const o = s.balls / 6, next = BOWLERS[o % BOWLERS.length];
      this.paceUp = Math.min(ENDLESS_PACE_MAX, 1 + o * ENDLESS_PACE_STEP);
      if (next.id !== this.bowler.id) {
        this.bowler = next; this.angry = 0; this.temper = 0;
        this.bowlerP = this.cast.showBowler(next.id);
        this.paintRunUp();
      }
      this.ui.bonus(`OVER ${o + 1}: ${next.name} · PACE UP!`);
      this.audio.play('applause', 0.4);
    }
    if (this.angry > 0 && --this.angry === 0) this.ui.call(MOOD[this.bowler.id][1]);
    this.d = this.plan ? structuredClone(this.plan[Math.min(this.ballNo, this.plan.length - 1)]) : bowl(this.bowler.id, this.ballNo, this.rand, this.ease * this.paceUp, this.angry > 0);
    this.f = fly(this.d);
    this.fx.setTrail(this.d.fire ? 'super' : 'plain');
    this.cT = this.f.contactT; this.cP = this.f.contact;
    this.step = 0; this.charge.on = false;
    this.runOpen = false; this.runsCalled = 0; this.runDist = 0; this.runFrozen = false; this.throwAt = -1; this.runResolved = false; this.runLucky = false;
    this.ui.runPrompt(null);
    this.ballT = 0; this.swing = null; this.hit = null; this.hitT = 0; this.hitDone = false; this.resolved = false;
    this.ducked = false;
    this.throwArc = null; this.holder = null; this.smashed.clear(); this.blimpHit = false; this.superTarget = null;
    this.umpSignal = 'none'; this.keeperTake = -1; this.bowled = false; this.lifted = false; this.ranDone = false;
    this.world.resetStumps(); this.stumpFly.length = 0;
    this.rig.place(); this.rig.go(KEYS.stance, 0.35); this.rig.bounce = 0;
    this.cast.reset(false);
    for (const f of this.cast.fielders) { f.mode = 'idle'; if (f.pos.distanceTo(f.home) > 14) f.pos.copy(f.home); }
    const moved = this.moveField();
    // last-ball drama: the final ball, or a close finish
    const left = R.balls - s.balls, need = R.target - s.runs;
    const close = R.target > 0 && (left === 1 || (left <= 2 && need <= 8) || (s.wkts === R.wickets - 1 && need <= 6 && left <= 3));
    this.setDrama(close ? `${left === 1 ? 'LAST BALL!' : left + ' BALLS LEFT!'} NEED ${need}` : false);
    this.readyFor = this.mode === 'smash' ? 0.7 : 1.8;          // 0.10.0: time for the bowler's walk back to the mark (it covers the field moving)
    if (this.mode === 'smash') this.lightTarget();
    // crowd moments (0.8.0): once a match the dog gets loose; now and then the crowd starts a Mexican wave
    if (!close && this.dogBall >= 0 && s.balls >= this.dogBall && this.world.scenery.invade(Math.random)) {
      this.dogBall = -1;
      this.ui.bonus('DOG ON THE PITCH!'); this.audio.play('roar', 0.45); this.readyFor += 4;
    } else if (!close && s.balls > 1 && Math.random() < 0.15) this.world.wave(this.t);
    this.ball.visible = false; this.ballShadow.visible = false; this.ball.scale.setScalar(1);
    this.fx.clearTrail();
    (this.world.bounceMark.material as THREE.MeshBasicMaterial).opacity = 0;
    this.camMode = 'bat';
    this.placeBowler(0);
    this.bowlerMood = 'idle';
    this.input.enabled = true;
    this.setPhase('ready');
    if (s.balls > 0) this.ui.tvbar(this);
  }

  /** Target Smash: light a new target each ball (never the same one twice running). */
  private lightTarget(): void {
    const list = this.world.targets.filter(t => t.id !== 'sightscreen' && t !== this.lit);
    this.lit = list[Math.floor(this.rand() * list.length)] ?? null;
    this.beacon.visible = !!this.lit;
  }

  private finish(won: boolean): void {
    const s = this.stats;
    s.won = won;
    this.beacon.visible = false; this.ui.tvbar(null);
    // 0.11.0: bests for the modes
    if (this.mode === 'endless' || this.mode === 'smash') {
      const key = this.mode;
      if (s.runs > this.save.best[key]) { this.save.best[key] = s.runs; s.newBest = s.runs > 0; }
      s.won = true; won = true;
    } else if (this.mode === 'daily') {
      const d = this.save.daily, k = today().key;
      if (d.date !== k) { d.date = k; d.best = -1; d.tries = 0; d.log = []; }
      d.tries++;
      if (s.runs > d.best) { d.best = s.runs; d.log = [...s.log]; s.newBest = true; }
      s.won = true; won = true;
    } else if (this.mode === 'duo' && this.duo.player === 1) { this.duo.p1 = s; won = true; s.won = true; }
    this.tally.won = won; this.tally.wkts = s.wkts;
    this.checkMissions();
    this.setDrama(false); this.ui.runPrompt(null); this.tell.visible = false;
    const lastBall = this.mode === 'match' && won && s.balls === this.rules.balls;
    if (lastBall) { s.coins += 10; this.fx.confetti(new THREE.Vector3(0, 3, -8), 160); }
    this.audio.duck(won ? 4 : 3);
    if (won) { s.coins += 25; this.audio.play('win', 0.8); this.audio.play('roar', 1); this.world.crowdMood = 2; this.world.crowdUntil = this.t + 6; this.fx.confetti(new THREE.Vector3(0, 2, -4), 140); this.rig.go(KEYS.raise, 0.3); this.rig.bounce = 1; this.stamp(lastBall ? 'LAST-BALL WIN!' : 'YOU WIN!', 'win'); }
    else { this.audio.play('lose', 0.7); this.audio.play('groan', 0.6); this.rig.go(KEYS.slump, 0.5); this.bowlerMood = 'cheer'; }
    this.save.coins += s.coins;
    const stars = this.save.stars[this.bowler.id] ?? [false, false, false];
    this.save.stars[this.bowler.id] = stars.map((v, i) => v || this.missionsDone[i]);
    storeSave(this.save);
    try {
      if (won && this.mode === 'match') { const b = JSON.parse(localStorage.getItem('sloggers.beaten') || '[]') as string[]; if (!b.includes(this.bowler.id)) { b.push(this.bowler.id); localStorage.setItem('sloggers.beaten', JSON.stringify(b)); } }
    } catch { /* private mode */ }
    this.input.enabled = false;
    this.setPhase('over');
    setTimeout(() => {
      if (this.phase !== 'over') return;
      if (this.best && !this.replayDone) this.startReplay(); else this.ui.results(s);
    }, won ? 2200 : 1600);
  }

  beaten(): string[] { try { return JSON.parse(localStorage.getItem('sloggers.beaten') || '[]'); } catch { return []; } }

  pause(on: boolean): void {
    if (this.phase === 'menu' || this.phase === 'over') return;
    this.paused = on;
    this.input.enabled = !on && this.phase !== 'intro';
  }

  // ---------------------------------------------------------------- the bowler

  /** 0.10.1 (Philip: "veering from the right and then coming to the center"): the run-up curves in from the right,
   *  as the batter sees it, and straightens out over the last strides, so every bowler arrives at the stumps.
   *  How wide each bowler starts (metres): Ravi's long fast bowler's arc, Tilly's short spinner's angle, Nana between. */
  private static readonly SWEEP: Record<string, number> = { ravi: 3.4, tilly: 2.4, nana: 2.5 };
  private runUpLen(): number { return 6 + this.bowler.runUp * 5.5; }
  private sweep(): number { return Game.SWEEP[this.bowler.id] ?? 2.5; }
  /** A point on the run-up, u 0 (the mark) to 1 (the crease). */
  private pathAt(u: number, out: THREE.Vector3): THREE.Vector3 {
    const rel = this.d?.release ?? REL0, w = 1 - u;
    return out.set(rel.x + 0.25 + this.sweep() * w * w, 0, rel.z - 0.9 - this.runUpLen() * w);
  }
  /** Ground covered from the mark to u, along the curve (for the stride timing). */
  private pathLen(u: number): number {
    const S = this.sweep(), D = this.runUpLen(), n = 12;
    let L = 0;
    for (let i = 0; i < n; i++) { const w = 1 - (i + 0.5) / n * u; L += Math.hypot(2 * S * w, D) * u / n; }
    return L;
  }

  /** The worn grass follows this bowler's curve, from just behind the far stumps to a little past the mark. */
  private paintRunUp(): void {
    const D = this.runUpLen(), rel = this.d?.release ?? REL0, w0 = Math.max(0, (rel.z - 0.9 + 21) / D);
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i <= 16; i++) { const w = w0 + (1.06 - w0) * i / 16; this.pathAt(1 - w, tmp); pts.push({ x: tmp.x, z: tmp.z }); }
    this.world.setRunUp(pts);
  }

  private placeBowler(k: number): void {
    const b = this.bowlerP;
    if (!b) return;
    this.pathAt(0, this.bowlerStart);
    this.pathAt(k, this.bowlerAt);
    b.group.position.copy(this.bowlerAt);
    faceDir(b.group, -2 * this.sweep() * (1 - k), this.runUpLen());      // along the curve, square on at the end
  }

  /** The bowler's run-up (k 0..1) and delivery stride, modelled on a real action (0.7.0, Philip's notes on Ravi):
   *  the ball carried in the bowling hand near the chest on the run, a gather with both hands up by the chin,
   *  a side-on bound with the front arm reaching high and the bowling arm down behind, then the bowling arm comes
   *  straight over the top and lets go just past vertical. The follow-through is in poseBowlerAfter. */
  private poseBowler(k: number, t: number): void {
    const b = this.bowlerP; if (!b) return;
    const stride = 0.78;                    // the last part of the run-up is the delivery stride
    const ease = (x: number) => x * x * (3 - 2 * x);
    if (k < stride) {
      // 0.10.0: the run builds from a jog to a sprint (distance grows faster than time), feet on the clip's stride
      const x = k / stride, u = 0.4 * x + 0.6 * x * x;
      this.placeBowler(u);
      // each bowler runs in their own way: Ravi sprints, Tilly skips, Nana shuffles in quick little steps
      const id = this.bowler.id;
      b.run(this.runPhase(u), id === 'nana' ? 0.45 : id === 'tilly' ? 0.8 : 1.1);
      if (id === 'tilly') b.root.position.y += Math.abs(Math.sin(this.runPhase(u) * 6)) * 0.05;
      if (id === 'nana') { b.body.rotation.x = 0.12; b.body.rotation.z = Math.sin(this.runPhase(u) * 6) * 0.08; }
      // the real motion: Ravi's sprint, Tilly's skipping run, Nana's waddle (the walk clip, quick), every stride
      // timed to the ground covered, so the feet plant
      const dist = this.pathLen(u);
      const gathering = x > (0.6 / stride);
      if (id === 'nana') {
        b.play('walk', dist / 0.95 * 2.33, gathering);
        b.roll = Math.sin(dist / 0.95 * Math.PI * 2) * 0.09; b.lean = 0.12;
      } else if (id === 'tilly') {
        const cyc = dist / 1.8;
        b.play('run', cyc * 1.25, gathering);
        b.hop = Math.abs(Math.sin(cyc * Math.PI * 2)) * 0.06; b.lean = 0.1;
      } else {
        b.play('run', dist / 2.5 * 1.25, gathering);
        b.lean = 0.32 - 0.24 * x;                        // leaning into the run at first, tall at the crease
      }
      b.gaze = this.batterHead.set(this.rig.group.position.x, 1.45, this.rig.group.position.z);
      // the ball stays in the bowling hand, held in front of the chest (the front arm keeps pumping)
      const g = ease(Math.max(0, (k - 0.6) / (stride - 0.6)));          // the gather: both hands come up to the chin
      b.pointArm(1, tmp.set(-0.2, -0.45 + g * 0.75, -0.75));
      b.reachK[1] = 0.55 - g * 0.1;
      if (g > 0) { b.pointArm(0, tmp.set(-0.15, -0.3 + g * 0.9, -0.8)); b.reachK[0] = 0.75; }
    } else {
      const s = (k - stride) / (1 - stride);
      this.placeBowler(1);
      b.group.position.z += s * 0.6;
      b.rest();
      const bound = Math.min(1, s / 0.4), swing = ease(Math.max(0, (s - 0.4) / 0.6));
      // the bound: a jump, landing side-on and leaning back (Ravi's is a real fast bowler's leap, knees tucked)
      const leap = this.bowler.id === 'ravi' ? 0.3 : 0.12;
      b.root.position.y = b.hipJoint.y + Math.sin(bound * Math.PI) * leap - swing * 0.08;
      b.gaze = this.batterHead.set(this.rig.group.position.x, 1.45, this.rig.group.position.z);
      b.body.rotation.y = -1.1 * Math.min(1, bound * 1.6) * (1 - swing) + swing * 0.35;
      b.body.rotation.x = 0.15 * (1 - swing) - 0.14 * swing;
      // front arm: up high and reaching towards the batter, then pulled down to the hip
      tmp.set(-0.12, 0.88, -0.45).lerp(tmp2.set(-0.55, -0.6, 0.3), swing);
      b.pointArm(0, tmp);
      // bowling arm: from the chin, down behind the hip during the bound, then straight over the top
      if (s < 0.4) {
        tmp.set(-0.2, 0.3, -0.75).lerp(tmp2.set(0.1, -0.73, 0.68), ease(bound));
        b.pointArm(1, tmp);
        b.reachK[1] = 0.45 + 0.55 * ease(bound);
      } else {
        // Nana windmills her arm round once more before she lets go; Tilly's arm comes over slower and higher
        const extra = this.bowler.id === 'nana' ? Math.PI * 2 : 0;
        const a = 0.75 + swing * (Math.PI + 0.12 - 0.75 + extra);
        b.pointArm(1, tmp.set(0.08 - 0.12 * swing, -Math.cos(a), Math.sin(a)));     // brushing the ear at the top
        if (this.bowler.id === 'tilly') { b.body.rotation.y -= 0.25 * (1 - swing); b.reachK[1] = 0.92; }
      }
      if (this.bowler.id === 'nana') { b.root.position.y = b.hipJoint.y - 0.04 + Math.sin(bound * Math.PI) * 0.05; b.body.rotation.x = 0.1; }
      const tuck = this.bowler.id === 'ravi' ? 1.35 : 1;
      b.legs[0]?.rotation.set(-0.85 * tuck * (1 - swing) - 0.45 * swing, 0, 0);   // front knee up in the bound, then planted ahead
      b.legs[1]?.rotation.set(0.3 + (this.bowler.id === 'ravi' ? 0.35 * Math.sin(bound * Math.PI) : 0) + 0.3 * swing, 0, 0);
      // Tilly's wrist: a sharp flick as the ball goes (the spin)
      if (this.bowler.id === 'tilly' && swing > 0.7) b.flick = -1.6 * Math.min(1, (swing - 0.7) / 0.2);
    }
  }

  /** The walk back to the mark (0.10.0, animation idea 3): back to the batter, the last few strides to the mark,
   *  turn, shine the ball on the trousers, a little bounce on the toes, then the run-up. `T` = how long it has. */
  private poseWalkBack(t: number, T: number): void {
    const b = this.bowlerP; if (!b) return;
    const id = this.bowler.id;
    this.placeBowler(0);
    const walkEnd = Math.max(0.4, T - 0.85), back = Math.min(2.6, walkEnd * 2.2);
    if (t > T + 2) { personaIdle(b, id, this.t, 0.2); return; }        // waiting longer (the dog's on): idle at the mark
    if (t < walkEnd) {
      const k = t / walkEnd;
      // back along the curve of the run-up (0.10.1), facing the way he walks
      const u = back / this.runUpLen() * (1 - k);
      this.pathAt(u, b.group.position);
      faceDir(b.group, 2 * this.sweep() * (1 - u), -this.runUpLen());
      b.idle(this.t, 0);
      const d = back * k;
      b.play('walk', d / (id === 'nana' ? 0.8 : 1.5) * 2.33);
      if (id === 'nana') b.roll = Math.sin(d / 0.8 * Math.PI * 2) * 0.07;
    } else if (t < walkEnd + 0.3) {
      // turn at the mark
      const k = (t - walkEnd) / 0.3, e = k * k * (3 - 2 * k);
      b.group.rotation.y += Math.PI * (1 - e);
      b.idle(this.t, 0);
      b.play('walk', back / 1.5 * 2.33 + (t - walkEnd) * 1.2);
    } else if (t < T - 0.2) {
      // shining the ball: rubbed hard on the right thigh, eyes down the pitch
      b.rest();
      const r = Math.sin(this.t * 20);
      b.body.rotation.x = 0.18; b.body.rotation.y = 0.2;
      b.pointArm(1, tmp2.set(0.18, -0.85, -0.3 + r * 0.3));
      b.reachK[1] = 0.8;
      b.pointArm(0, tmp2.set(-0.25, -0.9, -0.2));
      b.gaze = this.batterHead.set(this.rig.group.position.x, 1.45, this.rig.group.position.z);
    } else {
      // up on the toes, ready
      const k = (t - (T - 0.2)) / 0.2;
      b.rest();
      b.root.position.y = b.hipJoint.y + Math.sin(Math.min(1, k) * Math.PI) * 0.06;
      b.pointArm(1, tmp2.set(-0.2, -0.45, -0.75)); b.reachK[1] = 0.55;
      b.gaze = this.batterHead.set(this.rig.group.position.x, 1.45, this.rig.group.position.z);
    }
    // the ball's in the hand from now on
    this.ball.visible = true;
    this.ball.position.copy(this.handBall());
  }

  /** Foot planting (0.8.0): the run cycle's phase comes from the distance covered, so feet don't slide. Returns a
   *  time to hand to Person.run, whose cycle at full speed is ~12 rad per second. */
  private runPhase(k: number): number {
    const dist = this.pathLen(k);
    const stride = this.bowler.id === 'nana' ? 0.42 : this.bowler.id === 'tilly' ? 0.85 : 1.15;   // metres per step
    return dist / stride * Math.PI / (this.bowler.id === 'nana' ? 9.25 : this.bowler.id === 'tilly' ? 11 : 12.5);
  }

  /** Faces react (0.8.0): the bowler's face for a moment (a grin when you're beaten, a gasp at a perfect hit). */
  private faceBowler(f: '' | 'grin' | 'pout' | 'gasp', s: number): void { this.bowlerFace = f; this.bowlerFaceUntil = this.t + s; }

  private handBall(): THREE.Vector3 {
    const b = this.bowlerP;
    if (!b || !b.arms[1]) return toV(this.d!.release);
    b.group.updateMatrixWorld(true);
    const palm = this.cast.palmOf(b, 1, tmp2);
    return palm ?? b.arms[1].localToWorld(tmp2.copy(b.armRest[1]).multiplyScalar(b.armLen + 0.04));
  }

  // ---------------------------------------------------------------- every frame

  update(dtReal: number): void {
    dtReal = Math.min(dtReal, 1 / 20);
    this.realT += dtReal;
    if (this.paused) { this.render(0); return; }
    this.timeScale = this.realT < this.slowUntil ? 0.28 : Math.min(1, this.timeScale + dtReal * 3);
    // six-cam: the flight of a six in slow motion
    const sixSlow = (this.camMode === 'six' || this.camMode === 'ballcam') && this.phase === 'hit' && !this.hitDone ? (this.camMode === 'ballcam' ? 0.5 : 0.6) : 1;
    // hit-stop: a frame that starts inside the freeze holds still (one frame at 60 fps, two at 120 fps), then full speed
    const frozen = this.hitStop > 0;
    if (frozen) this.hitStop -= dtReal;
    const dt = frozen ? 0 : dtReal * this.timeScale * sixSlow;
    this.t += dt; this.phaseT += dt;
    this.input.poll(performance.now());
    const press = this.input.take();
    const ph = this.phase;
    this.controls(press, dtReal);
    // Target Smash: the clock runs while the balls are being bowled and hit (not while the last one is cheered)
    if (this.mode === 'smash' && this.smashLeft > 0 && (ph === 'ready' || ph === 'runup' || ph === 'ball' || ph === 'hit')) {
      const was = Math.ceil(this.smashLeft);
      this.smashLeft = Math.max(0, this.smashLeft - dt);
      if (Math.ceil(this.smashLeft) !== was) { this.updateScore(); if (this.smashLeft <= 5 && this.smashLeft > 0) this.audio.play('tick', 0.8, 1.3); }
      if (this.smashLeft <= 0) { this.ui.call('TIME!'); this.audio.play('beep', 0.8); }
    }
    if (this.beacon.visible && this.lit) {
      this.lit.box.getCenter(this.beacon.position);
      this.beacon.position.y = this.lit.box.max.y + 3 + Math.sin(this.realT * 4) * 0.6;
      this.beacon.scale.setScalar(5 + Math.sin(this.realT * 8) * 0.4);
    }

    if (ph === 'menu') this.cast.menuStage(this.realT);
    if (ph === 'intro') {
      this.poseWalkout(this.phaseT);
      if (!this.walkCard && this.phaseT > WALK_T) {
        this.walkCard = true;
        this.ui.walkout(this.bowler, GROUND_NAME[GROUND_OF[this.bowler.id]] + (this.world.scenery.night ? ' · UNDER LIGHTS' : ''), this.modeInfo());
        this.audio.play('roar', 0.7); this.world.crowdMood = 2; this.world.crowdUntil = this.t + 1.6;
      }
      if (this.phaseT > INTRO_T) { this.ui.walkout(null); this.nextBall(); }
    } else if (ph === 'ready') {
      this.poseWalkBack(this.phaseT, this.readyFor);
      if (this.phaseT > this.readyFor) { this.setPhase('runup'); this.bowlerMood = 'run'; this.ui.tvbar(null); }
    } else if (ph === 'runup') {
      // last-ball drama: the run-up in slow motion
      if (this.drama) this.phaseT -= dt * 0.4;
      const k = Math.min(1, this.phaseT / this.bowler.runUp);
      this.poseBowler(k, this.t);
      this.ball.visible = true;
      this.ball.position.copy(this.handBall());
      if (!this.lifted && this.phaseT > this.bowler.runUp * 0.55) { this.lifted = true; this.rig.go(this.charge.on ? KEYS.windup : KEYS.backlift, this.bowler.runUp * 0.45 + 0.1); }
      // the tell: the bowler's hand glows for the special balls
      const col = TELL[this.d!.kind];
      this.tell.visible = !!col && k > 0.4;
      if (col) {
        this.tell.position.copy(this.ball.position);
        (this.tell.material as THREE.SpriteMaterial).color.set(col);
        const big = this.d!.call ? 1 : 0.6;
        this.tell.scale.setScalar((0.55 + 0.12 * Math.sin(this.t * 22)) * big * Math.min(1, (k - 0.4) * 5));
      }
      if (k >= 1) this.release();
    } else if (ph === 'ball') {
      this.updateDelivery(dt, press);
    } else if (ph === 'hit') {
      this.updateHit(dt);
    } else if (ph === 'after') {
      this.updateAfter(dt);
      if (this.phaseT > this.afterFor) this.nextBall();
    } else if (ph === 'over') {
      this.updateAfter(dt);
    } else if (ph === 'replay') {
      this.updateReplay(dt, press.swing || press.slog);
    }
    if (ph !== 'runup' && ph !== 'intro') this.poseBowlerAfter(dt);
    // an angry bowler lets off steam
    if (this.angry > 0 && this.bowlerP && ph !== 'menu' && (this.steamEvery -= dt) < 0) {
      this.steamEvery = 0.3;
      this.bowlerP.group.updateMatrixWorld(true);
      this.fx.steam(this.bowlerP.group.localToWorld(tmp.set(0, this.bowlerP.height * 0.92, 0)));
    }
    // a heartbeat and a swelling crowd before a last ball
    const tense = this.drama && (ph === 'ready' || ph === 'runup');
    this.audio.crowdBoost(tense ? Math.min(1, this.phaseT / 1.5) : 0);
    if (tense && (this.heartEvery -= dtReal) < 0) { this.heartEvery = 0.62; this.audio.play('heart', 0.9); }
    this.updateRunners(dt);

    // fielders, keeper, umpire, non-striker
    const runK = ph === 'runup' ? Math.min(1, this.phaseT / this.bowler.runUp) : ph === 'ball' ? 1 : 0;
    const crouch = (ph === 'runup' && runK > 0.85) || ph === 'ball';
    this.cast.updateFielders(this.t, dt, this.ball.visible ? this.ball.position : null, crouch, runK);
    this.updateChasers(dt);
    const kMode = this.keeperTake >= 0 ? 'take' : ph === 'runup' || ph === 'ball' ? 'crouch' : (this.stats?.wkts && this.umpSignal === 'out' && ph === 'after') ? 'cheer' : 'stand';
    this.cast.updateKeeper(this.t, kMode as 'crouch' | 'stand' | 'take' | 'cheer', this.keeperTake >= 0 ? Math.min(1, this.keeperTake) : 0);
    if (this.keeperTake >= 0) this.keeperTake += dt * 3;
    this.cast.updateUmpire(this.t, this.umpSignal);
    if (!(this.runsCalled > 0 && (ph === 'hit' || ph === 'after'))) { const ns = this.cast.nonStriker; if (ns) { personaIdle(ns, 'batter', this.t, 0.6); ns.play('idle', this.t + 1); } }

    // the batter's eyes follow the ball
    if (this.ball.visible) this.rig.look.copy(this.ball.position);
    else this.rig.look.set(0.5, 1.6, -19);
    this.rig.update(dt);
    this.rig.setGlow(this.superReady ? 1 : this.chargeK * 0.8);
    if (this.superReady && (ph === 'runup' || ph === 'ball' || ph === 'ready') && (this.flameEvery -= dt) < 0) { this.flameEvery = 0.07; this.fx.flame(this.rig.sweetSpot(tmp), new THREE.Vector3(), false); }

    // stumps flying after a bowled
    for (const s of this.stumpFly) {
      s.v.y -= G * dt;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.spin.x * dt; s.m.rotation.z += s.spin.z * dt;
      // 0.8.0: they bounce and keep cartwheeling instead of stopping dead
      if (s.m.position.y < 0.02 && s.v.y < 0) { s.m.position.y = 0.02; s.v.set(s.v.x * 0.55, -s.v.y * 0.38, s.v.z * 0.55); s.spin.multiplyScalar(0.65); if (s.v.y < 0.4) s.v.y = 0; }
    }
    this.world.update(this.t, dt, this.camera);
    // the ball's shadow
    this.ballShadow.visible = this.ball.visible;
    if (this.ball.visible) {
      this.ballShadow.position.set(this.ball.position.x, 0.03, this.ball.position.z);
      const h = Math.max(0, this.ball.position.y);
      this.ballShadow.scale.setScalar(1 + h * 0.15);
      (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.1, 0.45 - h * 0.02);
    }
    const bm = this.world.bounceMark.material as THREE.MeshBasicMaterial;
    if (bm.opacity > 0 && ph !== 'ball') bm.opacity = Math.max(0, bm.opacity - dt * 2);
    this.render(dtReal);
  }

  /** 0.11.0 bowler walk-outs: in from the far boundary to the mark, then the signature pose under the name card. */
  private poseWalkout(t: number): void {
    const b = this.bowlerP; if (!b) return;
    if (t >= WALK_T) { this.poseBowlerIntro(this.t); return; }
    this.placeBowler(0);
    const mark = tmp3.copy(b.group.position), gate = tmp2.set(mark.x + WALK_FROM[0], 0, mark.z + WALK_FROM[1]);
    const k = t / WALK_T, e = k * (1.6 - 0.6 * k);                    // a steady walk, easing to a stop at the mark
    b.group.position.copy(gate).lerp(mark, e);
    faceDir(b.group, mark.x - gate.x, mark.z - gate.z);
    b.idle(this.t, 0);
    const d = gate.distanceTo(mark) * e, id = this.bowler.id;
    b.play('walk', d / (id === 'nana' ? 0.9 : 1.6) * 2.33);
    if (id === 'nana') b.roll = Math.sin(d / 0.9 * Math.PI * 2) * 0.08;
    if (id === 'ravi') b.lean = 0.05;
    b.gaze = this.batterHead.set(this.rig.group.position.x, 1.45, this.rig.group.position.z);
    // the last strides: a look up at the crowd and a wave
    if (k > 0.65) { const w = (k - 0.65) / 0.35; b.pointArm(1, tmp.set(0.45, 0.75 + Math.sin(this.t * 9) * 0.15 * w, -0.3).normalize()); }
  }

  private poseBowlerIntro(t: number): void {
    const b = this.bowlerP; if (!b) return;
    this.placeBowler(0);
    faceDir(b.group, 0, 1);
    // a show-off pose for each bowler
    if (this.bowler.id === 'ravi') { b.cheer(t * 0.6); b.pointArm(1, tmp.set(0.3, 1, -0.2)); }
    else if (this.bowler.id === 'tilly') { b.rest(); const w = t * 5; b.pointArm(1, tmp.set(Math.cos(w), 0.2 + Math.sin(w) * 0.3, -0.6)); b.pointArm(0, tmp.set(-0.4, -0.8, 0)); b.body.rotation.y = Math.sin(t * 2) * 0.3; }
    else { b.rest(); b.root.position.y = b.hipJoint.y - 0.02; b.pointArm(1, tmp.set(0.5, 0.5 + Math.sin(t * 6) * 0.3, -0.7)); b.pointArm(0, tmp.set(-0.3, -0.9, 0.2)); b.body.rotation.x = 0.15; }
  }

  private poseBowlerAfter(dt: number): void {
    const b = this.bowlerP; if (!b || this.phase === 'menu') return;
    if (this.bowlerMood !== 'cheer') this.celebT0 = -1;
    if (this.bowlerMood !== 'despair') this.despT0 = -1;
    if (this.phase === 'ball' || this.phase === 'hit' || this.phase === 'after' || this.phase === 'over') {
      // follow-through: a few steps on, then react
      if (this.bowlerMood === 'run' && this.phase === 'ball' && this.ballT < 0.4) {
        // follow-through: the bowling arm carries on down across the body, bent over the front leg
        const f = Math.min(1, this.ballT / 0.2);
        b.group.position.z += dt * 2.5;
        b.rest();
        b.root.position.y = b.hipJoint.y - 0.1;
        b.body.rotation.x = -0.14 - 0.38 * f; b.body.rotation.y = 0.35 + 0.25 * f;
        b.pointArm(1, tmp.set(-0.04 - 0.46 * f, 0.99 - 1.75 * f, -0.12 - 0.33 * f));
        b.pointArm(0, tmp.set(-0.55, -0.6, 0.35 + 0.2 * f));
        b.legs[0]?.rotation.set(-0.45, 0, 0); b.legs[1]?.rotation.set(0.6 + 0.3 * f, 0, 0);
        // Tilly's signature: the spinner's wrist rip carries her round in a full pirouette
        if (this.bowler.id === 'tilly') { const pr = Math.min(1, this.ballT / 0.38); faceDir(b.group, 0, 1); b.group.rotation.y += Math.PI * 2 * (pr * pr * (3 - 2 * pr)); b.body.rotation.y = 0.2; b.pointArm(0, tmp.set(-0.9, 0.35, 0)); b.pointArm(1, tmp.set(0.9, 0.35, 0)); b.root.position.y = b.hipJoint.y + Math.sin(pr * Math.PI) * 0.06; }
        // Nana: a little "hup!" hop off the front foot
        if (this.bowler.id === 'nana') { b.root.position.y = b.hipJoint.y - 0.04 + Math.sin(f * Math.PI) * 0.07; b.body.rotation.x = -0.2 * f; }
      } else if (this.bowlerMood === 'run') {
        // off the pitch: a real bowler peels away to the side after the follow-through, off the danger area
        b.group.position.z += dt * 4; b.group.position.x += dt * 1.5;
        faceDir(b.group, 1.5, 4);
        b.run(this.t, 0.7);
        b.play('run', (b.group.position.z - this.bowlerAt.z) / 2.4 * 1.25);
        if (b.group.position.z > this.bowlerAt.z + 3.2) this.bowlerMood = 'idle';
      } else if (this.bowlerMood === 'cheer') {
        if (this.celebT0 < 0) { this.celebT0 = this.t; this.celebAt.copy(b.group.position); this.celebYaw = b.group.rotation.y; }
        const k = this.t - this.celebT0, id = this.bowler.id;
        celebrate(b, id, k, this.celebAt, this.celebYaw);
        // 0.9.0 real motion: Ravi's aeroplane loop, then a big cheer; Tilly dances; Nana claps herself
        if (motions && !(id === 'ravi' && k < 2.4)) {
          if (id !== 'ravi') { b.group.position.copy(this.celebAt); b.group.rotation.y = this.celebYaw; }
          b.play(id === 'ravi' ? 'cheer' : id === 'tilly' ? 'dance_02' : 'clap', id === 'ravi' ? k - 2.4 : k);
        }
      }
      else if (this.bowlerMood === 'despair') {
        b.despair(this.t);
        if (this.despT0 < 0) this.despT0 = this.t;
        // Ravi stamps in frustration, Tilly sags, Nana just laughs it off
        const id = this.bowler.id;
        b.play(id === 'ravi' ? 'frustrated_01' : id === 'tilly' ? 'defeat' : 'laugh_01', this.t - this.despT0);
        if (id === 'nana') b.face = 'grin';
      }
      else personaIdle(b, this.bowler.id, this.t, 0.2);
    }
    if (this.t < this.bowlerFaceUntil && !b.face) b.face = this.bowlerFace;
  }

  private release(): void {
    const d = this.d!;
    this.releaseGap.copy(this.handBall()).sub(toV(d.release));
    this.tell.visible = false;
    this.setPhase('ball');
    this.ballT = 0;
    this.audio.play('release', 0.6);
    if (d.call) { this.ui.call(d.call); this.audio.play(d.fire ? 'fire' : 'whoosh', 0.7); }
    if (this.aidMarker) { this.world.bounceMark.position.set(d.bounce.x, 0.025, d.bounce.z); (this.world.bounceMark.material as THREE.MeshBasicMaterial).opacity = 0.9; }
    this.stats.balls++;
    this.ballNo++;
    const tk = this.mode === 'smash' ? 1 - this.smashLeft / SMASH_TIME : isFinite(this.rules.balls) ? (this.stats.balls - 1) / Math.max(1, this.rules.balls - 1) : (this.stats.balls - 1) / 36;
    this.world.scenery.setTime(Math.max(0, Math.min(1, tk)));
    this.ui.tvbar(null);
    this.updateScore();
  }

  /** Batting presses: footwork, the SLOG charge, SWING; and calling runs once the ball is hit. */
  private controls(press: Press, dtReal: number): void {
    const ph = this.phase;
    if (this.paused) return;
    if (ph === 'intro') {
      // any batting press skips the walk-out (first to the name card, then on to the first ball)
      if (press.swing || press.slog) this.phaseT = this.phaseT < WALK_T ? WALK_T : INTRO_T;
      return;
    }
    const batting = (ph === 'ready' || ph === 'runup' || ph === 'ball') && !this.swing;
    if (batting) {
      if ((press.stepIn || press.stepBack) && this.step === 0 && (ph !== 'ball' || this.ballT < this.cT - 0.22)) this.doStep(press.stepIn ? 1 : -1);
      if (press.slog && !this.charge.on) {
        this.charge = { on: true, t: 0 };
        if (ph !== 'ready' && (this.lifted || ph === 'ball')) this.rig.go(KEYS.windup, 0.25);
      }
      if (this.charge.on) {
        const was = this.chargeK;
        this.charge.t += dtReal;
        if (was < 1 && this.chargeK >= 1) { this.ui.call('MAX POWER!'); this.audio.play('tick', 1, 0.7); }
      }
      if (ph === 'ball') {
        const late = this.ballT > this.cT - DOWNSWING + WINDOW.edge;
        if (this.charge.on && (press.slogUp || late)) this.doSwing(true);
        else if (press.swing && !this.charge.on) this.doSwing(false);
      } else if (press.slogUp && this.charge.on) {
        this.charge.on = false;                         // let go before the ball was bowled: no harm done
        if (this.lifted) this.rig.go(KEYS.backlift, 0.2);
      }
      const v = this.input.vert();
      const label = this.superReady ? SHOT_LABEL.super : SHOT_LABEL[shotFor(this.charge.on, v)];
      this.ui.shot(label, this.chargeK, this.step);
    } else if (this.runOpen && press.swing && this.runsCalled < 3 && !this.runResolved) {
      this.runsCalled++;
      this.audio.play('tick', 1, 1.2);
      this.ui.call(this.runsCalled === 1 ? 'YES! RUN!' : this.runsCalled === 2 ? 'COME BACK FOR TWO!' : 'THREE! GO GO GO!');
      if (this.runsCalled === this.runSafe + 1 && this.runShort < 0.6) this.runLucky = this.rand() < 0.5;
      this.ui.runPrompt(this.runsCalled < 3 ? this.runsCalled + 1 : null);
    }
    if (!batting) this.ui.shot('', 0, 0);
  }

  /** Footwork: skip down the pitch (better against slow balls, but miss it and you're stumped) or rock back. */
  private doStep(dir: number): void {
    const f = this.f!;
    this.step = dir;
    const dz = dir > 0 ? -0.9 : 0.35;
    this.rig.step(dz);
    const c = crossAt(f, CONTACT_Z + dz);
    if (c) { this.cT = c.t; this.cP = c.p; }
    this.audio.play('whoosh', 0.3, 1.6);
    this.ui.timing(dir > 0 ? 'DOWN THE PITCH!' : 'ROCK BACK', 'good');
  }

  private doSwing(slog: boolean): void {
    const f = this.f!, d = this.d!;
    const v = this.input.vert();
    const shot: ShotType = this.superReady ? 'super' : shotFor(slog, v);
    const ck = slog ? this.chargeK : 0;
    this.charge.on = false;
    const bat = batOf(this.save);
    const slow = d.speed < 26 || d.kind === 'spin' || d.kind === 'drifter' || d.kind === 'moon' || d.kind === 'wobble';
    const fast = d.speed >= 29 || d.kind === 'bouncer';
    const stepK = this.step > 0 ? (slow ? 1.3 : 0.85) : this.step < 0 ? (fast ? 1.25 : 0.95) : 1;
    const k = bat.window * stepK * (1 - 0.4 * ck);
    const err = this.ballT + DOWNSWING - this.cT;
    let g = grade(err, shot, k);
    if (slog && g === 'good' && this.rand() < 0.3 * ck) g = 'edge';      // a full-power slog can come off the top edge
    const power = shot === 'super' ? 1 : bat.power * (this.step > 0 ? 1.06 : 1) * (slog ? 1 + 0.22 * ck : 1);
    const aim = this.input.aim();
    this.swing = { shot, press: this.ballT, err, grade: g, aim, power };
    this.audio.play('whoosh', 0.5, shot === 'drive' || shot === 'ground' || shot === 'loft' ? 1.1 : 0.85);
    if (g !== 'miss' && this.ballT < this.cT) {
      this.swingStyle = this.rig.swing(toV(this.cP), shot, aim, this.cT - this.ballT);
    } else {
      this.swingStyle = '';
      this.rig.swing(new THREE.Vector3(0.02, 0.45, this.cP.z || CONTACT_Z), shot, aim, DOWNSWING);
      this.ui.timing(err < 0 ? 'TOO EARLY' : 'TOO LATE', 'miss');
      if (shot === 'super') { this.superReady = false; }
      this.breakCombo();
    }
    void f;
  }

  private updateDelivery(dt: number, _press: Press): void {
    const f = this.f!, d = this.d!;
    const prevT = this.ballT;
    this.ballT += dt;
    // ball position
    at(f, Math.min(this.ballT, f.t[f.t.length - 1]), tmp as unknown as V3);
    // the ball leaves from the bowler's hand: the gap between the hand and the flight's release point closes over
    // the first moments of the flight (the flight itself, and so the bounce and timing, are unchanged)
    const fade = Math.max(0, 1 - this.ballT / Math.min(0.32, f.bounceT * 0.6));
    if (fade > 0) tmp.addScaledVector(this.releaseGap, fade * fade);
    this.ball.position.copy(tmp);
    this.ball.rotation.x += dt * 40;
    if (d.fire && (this.flameEvery -= dt) < 0) { this.flameEvery = 0.025; this.fx.flame(this.ball.position, tmp2.set(0, 0, 30), true); }
    if (d.fire) this.fx.feedTrail(this.ball.position);
    if (prevT < f.bounceT && this.ballT >= f.bounceT) {
      this.audio.play('bounce', 0.5); this.fx.dust(this.ball.position, 0.6);
      const bz = this.ball.position.z;
      this.world.scenery.pitchMark(this.ball.position.x, bz);
      if ([0, -1.22, -20.12, -18.9].some(z => Math.abs(bz - z) < 0.3)) this.fx.chalk(this.ball.position);
    }

    // the bat meets the ball
    if (this.swing && this.swing.grade !== 'miss' && this.ballT >= this.cT && !this.hit) return this.doHit();
    // through to the stumps or the keeper
    if (this.ballT >= f.stumpsT && !this.resolved) {
      this.resolved = true;
      if (f.onStumps) {
        this.bowled = true;
        this.audio.play('stumps', 1);
        this.fx.splinters(new THREE.Vector3(0, 0.5, 0));
        this.world.stumps.forEach((m, i) => this.stumpFly.push({ m, v: new THREE.Vector3((i - 1) * 1.5 + (this.rand() - 0.5), 2.5 + this.rand() * 2, 3.5 + this.rand() * 3), spin: new THREE.Vector3(9 + this.rand() * 7, 0, (this.rand() - 0.5) * 10) }));
        this.world.bails.forEach(m => this.stumpFly.push({ m, v: new THREE.Vector3((this.rand() - 0.5) * 3, 4.5 + this.rand() * 3, 2 + this.rand() * 2), spin: new THREE.Vector3(26, 0, 19) }));
        this.slowUntil = this.realT + 0.7;      // a beat of slow motion to watch them cartwheel
        this.ball.visible = false;
        this.out('BOWLED!');
      } else if (this.step > 0) {
        // out of the crease and missed it: the keeper whips the bails off
        this.keeperTake = 0;
        this.audio.play('glove', 0.8);
        this.ball.visible = false;
        this.breakBails();
        this.out('STUMPED!');
      } else {
        this.keeperTake = 0;
        this.audio.play('glove', 0.8);
        this.ball.visible = false;
        if (!this.swing) this.ui.timing('LEFT IT', 'miss');
        else { this.faceBowler('grin', 1.4); this.rig.go(KEYS.beaten, 0.3, 'ease', 0.35).then(KEYS.lookBack, 0.3, 'ease', 0.5).then(KEYS.stance, 0.4); }   // beaten: a wince and a look back at the keeper; the bowler grins
        { this.stats.log.push('•'); if (this.mode === 'smash') this.mult = 1; }
        this.stamp('DOT BALL', 'dot');
        this.updateScore();
        this.toAfter(1.2);
      }
      this.fx.clearTrail();
      return;
    }
  }

  /** A big word on the screen, and on Googly Park's big screen too. */
  private stamp(text: string, kind: Parameters<UIHooks['stamp']>[1]): void {
    this.ui.stamp(text, kind);
    const col: Record<string, string> = { six: '#ffc526', four: '#49d8ff', out: '#ff4a5a', super: '#ff8a1a', win: '#ffc526' };
    if (col[kind]) this.world.bigScreen.show(text.replace(/!$/, '') + '!', col[kind]);
  }

  private breakCombo(): void { this.combo = 0; this.ui.hud(this); }

  private doHit(): void {
    const sw = this.swing!;
    const contact = this.cP;
    const fielders = this.cast.fieldData();
    let hp: HitPlay;
    if (sw.shot === 'super') {
      hp = this.superShot(contact, sw.aim);
      this.lastAz = sw.aim * 62;
      this.superReady = false; this.combo = 0; this.stats.supers++;
      this.hitStop = HIT_STOP;              // was 0.9 s of slow motion: now a one-frame freeze, so the hit stays snappy
      this.audio.play('super', 0.9); this.audio.play('batBig', 1);
      this.stamp('SUPER SHOT!', 'super');
      this.input.rumble(1, 1, 400);
      this.shake = 0.35;
    } else {
      const l = launch(sw.shot, sw.grade, sw.aim, sw.err, contact, this.rand, fielders, sw.power);
      this.lastAz = l.azimuth * 180 / Math.PI;
      const boxes = this.world.targets.filter(t => t.id !== 'blimp').map(t => t.box);
      hp = play(l, fielders, p => boxes.some(b => b.containsPoint(tmp2.set(p.x, p.y, p.z))), this.rand);
      const g = sw.grade;
      if (g === 'perfect') {
        this.faceBowler('gasp', 1.1);
        this.combo += 2; this.stats.perfects++;
        this.hitStop = HIT_STOP;            // was 0.4 s of slow motion: now a one-frame freeze
        this.audio.play(sw.shot === 'slog' || sw.shot === 'loft' ? 'batBig' : 'bat', 1);
        this.input.rumble(0.8, 0.6, 180); this.shake = 0.15;
      } else if (g === 'good') {
        this.combo += 1;
        this.audio.play('bat', 0.85); this.input.rumble(0.4, 0.4, 120);
      } else {
        this.combo = 0;
        this.audio.play('edge', 0.9); this.input.rumble(0.2, 0.5, 90);
        this.rig.then(KEYS.lookBack, 0.3, 'ease', 0.4);       // the batter looks round to see where the edge went
        this.faceBowler('grin', 1);
      }
      const name = this.swingStyle ? ' ' + STYLE_LABEL[this.swingStyle] : sw.shot === 'drive' || sw.shot === 'slog' ? '' : ' ' + (sw.shot === 'ground' ? 'DRIVE' : SHOT_LABEL[sw.shot]);
      this.ui.timing(g === 'perfect' ? `PERFECT${name}!` : g === 'good' ? `GOOD${name}` : 'EDGED!', g === 'perfect' ? 'perfect' : g === 'good' ? 'good' : 'edge');
      this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
      if (this.combo >= 4) this.world.wave(this.t);
      if (this.combo >= COMBO_MAX) { this.combo = COMBO_MAX; this.superReady = true; this.ui.bonus('SUPER SHOT READY! NEXT SWING IS ON FIRE'); this.audio.play('fire', 0.6); }
    }
    this.fx.hitStars(toV(contact), sw.grade === 'perfect' || sw.shot === 'super' ? 1 : sw.grade === 'good' ? 0.6 : 0.25);
    if (batOf(this.save).flames && sw.grade !== 'edge') for (let i = 0; i < 4; i++) this.fx.flame(toV(contact), tmp2.set(0, 0, 0), true);
    this.lastAir = hp.landT < 0 || hp.landT > 1.2;
    this.hit = hp;
    this.hitT = 0;
    this.fx.clearTrail();
    const gr = sw.grade === 'miss' ? 'edge' : sw.grade;
    this.fx.setTrail(sw.shot === 'super' ? 'super' : gr);
    this.fx.impact(toV(contact), gr, sw.shot === 'super');
    if (sw.shot === 'super' || sw.grade === 'perfect') this.ui.glint(sw.shot === 'super');
    this.followFrom.copy(this.camPos);
    this.camMode = hp.outcome.kind === 'six' ? 'six' : 'follow';
    // 0.11.0: a huge six (or a super shot) into the crowd gets the ball-cam, ending on the fan it comes down by
    this.bigSix = false; this.fanAt = null;
    if (hp.outcome.kind === 'six') {
      const end = toV(hp.p[hp.p.length - 1]);
      const intoSomething = this.superTarget || this.world.targets.some(t => t.id !== 'blimp' && t.box.containsPoint(end));
      if (!intoSomething && (Math.hypot(end.x, end.z + 10) > 60 || end.y > 3 || sw.shot === 'super' || sw.grade === 'perfect')) {
        const fan = this.world.borrowFan(end, this.t);
        if (fan) { this.bigSix = true; this.fanAt = fan.clone(); this.camMode = 'ballcam'; }
      }
    }
    if (this.camMode === 'six' || this.camMode === 'ballcam') this.ui.sixcam(true);
    this.input.enabled = false;
    // the batters set off if it is safe; the player can call more (and risk a run-out)
    const o = hp.outcome;
    if (o.kind === 'fielded') {
      this.runOpen = true; this.runSafe = o.runs; this.runShort = o.short;
      this.runsCalled = o.runs > 0 ? 1 : 0;
      this.input.enabled = true;
      this.ui.runPrompt(this.runsCalled + 1);
      if (this.runsCalled) this.ui.call('YES! RUN!');
    }
    for (const fv of this.cast.fielders) fv.mode = 'idle';
    this.chaseStart();
    this.setPhase('hit');
  }

  /** The steered super shot: flies at a target (the blimp if aimed straight). */
  private superShot(contact: V3, aim: number): HitPlay {
    const az = aim * 62;
    const cands = this.world.targets.filter(t => t.id !== 'sightscreen');
    let best: Target | null = null, bd = 1e9;
    for (const t of cands) {
      const c = t.id === 'blimp' ? this.world.blimpAhead(2.4) : t.box.getCenter(tmp);
      const a = Math.atan2(c.x, -c.z) * 180 / Math.PI;
      const score = t.id === 'blimp' ? Math.abs(az) * 1.2 : Math.abs(a - az);
      if (score < bd) { bd = score; best = t; }
    }
    const tgt = best!;
    this.superTarget = tgt;
    const time = tgt.id === 'blimp' ? 2.4 : 2.0;
    const c = tgt.id === 'blimp' ? this.world.blimpAhead(time) : tgt.box.getCenter(new THREE.Vector3());
    if (tgt.id !== 'blimp') { const sz = tgt.box.getSize(new THREE.Vector3()); c.y = Math.min(c.y, tgt.box.min.y + sz.y * 0.55); }
    const vel = aimAt(contact, { x: c.x, y: c.y, z: c.z }, time);
    const ts: number[] = [], ps: V3[] = [];
    const h = 1 / 120;
    for (let i = 0; i * h <= time + 1.2; i++) {
      const t = i * h;
      const tt = Math.min(t, time);
      const p = v3(contact.x + vel.x * tt, contact.y + vel.y * tt - 0.5 * G * tt * tt, contact.z + vel.z * tt);
      if (t > time) p.y = Math.max(0.04, c.y - (t - time) * 8);           // drops from what it hit
      ts.push(t); ps.push(p);
    }
    return { t: ts, p: ps, landT: -1, outcome: { kind: 'six', landT: time }, chase: this.cast.fielders.map(f => ({ to: { x: f.pos.x, y: 0, z: f.pos.z }, t: 0 })) };
  }

  private chaseStart(): void {
    const hp = this.hit!;
    this.cast.fielders.forEach((fv, i) => {
      const c = hp.chase[i];
      fv.mode = c && c.t > 0 ? 'run' : 'idle';
      fv.modeT = 0;
      (fv as unknown as { from: THREE.Vector3 }).from = fv.pos.clone();
    });
  }

  private updateChasers(dt: number): void {
    const hp = this.hit; if (!hp || this.phase === 'ready' || this.phase === 'runup') return;
    const o = hp.outcome;
    this.cast.fielders.forEach((fv, i) => {
      const c = hp.chase[i]; if (!c) return;
      const from = (fv as unknown as { from?: THREE.Vector3 }).from ?? fv.home;
      const p = fv.p;
      const isMain = (o.kind === 'caught' || o.kind === 'fielded') && o.by === i;
      if (fv.mode === 'run') {
        const k = c.t > 0.33 ? Math.max(0, Math.min(1, (this.hitT - 0.32) / Math.max(0.05, c.t - 0.32))) : 1;
        tmp2.copy(fv.pos);
        fv.pos.lerpVectors(from, tmp.set(c.to.x, 0, c.to.z), k);
        const moved = tmp2.distanceTo(fv.pos);
        if (isMain && o.kind === 'caught' && o.dive && k > 0.75) { fv.mode = 'dive'; fv.diveSide = Math.sign((c.to.x - from.x) || 1); fv.modeT = 0; }
        else {
          const dx = c.to.x - from.x, dz = c.to.z - from.z;
          if (k < 1) { faceDir(p.group, dx, dz); p.run(this.t + fv.seed, 1); p.play('run', fv.stride(moved, 3.0, 1.25)); }
          else if (!isMain) { faceDir(p.group, this.ball.position.x - fv.pos.x, this.ball.position.z - fv.pos.z); p.ready(this.t, fv.seed); }
          // the catcher gets set and leaps for it: the clip's hands meet the ball 1.1 s in
          if (isMain && o.kind === 'caught' && !o.dive) { const ct = 1.1 - (o.t - this.hitT); if (ct > 0.45) p.play('football_catch', ct); }
        }
      } else if (fv.mode === 'dive') {
        // 0.8.0: full-length dive, slide on along the grass, then pop back up and run off with the ball
        fv.modeT += dt;
        const m = fv.modeT;
        p.play('dive', 1.35 + m * 1.17);          // 0.9.0: the clip's launch, slide and roll back up
        if (m < 0.75) {
          p.dive(Math.min(1, m * 2.5), fv.diveSide);
          if (m > 0.3) {
            const sp = 3.2 * Math.max(0, 1 - (m - 0.3) / 0.45);
            tmp.set(c.to.x - from.x, 0, c.to.z - from.z);
            if (tmp.lengthSq() > 1e-4) fv.pos.addScaledVector(tmp.normalize(), sp * dt);
          }
        } else if (m < 1.15) {
          const u = (m - 0.75) / 0.4;
          p.dive(1 - u * u, fv.diveSide);
          p.pointArm(fv.diveSide > 0 ? 1 : 0, tmp.set(0, 1, 0));
        } else { fv.mode = 'catch'; fv.modeT = 0.5; }
      } else if (fv.mode === 'catch') {
        fv.modeT += dt;
        if (fv.modeT < 0.5) { p.rest(); p.pointArm(0, tmp.set(0.2, -0.3, -1)); p.pointArm(1, tmp.set(-0.2, -0.3, -1)); p.play('football_catch', 1.1 + fv.modeT); }
        else {
          celebrate(p, 'fielder', fv.modeT - 0.5, fv.pos, p.group.rotation.y);
          p.play(i % 2 ? 'jump' : 'cheer', fv.modeT - 0.5);
        }
      } else if (fv.mode === 'throw') {
        fv.modeT += dt;
        p.throwBall(Math.min(1, fv.modeT / 0.45));
        // 0.9.0: a real throw: wind-up held until it's time, the arm comes over at 0.3 s (the clip's release at 1.8 s)
        if (fv.modeT < 0.8) p.play('pitch_baseball', 0.9 + Math.min(fv.modeT, 0.6) * 3);
      } else if (fv.mode === 'despair') { fv.modeT += dt; p.despair(this.t); p.play('frustrated_01', fv.modeT); }
      p.group.position.copy(fv.pos);
    });
  }

  private updateHit(dt: number): void {
    const hp = this.hit!, o = hp.outcome;
    const prev = this.hitT;
    this.hitT += dt;
    const dur = hitDuration(hp);
    const sw = this.swing!;
    // ball in flight (until a fielder has it)
    if (!this.holder && !this.throwArc) {
      hitAt(hp, Math.min(this.hitT, dur), tmp as unknown as V3);
      this.ball.position.copy(tmp);
      this.ball.rotation.x += dt * 30;
      // a touch bigger in flight so it can be followed against the sky
      this.ball.scale.setScalar(1 + Math.min(1.2, this.ball.position.length() / 25));
      this.fx.feedTrail(this.ball.position);
      if (sw.shot === 'super' && (this.flameEvery -= dt) < 0) { this.flameEvery = 0.04; this.fx.flame(this.ball.position, tmp2.set(0, 0, 0), true); }
      if (hp.landT > 0 && prev < hp.landT && this.hitT >= hp.landT) { this.audio.play('bounce', 0.4); this.fx.dust(this.ball.position, 0.5); }
      // the blimp is a moving target
      const tb = this.world.targets.find(t => t.id === 'blimp');
      if (tb && !this.blimpHit && this.world.blimpPop <= 0 && tb.box.containsPoint(this.ball.position)) this.smash(tb, this.ball.position.clone());
      // into the trees: they shake and drop leaves
      if (this.ball.position.y > 2 && Math.hypot(this.ball.position.x, this.ball.position.z + 10) > 60) {
        const tree = this.world.scenery.hitTree(this.ball.position);
        if (tree) { this.fx.leaves(this.ball.position.clone()); this.audio.play('thud', 0.5, 1.4); }
      }
    }
    if (this.hitDone) { this.updateThrow(dt); return; }

    if (o.kind === 'six') {
      if (this.hitT < o.landT && this.hitT > 0.25) this.cast.gasp(0.5);
      if (!this.ducked && this.hitT > o.landT - 0.7) { this.ducked = true; this.world.crowdDuck(toV(hp.p[hp.p.length - 1]), this.t); }
      if (this.hitT >= o.landT) {
        this.hitDone = true;
        // did it end inside something?
        const end = toV(hp.p[hp.p.length - 1]);
        const tgt = this.superTarget ?? this.world.targets.find(t => t.id !== 'blimp' && t.box.containsPoint(end)) ?? null;
        if (tgt && !this.smashed.has(tgt) && !(tgt.id === 'blimp' && this.blimpHit)) this.smash(tgt, this.superTarget?.id === 'blimp' ? this.ball.position.clone() : end);
        this.score(6, 'SIX!', 'six', end);
        this.stats.sixes++;
        this.world.scenery.scatterBirds();
        this.world.scenery.fetch(end);
        if (!tgt && this.bigSix) {
          if (this.rand() < 0.5 && this.world.crowdCatchNear(end, this.t, 3)) { this.ui.bonus('WHAT A CATCH IN THE CROWD!'); this.audio.play('cheer', 0.9); }
          else { const cup = this.world.crowdSpill(end, this.t, 3); if (cup) { this.fx.splash(cup); this.ui.bonus('DRINK EVERYWHERE!'); this.audio.play('ooh', 0.9); this.audio.play('thud', 0.4, 1.6); } }
        } else if (!tgt && this.world.crowdCatch(end, this.t)) { this.ui.bonus('CAUGHT IN THE CROWD!'); this.audio.play('cheer', 0.8); }
        if (this.world.scenery.dark) this.fx.fireworks(end.clone().setY(0), sw.shot === 'super' ? 7 : 4);
        this.keepBest(hp, 6 + (tgt ? 3 : 0) + Math.hypot(end.x, end.z) / 30, sw.shot === 'super');
        this.tally.sixKinds.add(this.d!.kind);
        if (this.step > 0) this.tally.stepSix = true;
        if (sw.shot === 'scoop') this.tally.scoopBoundary = true;
        this.wind(1);
        this.audio.play('roar', 1);
        this.world.crowdMood = 2; this.world.crowdUntil = this.t + 3;
        this.fx.confetti(end.clone().setY(2), 40);
        this.umpSignal = 'six';
        this.bowlerMood = 'despair';
        this.rig.go(KEYS.raise, 0.35, 'ease', 0.3).then(KEYS.twirl, 0.22).then(KEYS.raise, 0.22, 'ease', 0.5).then(KEYS.stance, 0.5); this.rig.bounce = 1;
        this.stats.coins += 5;
        this.toAfter(sw.shot === 'super' ? 3.2 : 2.6);
      }
    } else if (o.kind === 'four') {
      if (this.hitT >= o.ropeT) {
        this.hitDone = true;
        hitAt(hp, o.ropeT, tmp2 as unknown as V3);
        this.score(4, 'FOUR!', 'four', tmp2);
        this.stats.fours++;
        this.world.scenery.fetch(tmp2.clone());
        this.keepBest(hp, 4, false);
        this.tally.fours++;
        if (sw.shot === 'scoop') this.tally.scoopBoundary = true;
        this.audio.play('cheer', 0.9); this.audio.play('applause', 0.6);
        this.world.crowdMood = 1; this.world.crowdUntil = this.t + 2.5;
        this.umpSignal = 'four';
        this.stats.coins += 2;
        this.cast.fielders.forEach(fv => { if (fv.mode === 'run') { fv.mode = 'idle'; } });
        this.toAfter(2.2);
      }
    } else if (o.kind === 'caught') {
      if (this.hitT >= o.t) {
        this.hitDone = true;
        const fv = this.cast.fielders[o.by];
        fv.mode = o.dive ? 'dive' : 'catch'; if (!o.dive) fv.modeT = 0;
        this.holder = fv;
        this.audio.play('glove', 0.9);
        this.out('CAUGHT!');
        this.world.crowdMood = 3; this.world.crowdUntil = this.t + 2;
      }
    } else {
      if (this.hitT >= o.t) {
        this.hitDone = true;
        const fv = this.cast.fielders[o.by];
        fv.mode = 'throw'; fv.modeT = 0;
        this.holder = fv;
        this.audio.play('glove', 0.5);
        // the throw comes in when the batters would just make their safe runs (later if they're lucky)
        const arrive = this.runLucky ? runTime(this.runSafe + 1) + 0.12 : runTime(this.runSafe) + 0.4;
        const dur = Math.max(0.5, tmp.set(o.at.x, 1, o.at.z).distanceTo(tmp2.set(0.5, 1, 6)) / 26);
        this.throwAt = Math.max(o.t + 0.3, arrive - dur);
        this.toAfter(99);
      }
    }
    if (this.hitT > dur + 2 && !this.hitDone) { this.hitDone = true; this.toAfter(1); }
    if (this.hitDone && o.kind !== 'fielded') { this.runOpen = false; this.ui.runPrompt(null); }
  }

  /** After a fielder has it: the throw back to the keeper. */
  private updateThrow(dt: number): void {
    const fv = this.holder;
    if (fv && !this.throwArc) {
      if (!this.cast.palmOf(fv.p, 1, tmp)) fv.hands(tmp);     // in the 3D character's throwing hand
      this.ball.position.copy(tmp);
      if (fv.mode === 'throw') fv.modeT = Math.min(fv.modeT, this.throwAt >= 0 && this.hitT < this.throwAt ? 0.05 : fv.modeT);   // wind up until it's time
      if (fv.mode === 'throw' && fv.modeT > 0.3 && (this.throwAt < 0 || this.hitT >= this.throwAt)) {
        this.throwArc = { from: this.ball.position.clone(), to: new THREE.Vector3(0.5, 1.0, 6.0), t: 0, dur: Math.max(0.5, this.ball.position.distanceTo(tmp2.set(0.5, 1, 6)) / 26) };
        this.holder = null;
        this.audio.play('whoosh', 0.3, 1.3);
      }
    }
    const a = this.throwArc;
    if (a) {
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      this.ball.position.lerpVectors(a.from, a.to, k);
      this.ball.position.y += Math.sin(Math.PI * k) * a.dur * 3;
      this.fx.feedTrail(null);
      if (k >= 1) { this.throwArc = null; this.ball.visible = false; this.keeperTake = 0; this.audio.play('glove', 0.6); this.resolveRuns(); }
    } else if (!fv) this.fx.feedTrail(null);
  }

  private updateAfter(dt: number): void {
    if (this.hit && this.phase !== 'over') { this.hitT += dt; this.updateThrow(dt); }
    if (this.hit && !this.holder && !this.throwArc && this.ball.visible && this.phaseT > 0.1) {
      // the ball sits where it stopped (or in the crowd)
      this.fx.feedTrail(null);
    }
    // the camera comes back to the batter once the ball is on its way back
    if ((this.camMode === 'follow' || this.camMode === 'six' || this.camMode === 'ballcam') && (this.phaseT > (this.camMode === 'ballcam' ? 2.4 : this.camMode === 'six' ? 1.8 : 1.4) || (this.throwArc && this.throwArc.t > 0.2))) { this.camMode = 'bat'; this.ui.sixcam(false); }
  }

  private toAfter(time: number): void {
    this.afterFor = time;
    this.checkMissions();
    this.updateScore();
    this.setPhase('after');
    if (this.mode === 'smash') this.afterFor = Math.min(time, 1.1);       // keep the balls coming
    if (this.rules.target > 0 && this.stats.runs >= this.rules.target) { this.afterFor = Math.min(time, 1.6); }
  }

  /** The two batters running between the wickets, as far as the runs called. */
  private updateRunners(dt: number): void {
    const ph = this.phase;
    if (!(this.runsCalled > 0 && (ph === 'hit' || ph === 'after'))) return;
    const ns = this.cast.nonStriker;
    const total = this.runsCalled * RUN_LEN;
    if (!this.runFrozen && this.hitT > 0.15 && this.runDist < total) this.runDist = Math.min(total, this.runDist + dt * RUN_SPEED);
    const dist = this.runDist;
    const legs = Math.min(this.runsCalled - 1, Math.floor(dist / RUN_LEN)), into = dist - legs * RUN_LEN;
    const dir = legs % 2 === 0 ? 1 : -1;       // the non-striker runs to the batter's end first (+z)
    const moving = dist < total && !this.runFrozen;
    if (ns) {
      const z0 = dir > 0 ? 0 : RUN_LEN;
      ns.group.position.set(this.cast.nonStrikerHome.x, 0, this.cast.nonStrikerHome.z + z0 + dir * into);
      if (moving) { faceDir(ns.group, 0, dir); ns.run(this.t, 1.2); ns.play('run', dist / 3.2 * 1.25); } else { ns.idle(this.t, 2); ns.play('idle', this.t + 1); }
    }
    // the hero runs the other way
    const r = this.rig.run;
    r.on = moving || (this.runFrozen && dist < total);
    if (r.on) { r.dir = dir > 0 ? -1 : 1; r.z = dir > 0 ? -into : -RUN_LEN + into; r.left = RUN_LEN - into; }
    else if (!this.ranDone && dist >= total) { this.ranDone = true; this.rig.place(); this.rig.go(KEYS.stance, 0.2); }
  }

  /** The throw is in: count the runs made, or someone is run out. */
  private resolveRuns(): void {
    if (!this.runOpen || this.runResolved) return;
    this.runResolved = true; this.runOpen = false;
    this.ui.runPrompt(null);
    this.input.enabled = false;
    const done = Math.min(this.runsCalled, Math.floor(this.runDist / RUN_LEN + 1e-6));
    const inProgress = this.runsCalled > 0 && this.runDist < this.runsCalled * RUN_LEN - 0.01;
    this.tally.bestRun = Math.max(this.tally.bestRun, done);
    if (inProgress) {
      this.runFrozen = true;
      this.breakBails();
      if (done > 0) { this.stats.runs += done; this.recordHeat(done); }
      this.out('RUN OUT!');
      return;
    }
    if (done > 0) {
      this.score(done, done === 1 ? '1 RUN' : `${done} RUNS`, 'runs');
      if (done > this.runSafe) this.ui.bonus('JUST MADE IT!');
      if (done >= 2) { this.world.crowdMood = 1; this.world.crowdUntil = this.t + 1.5; }
    } else { { this.stats.log.push('•'); if (this.mode === 'smash') this.mult = 1; } this.stamp('NO RUN', 'dot'); this.updateScore(); }
    this.toAfter(1.5);
  }

  /** Bails off at the batter's end (stumpings and run-outs). */
  private breakBails(): void {
    this.audio.play('stumps', 0.8);
    this.world.bails.forEach(m => this.stumpFly.push({ m, v: new THREE.Vector3((this.rand() - 0.5) * 3, 3 + this.rand() * 2, -1 - this.rand() * 2), spin: new THREE.Vector3(15, 0, 12) }));
  }

  private out(how: string): void {
    if (this.mode === 'smash') {
      // Target Smash: no wickets, but it costs time and the multiplier
      this.smashLeft = Math.max(0, this.smashLeft - SMASH_OUT_COST);
      this.mult = 1; this.combo = 0;
      this.stats.log.push('W');
      this.umpSignal = 'out'; this.bowlerMood = 'cheer';
      this.stamp(how, 'out');
      this.ui.bonus(`-${SMASH_OUT_COST} SECONDS!`);
      this.audio.play('groan', 0.6);
      this.rig.go(KEYS.slump, 0.6, 'ease');
      this.updateScore();
      this.toAfter(1.8);
      return;
    }
    if (this.save.lives > 0 && !this.lifeUsed && (this.mode === 'match' || this.mode === 'endless')) {
      // a second life from the shop: one dismissal a match doesn't count
      this.lifeUsed = true; this.save.lives--; storeSave(this.save);
      this.stats.log.push('•');
      this.stamp('SECOND LIFE!', 'super');
      this.ui.bonus(how === 'CAUGHT!' ? 'DROPPED IT! YOUR SECOND LIFE SAVED YOU' : `${how.replace('!', '')}... BUT YOUR SECOND LIFE SAVES YOU`);
      this.audio.play('ooh', 0.7); this.audio.play('coin', 0.6);
      if (this.holder && how === 'CAUGHT!') { this.holder.mode = 'despair'; this.holder.modeT = 0; }
      this.bowlerMood = 'despair';
      this.updateScore();
      this.toAfter(2.4);
      return;
    }
    this.stats.wkts++;
    this.tally.wkts = this.stats.wkts;
    if (this.angry > 0) { this.angry = 0; this.temper = 0; }    // a wicket cheers anyone up
    this.stats.log.push('W');
    this.combo = 0;
    this.umpSignal = 'out';
    this.bowlerMood = 'cheer';
    this.stamp(how, 'out');
    this.audio.play('groan', 0.7);
    this.audio.play('ooh', 0.4);
    this.rig.go(KEYS.slump, 0.6, 'ease');
    this.input.rumble(0.9, 0.3, 300);
    this.updateScore();
    this.toAfter(2.4);
  }

  private score(runs: number, label: string, kind: 'six' | 'four' | 'runs', at?: THREE.Vector3): void {
    // where it went: for runs, the furthest the ball got from the bat
    let p: { x: number; z: number } = at ?? this.ball.position;
    if (!at && this.hit) { let best = -1; for (const q of this.hit.p) { const d = q.x * q.x + q.z * q.z; if (d > best) { best = d; p = q; } } }
    this.stats.shots.push({ x: p.x, z: p.z, runs });
    if (this.mode === 'smash') {
      // points: runs times the multiplier, which builds with every boundary
      const pts = runs * this.mult;
      this.stats.runs += pts;
      this.stats.log.push(String(runs));
      if (runs >= 4) { this.mult = Math.min(5, this.mult + 1); this.ui.call(`x${this.mult} MULTIPLIER!`); } else this.mult = 1;
      this.recordHeat(runs);
      this.stamp(pts > runs ? `${label} x${pts / runs}` : label, kind);
      if (runs >= 4) this.audio.play('coin', 0.5);
      this.updateScore();
      return;
    }
    this.stats.runs += runs;
    this.stats.log.push(String(runs));
    this.recordHeat(runs);
    this.stamp(label, kind);
    if (runs >= 4) this.audio.play('coin', 0.5);
    this.updateScore();
  }

  private smash(t: Target, at: THREE.Vector3): void {
    if (this.smashed.has(t)) return;
    if (t.id === 'sightscreen') { this.smashed.add(t); this.audio.play('thud', 0.9); this.fx.dust(at, 1); return; }      // straight sixes land here: no bonus
    this.smashed.add(t);
    this.tally.smashed.add(t.id);
    this.wind(0.5);
    t.hits++;
    this.stats.smashes++;
    let bonus = t.id === 'blimp' ? 4 : 2;
    if (this.mode === 'smash') {
      // Target Smash: 10 points a target, 30 for the lit one, times the multiplier
      const isLit = t === this.lit;
      bonus = (isLit ? 30 : 10) * this.mult;
      this.mult = Math.min(5, this.mult + (isLit ? 2 : 1));
      if (isLit) { this.ui.call(`LIT TARGET! x${this.mult}`); this.beacon.visible = false; this.lit = null; }
    }
    this.stats.runs += bonus;
    this.stats.coins += 10;
    this.shake = 0.3;
    this.input.rumble(1, 0.8, 350);
    this.audio.play('coin', 0.7, 1.2);
    switch (t.id) {
      case 'blimp': this.blimpHit = true; this.world.blimpPop = 4.5; this.audio.play('pop', 1); this.fx.confetti(at, 120); this.fx.smoke(at); this.ui.bonus(`BLIMP POPPED! +${bonus} ${this.unit}`); break;
      case 'pavilion': this.audio.play('glass', 1); this.fx.shards(at, 34); this.ui.bonus(`PAVILION WINDOW! +${bonus} ${this.unit}`); break;
      case 'scoreboard': this.audio.play('thud', 1); this.audio.play('beep', 0.6); this.fx.shards(at, 14); this.fx.smoke(at); this.scramble = 2.2; this.ui.bonus(`SCOREBOARD SCRAMBLED! +${bonus} ${this.unit}`); break;
      case 'icevan': this.audio.play('thud', 1); this.audio.play('beep', 0.5, 0.7); this.fx.confetti(at, 40); this.carWobble = { obj: t.obj, t: 0 }; this.ui.bonus(`ICE-CREAM VAN! +${bonus} ${this.unit}`); break;
      case 'car': this.audio.play('glass', 0.7); this.audio.play('alarm', 0.6); this.fx.shards(at, 16); this.carWobble = { obj: t.obj, t: 0 }; this.ui.bonus(`CAR ALARM! +${bonus} ${this.unit}`); break;
      case 'marquee': this.audio.play('thud', 1); this.fx.smoke(at); this.fx.confetti(at, 30); this.tentWobble = 1.6; this.ui.bonus(`TEA TENT! +${bonus} ${this.unit}`); break;
      default: this.audio.play('thud', 1); this.ui.bonus(`SIGHT SCREEN! +${bonus} ${this.unit}`);
    }
    this.updateScore();
  }
  private get unit(): string { return this.mode === 'smash' ? 'POINTS' : 'RUNS'; }

  // ---------------------------------------------------------------- the best-shot replay

  private keepBest(hp: HitPlay, score: number, isSuper: boolean): void {
    if (!this.best || score > this.best.score) this.best = { hp, score, super: isSuper };
  }

  private startReplay(): void {
    const b = this.best!;
    this.replayDone = true;
    this.phase = 'replay'; this.phaseT = 0; this.replayT = 0;
    this.camMode = 'replay';
    this.ball.visible = true; this.ball.scale.setScalar(1.6);
    this.fx.clearTrail();
    this.fx.setTrail(b.super ? 'super' : 'perfect');
    this.ui.replay(true);
    this.rig.place(); this.rig.go(KEYS.followSlog, 0.01);
    // a side-on camera beside the middle of the ball's flight
    const end = b.hp.p[b.hp.p.length - 1];
    const dir = new THREE.Vector3(end.x, 0, end.z).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    this.replayCam.set(end.x * 0.35, 0, end.z * 0.35).addScaledVector(side, 26).setY(7);
    this.replaySide.copy(side);
    this.camPos.copy(this.replayCam);
    this.camLook.set(0, 1, -1.5);
    this.ui.drama('BEST SHOT REPLAY');
    this.input.enabled = true;
  }

  private updateReplay(dt: number, skip: boolean): void {
    const b = this.best!;
    const dur = Math.min(hitDuration(b.hp), (b.hp.landT > 0 ? b.hp.landT : hitDuration(b.hp)) + 0.6);
    this.replayT += dt * 0.7;
    hitAt(b.hp, Math.min(this.replayT, dur), tmp as unknown as V3);
    this.ball.position.copy(tmp);
    this.ball.rotation.x += dt * 20;
    this.fx.feedTrail(this.ball.position);
    if (b.super && (this.flameEvery -= dt) < 0) { this.flameEvery = 0.05; this.fx.flame(this.ball.position, tmp2.set(0, 0, 0), true); }
    if (this.replayT > dur + 0.8 || (skip && this.replayT > 0.3)) {
      this.ui.drama(null);
      this.ui.replay(false);
      this.input.enabled = false;
      this.phase = 'over';
      this.camMode = 'follow';
      this.ui.results(this.stats);
    }
  }

  // ---------------------------------------------------------------- moods, the field, missions, the shop

  /** The bowler gets wound up by sixes and smashes; two sixes' worth and they lose their temper for 4 balls. */
  private wind(k: number): void {
    if (this.angry > 0) return;
    this.temper += k;
    if (this.temper >= 2) {
      this.angry = 4; this.temper = 0;
      this.ui.bonus(MOOD[this.bowler.id][0]);
      this.audio.play('fire', 0.7);
      this.bowlerMood = 'despair';
    }
  }

  private recordHeat(runs: number): void {
    if (runs < 1) return;
    const i = sectorOf(this.lastAz);
    this.heat[i] += runs;
    if (this.lastAir) this.heatAir[i] += runs;
  }

  /** The bowler moves a fielder to where the batter keeps scoring. Returns true if someone moved. */
  private moveField(): boolean {
    if (this.ballNo < 2) return false;
    let hot = 0;
    for (let i = 1; i < 8; i++) if (this.heat[i] > this.heat[hot]) hot = i;
    if (this.heat[hot] < 4 || this.heat[hot] < this.covered[hot] + 4) return false;
    const angleOf = (f: { home: THREE.Vector3 }) => Math.atan2(f.home.x, -f.home.z) * 180 / Math.PI;
    // the fielder standing where nothing has gone, furthest round from the hot spot
    let pick = this.cast.fielders[0], best = -1e9;
    for (const f of this.cast.fielders) {
      const sec = sectorOf(angleOf(f));
      if (sec === hot) continue;
      let gap = Math.abs(sec - hot); gap = Math.min(gap, 8 - gap);
      const score = gap * 2 - this.heat[sec] * 3;
      if (score > best) { best = score; pick = f; }
    }
    const deep = this.heatAir[hot] * 2 >= this.heat[hot];
    const a = (-180 + hot * 45 + 22.5 + (this.rand() - 0.5) * 16) * Math.PI / 180;
    let d = deep ? 52 : 30;
    let x = Math.sin(a) * d, z = -Math.cos(a) * d;
    const dx = x - FIELD_CENTRE.x, dz = z - FIELD_CENTRE.z, dd = Math.hypot(dx, dz);
    if (dd > BOUNDARY_R - 4) { const k = (BOUNDARY_R - 4) / dd; x = FIELD_CENTRE.x + dx * k; z = FIELD_CENTRE.z + dz * k; d = Math.hypot(x, z); }
    pick.home.set(x, 0, z);
    this.covered[hot] = this.heat[hot];
    const who = this.bowler.name.split(' ')[1] ?? this.bowler.name;
    this.ui.call(`${who} MOVES A FIELDER TO ${deep ? 'DEEP ' : ''}${SECTOR_NAMES[hot]}`);
    this.audio.play('beep', 0.4);
    return true;
  }

  private setDrama(text: string | false): void {
    this.drama = !!text;
    this.ui.drama(text || null);
    if (text) this.audio.play('ooh', 0.6);
  }

  private checkMissions(): void {
    if (!this.stats || this.mode !== 'match') return;
    const list = MISSIONS[this.bowler.id];
    const had = this.save.stars[this.bowler.id] ?? [false, false, false];
    list.forEach((m, i) => {
      if (this.missionsDone[i] || (m.atEnd && this.phase !== 'over' && !this.tally.won)) return;
      if (!m.done(this.tally)) return;
      this.missionsDone[i] = true;
      const coins = had[i] ? MISSION_AGAIN : MISSION_FIRST;
      this.stats.coins += coins;
      this.ui.mission(`MISSION DONE: ${m.text.toUpperCase()} +${coins}`);
      this.audio.play('coin', 0.8, 1.4);
    });
  }

  /** Spend coins in the shop. Returns false if there aren't enough. */
  buy(id: string, price: number): boolean {
    if (this.save.coins < price) return false;
    this.save.coins -= price;
    if (id === 'life') this.save.lives++;
    else if (!this.save.owned.includes(id)) this.save.owned.push(id);
    storeSave(this.save);
    return true;
  }

  equip(kind: 'bat' | 'kit', id: string): void {
    if (kind === 'bat') this.save.bat = id; else this.save.kit = id;
    storeSave(this.save);
    this.applyLook();
  }

  private kitCache = new Map<string, THREE.Texture>();
  /** The bat's colour and the batter's kit (the navy helmet and trim, and for gold the whites too, recoloured). */
  applyLook(): void {
    const bat = batOf(this.save);
    const base = this.world.mat;
    if (bat.id === 'willow') this.rig.bat.material = base;
    else { const m = (base as THREE.MeshLambertMaterial).clone(); m.color.set(bat.colour); if (bat.flames) m.emissive = new THREE.Color(0x401000); this.rig.bat.material = m; }
    const p = this.rig.puppet;
    if (!p) return;
    const kit = kitOf(this.save);
    let tex: THREE.Texture | null = null;
    p.group.traverse(o => { const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined; if (m?.map && !tex) tex = (m.userData.orig as THREE.Texture) ?? m.map; });
    if (!tex) return;
    const orig = tex as THREE.Texture;
    const use = kit.trim === null && kit.whites === null ? orig : this.kitCache.get(kit.id) ?? recolour(orig, kit);
    if (use !== orig) this.kitCache.set(kit.id, use);
    p.group.traverse(o => { const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined; if (m?.map) { m.userData.orig = orig; m.map = use; m.needsUpdate = true; } });
  }

  /** Tests: hold the camera still at a chosen spot. */
  camOverride: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private scramble = 0;
  private carWobble: { obj: THREE.Object3D; t: number } | null = null;
  private tentWobble = 0;

  private updateScore(): void {
    const s = this.stats; if (!s) return;
    const R = this.rules;
    const left = isFinite(R.balls) ? R.balls - s.balls : 0;
    const need = Math.max(0, R.target - s.runs);
    if (R.target > 0) this.needText = need <= 0 ? 'TARGET REACHED!' : `NEED ${need} OFF ${left}`;
    else if (this.mode === 'endless') this.needText = `OVER ${Math.floor(s.balls / 6) + 1} · BEST ${Math.max(this.save.best.endless, s.runs)}`;
    else if (this.mode === 'smash') this.needText = `${Math.ceil(this.smashLeft)}s LEFT · x${this.mult}`;
    else this.needText = `${left} BALL${left === 1 ? '' : 'S'} LEFT`;
    this.world.score(s.runs, s.wkts, R.target > 0 ? R.target : s.runs, left, this.scramble);
    this.ui.hud(this);
  }

  // ---------------------------------------------------------------- the camera

  private render(dt: number): void {
    const ph = this.phase;
    this.cast.lookAt = (ph === 'ball' || ph === 'hit' || ph === 'after') && this.ball.visible ? this.ball.position : null;
    const cam = this.camera;
    const want = tmp, look = tmp2;
    if (this.camOverride) { cam.position.copy(this.camOverride.pos); cam.lookAt(this.camOverride.look); return; }
    if (this.camMode === 'menu') {
      // drift to and fro in front of the cast on the square, keeping them on the right of the screen (the title and
      // buttons sit on the left); in portrait they sit low in the middle instead
      const S = Cast.STAGE, a = Math.sin(this.realT * 0.11) * 0.55, portrait = cam.aspect < 1;
      const R = portrait ? 9.5 : 7.8;
      want.set(S.x + Math.sin(a) * R, 1.9 + Math.sin(this.realT * 0.23) * 0.25, S.z + Math.cos(a) * R);
      look.set(S.x, portrait ? 1.9 : 1.15, S.z);
      if (!portrait) look.addScaledVector(tmp3.set(Math.cos(a), 0, -Math.sin(a)), -1.9 * Math.min(1.6, cam.aspect / 1.78));
    } else if (this.camMode === 'intro') {
      const b = this.bowlerP?.group.position ?? new THREE.Vector3(0, 0, -26);
      if (this.phaseT < WALK_T) {
        // walk-out: low in front of the bowler, backing away as they come (0.11.0)
        this.pathAt(0, tmp3);
        const dx = -WALK_FROM[0], dz = -WALK_FROM[1], l = Math.hypot(dx, dz);
        want.set(b.x + dx / l * 3.6 + 0.9, 1.3, b.z + dz / l * 3.6);
        look.set(b.x, 1.15, b.z);
      } else {
        const a = 0.35 + (this.phaseT - WALK_T) * 0.22;
        want.set(b.x + Math.sin(a) * 3.8, 1.5, b.z + Math.cos(a) * 3.8);
        look.set(b.x, 1.15, b.z);
        // in landscape the name card sits on the left, so the bowler poses on the right of the picture
        if (cam.aspect > 1.25) { const vx = -Math.sin(a), vz = -Math.cos(a); look.x += vz * 1.25; look.z -= vx * 1.25; }
      }
    } else if (this.camMode === 'bat') {
      want.copy(BAT_CAM);
      look.copy(BAT_LOOK);
      // last-ball drama: the camera creeps in over the batter's shoulder during the run-up, back out for the ball
      if (this.drama && (this.phase === 'ready' || this.phase === 'runup')) {
        const k = this.phase === 'ready' ? Math.min(1, this.phaseT / this.readyFor) * 0.5 : (() => { const r = Math.min(1, this.phaseT / this.bowler.runUp); return r < 0.6 ? 0.5 + r / 0.6 * 0.5 : 1 - (r - 0.6) / 0.4; })();
        want.lerp(DRAMA_CAM, k); look.lerp(DRAMA_LOOK, k);
      }
      if (this.phase === 'ball' && this.f) look.x += Math.max(-0.6, Math.min(0.6, this.ball.position.x * 0.2));
    } else if (this.camMode === 'ballcam') {
      // 0.11.0 big-six ball-cam: right behind the ball, then round to the fan where it comes down
      const b = this.ball.position;
      tmp3.set(b.x, 0, b.z + 1).normalize();
      if (!this.hitDone || !this.fanAt) {
        want.set(b.x - tmp3.x * 3.2, b.y + 0.9, b.z - tmp3.z * 3.2);
        if (Math.hypot(b.x, b.z) < 4) want.lerp(BAT_CAM, 1 - Math.hypot(b.x, b.z) / 4);
        look.copy(b);
      } else {
        const f = this.fanAt;
        tmp3.set(f.x, 0, f.z + 10).normalize();          // outwards from the middle of the field
        want.set(f.x - tmp3.x * 4.6, f.y + 2.0, f.z - tmp3.z * 4.6);
        look.set(f.x, f.y + 1.0, f.z);
      }
    } else if (this.camMode === 'replay') {
      // ride alongside the ball, a little behind it, staying inside the rope
      const b = this.ball.position;
      want.copy(b).addScaledVector(this.replaySide, 13);
      want.y = Math.max(2.5, b.y * 0.7 + 1.5);
      want.lerp(this.replayCam, 0.25);
      const rx = want.x, rz = want.z + 10, rr = Math.hypot(rx, rz), lim = BOUNDARY_R - 8;
      if (rr > lim) { want.x = rx / rr * lim; want.z = rz / rr * lim - 10; }
      look.copy(b);
    } else if (this.camMode === 'six') {
      // six-cam: low and close behind the ball, riding with it into the crowd
      const b = this.ball.position;
      const dir = new THREE.Vector3(b.x, 0, b.z + 1).normalize();
      if (!isFinite(dir.x)) dir.set(0, 0, -1);
      const dist = Math.hypot(b.x, b.z);
      const back = Math.min(9, 4 + dist * 0.1);
      want.set(b.x - dir.x * back, Math.max(2.2, b.y * 0.75 + 1.2), b.z - dir.z * back);
      if (dist < 5) want.lerp(BAT_CAM, 1 - dist / 5);
      // stop inside the rope and watch it land in the crowd (never end up behind the sight screen or a stand)
      const rx = want.x, rz = want.z + 10, rr = Math.hypot(rx, rz), lim = BOUNDARY_R - 8;
      if (rr > lim) { want.x = rx / rr * lim; want.z = rz / rr * lim - 10; }
      look.copy(b);
    } else {
      // follow the ball from behind and above, pulling back as it climbs
      const b = this.ball.position;
      const dir = new THREE.Vector3(b.x, 0, b.z + 1).normalize();
      if (!isFinite(dir.x)) dir.set(0, 0, -1);
      const dist = Math.hypot(b.x, b.z);
      const back = Math.min(16, 6 + dist * 0.25);
      want.set(b.x - dir.x * back, Math.max(3, b.y * 0.6 + 3.5), b.z - dir.z * back);
      // never behind the batter's own camera spot by much
      if (dist < 6) want.lerp(BAT_CAM, 1 - dist / 6);
      look.copy(b);
    }
    if (this.menuSnap && this.camMode === 'menu') { this.menuSnap = false; this.camPos.copy(want); this.camLook.copy(look); }
    if (this.camSnapNext) { this.camSnapNext = false; this.camPos.copy(want); this.camLook.copy(look); }
    const snap = this.camMode === 'intro' && this.phaseT < WALK_T ? 9 : this.camMode === 'follow' ? 4.5 : this.camMode === 'six' ? 6 : this.camMode === 'ballcam' ? (this.hitDone ? 3 : 10) : this.camMode === 'bat' ? 5 : this.camMode === 'replay' ? 3 : 2.2;
    const k = dt > 0 ? 1 - Math.exp(-dt * snap) : 0;
    this.camPos.lerp(want, k);
    this.camLook.lerp(look, this.camMode === 'follow' || this.camMode === 'six' || this.camMode === 'replay' || (this.camMode === 'ballcam' && !this.hitDone) ? 1 - Math.exp(-dt * 9) : k);
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.5;
    }
    cam.lookAt(this.camLook);
    // the scoreboard scramble and the wobbles
    if (this.scramble > 0) { this.scramble = Math.max(0, this.scramble - dt); if (this.stats) this.world.score(this.stats.runs, this.stats.wkts, this.rules.target > 0 ? this.rules.target : this.stats.runs, isFinite(this.rules.balls) ? this.rules.balls - this.stats.balls : 0, this.scramble); }
    if (this.carWobble) { const c = this.carWobble; c.t += dt; c.obj.position.y = Math.max(0, Math.sin(c.t * 25) * 0.08 * Math.max(0, 1 - c.t / 1.5)); if (c.t > 1.5) this.carWobble = null; }
    if (this.tentWobble > 0) { this.tentWobble = Math.max(0, this.tentWobble - dt); this.world.marquee.scale.set(1 + Math.sin(this.tentWobble * 20) * 0.04 * this.tentWobble, 1 - Math.sin(this.tentWobble * 20) * 0.05 * this.tentWobble, 1); }
  }

  private portraits = new Map<string, string>();
  /** A head-and-shoulders picture of a bowler (or 'batter') on the menu stage, for the trading cards (0.7.0). */
  portrait(id: string): string | null {
    const hit = this.portraits.get(id);
    if (hit) return hit;
    const r = this.world.scenery.host.renderer;
    const p = id === 'batter' ? this.cast.nonStriker : this.cast.bowlers.get(id as 'ravi');
    if (!r || !p || this.phase !== 'menu') return null;
    this.cast.menuStage(this.realT);
    this.cast.sync();
    const S = 256, rt = new THREE.WebGLRenderTarget(S, S, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 400);
    const at = p.group.position, top = p.height;
    cam.position.set(at.x + 0.35, top * 0.9, at.z + 3.1);
    cam.lookAt(at.x, top * 0.78, at.z);
    const old = r.getRenderTarget();
    r.setRenderTarget(rt); r.render(this.world.scene, cam); r.setRenderTarget(old);
    const px = new Uint8Array(S * S * 4);
    r.readRenderTargetPixels(rt, 0, 0, S, S, px);
    rt.dispose();
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d')!, img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) img.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
    g.putImageData(img, 0, 0);
    const url = c.toDataURL('image/jpeg', 0.88);
    this.portraits.set(id, url);
    return url;
  }

  /** For the menu camera: snap straight to the batting view (used by ?autostart tests). */
  snapCamera(): void { this.camPos.copy(BAT_CAM); this.camLook.copy(BAT_LOOK); }
}

export { BOWLERS, BAT_SPOT };
export type { Sfx };
