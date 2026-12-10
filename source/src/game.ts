// The match: a bowler runs in, the ball flies, the player swings (or slogs), the fielders chase and the crowd
// reacts. One run chase per bowler: score the target before the balls or wickets run out.

import * as THREE from 'three';
import {
  type BowlerDef, BOWLERS, bowl, fly, at, type Delivery, type Flight, type ShotType, grade, type Grade, DOWNSWING,
  launch, play, type HitPlay, hitAt, hitDuration, aimAt, v3, type V3, CONTACT_Z, rng, G,
} from './sim/physics';
import type { World, Target } from './render/world';
import type { FX } from './render/fx';
import type { Audio, Sfx } from './audio/audio';
import type { Input } from './input';
import { BatterRig, KEYS, BAT_SPOT } from './render/batter';
import { Cast, faceDir, type FielderView } from './render/cast';
import type { Person } from './render/people';

export type Phase = 'menu' | 'intro' | 'ready' | 'runup' | 'ball' | 'hit' | 'after' | 'over';

export interface MatchStats {
  bowler: BowlerDef;
  runs: number; wkts: number; balls: number;
  fours: number; sixes: number; smashes: number; perfects: number; bestCombo: number; supers: number;
  coins: number; won: boolean;
  log: string[];
}

export interface UIHooks {
  hud(g: Game): void;
  stamp(text: string, kind: 'six' | 'four' | 'out' | 'runs' | 'smash' | 'super' | 'win' | 'dot'): void;
  timing(text: string, kind: 'perfect' | 'good' | 'edge' | 'miss'): void;
  call(text: string): void;
  intro(b: BowlerDef): void;
  results(s: MatchStats): void;
  bonus(text: string): void;
}

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const toV = (p: V3, out = new THREE.Vector3()) => out.set(p.x, p.y, p.z);

/** Camera spots. */
const BAT_CAM = new THREE.Vector3(0.45, 1.95, 2.7);
const BAT_LOOK = new THREE.Vector3(-0.15, 0.35, -12);

export const COMBO_MAX = 6;

export class Game {
  phase: Phase = 'menu';
  bowler: BowlerDef = BOWLERS[0];
  stats!: MatchStats;
  combo = 0;
  superReady = false;
  coinsTotal = 0;
  ease = 1;
  aidMarker = true;
  paused = false;
  timeScale = 1;
  private slowUntil = 0;
  private realT = 0;
  t = 0;                                   // game time (slowed in slow motion)
  phaseT = 0;
  ballNo = 0;
  needText = '';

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
  swing: { shot: ShotType; press: number; err: number; grade: Grade; aim: number } | null = null;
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
  private runsToRun = 0;
  private umpSignal: 'none' | 'out' | 'four' | 'six' = 'none';
  private keeperTake = -1;
  private bowled = false;
  private stumpFly: { m: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  private shake = 0;
  private camMode: 'menu' | 'intro' | 'bat' | 'follow' = 'menu';
  private camPos = new THREE.Vector3(30, 22, 30);
  private camLook = new THREE.Vector3(0, 0, -10);
  private followFrom = new THREE.Vector3();
  private bowlerStart = new THREE.Vector3();
  private bowlerAt = new THREE.Vector3();
  private bowlerMood: 'run' | 'idle' | 'cheer' | 'despair' = 'idle';
  private flameEvery = 0;
  private lifted = false;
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
    try { this.coinsTotal = Number(localStorage.getItem('sloggers.coins') || 0) || 0; } catch { /* private mode */ }
    this.toMenu();
  }

  // ---------------------------------------------------------------- flow

  toMenu(): void {
    this.phase = 'menu'; this.camMode = 'menu'; this.input.enabled = false; this.paused = false;
    this.bowlerP = this.cast.showBowler(null);
    this.ball.visible = false; this.ballShadow.visible = false;
    this.cast.reset(); this.rig.place(); this.rig.go(KEYS.stance, 0.3);
    this.world.resetStumps(); this.stumpFly.length = 0;
    this.world.score(0, 0, 0, 0);
    this.fx.clearTrail();
  }

  start(id: BowlerDef['id']): void {
    this.bowler = BOWLERS.find(b => b.id === id) ?? BOWLERS[0];
    this.stats = { bowler: this.bowler, runs: 0, wkts: 0, balls: 0, fours: 0, sixes: 0, smashes: 0, perfects: 0, bestCombo: 0, supers: 0, coins: 0, won: false, log: [] };
    this.combo = 0; this.superReady = false; this.ballNo = 0;
    this.bowlerP = this.cast.showBowler(this.bowler.id);
    this.cast.reset();
    this.world.resetStumps(); this.stumpFly.length = 0;
    this.world.blimpPop = 0;
    this.paused = false;
    this.setPhase('intro');
    this.camMode = 'intro';
    this.placeBowler(0);
    this.ui.intro(this.bowler);
    this.updateScore();
    this.audio.play('applause', 0.5);
  }

  private setPhase(p: Phase): void { this.phase = p; this.phaseT = 0; this.ui.hud(this); }

  private nextBall(): void {
    const s = this.stats;
    if (s.runs >= this.bowler.target) return this.finish(true);
    if (s.wkts >= this.bowler.wickets || s.balls >= this.bowler.balls) return this.finish(false);
    this.d = bowl(this.bowler.id, this.ballNo, this.rand, this.ease);
    this.f = fly(this.d);
    this.ballT = 0; this.swing = null; this.hit = null; this.hitT = 0; this.hitDone = false; this.resolved = false;
    this.throwArc = null; this.holder = null; this.smashed.clear(); this.blimpHit = false; this.superTarget = null;
    this.runsToRun = 0; this.umpSignal = 'none'; this.keeperTake = -1; this.bowled = false; this.lifted = false; this.ranDone = false;
    this.world.resetStumps(); this.stumpFly.length = 0;
    this.rig.place(); this.rig.go(KEYS.stance, 0.35); this.rig.bounce = 0;
    this.cast.reset(false);
    for (const f of this.cast.fielders) { f.mode = 'idle'; if (f.pos.distanceTo(f.home) > 14) f.pos.copy(f.home); }
    this.ball.visible = false; this.ballShadow.visible = false; this.ball.scale.setScalar(1);
    this.fx.clearTrail();
    (this.world.bounceMark.material as THREE.MeshBasicMaterial).opacity = 0;
    this.camMode = 'bat';
    this.placeBowler(0);
    this.bowlerMood = 'idle';
    this.input.enabled = true;
    this.setPhase('ready');
  }

  private finish(won: boolean): void {
    const s = this.stats;
    s.won = won;
    if (won) { s.coins += 25; this.audio.play('win', 0.8); this.audio.play('roar', 1); this.world.crowdMood = 2; this.world.crowdUntil = this.t + 6; this.fx.confetti(new THREE.Vector3(0, 2, -4), 140); this.rig.go(KEYS.raise, 0.3); this.rig.bounce = 1; this.ui.stamp('YOU WIN!', 'win'); }
    else { this.audio.play('lose', 0.7); this.audio.play('groan', 0.6); this.rig.go(KEYS.slump, 0.5); this.bowlerMood = 'cheer'; }
    this.coinsTotal += s.coins;
    try {
      localStorage.setItem('sloggers.coins', String(this.coinsTotal));
      if (won) { const b = JSON.parse(localStorage.getItem('sloggers.beaten') || '[]') as string[]; if (!b.includes(this.bowler.id)) { b.push(this.bowler.id); localStorage.setItem('sloggers.beaten', JSON.stringify(b)); } }
    } catch { /* private mode */ }
    this.input.enabled = false;
    this.setPhase('over');
    setTimeout(() => { if (this.phase === 'over') this.ui.results(s); }, won ? 2200 : 1600);
  }

  beaten(): string[] { try { return JSON.parse(localStorage.getItem('sloggers.beaten') || '[]'); } catch { return []; } }

  pause(on: boolean): void {
    if (this.phase === 'menu' || this.phase === 'over') return;
    this.paused = on;
    this.input.enabled = !on && this.phase !== 'intro';
  }

  // ---------------------------------------------------------------- the bowler

  private placeBowler(k: number): void {
    const b = this.bowlerP;
    if (!b) return;
    const rel = this.d?.release ?? v3(0.55, 2.2, -18.6);
    const runDist = 6 + this.bowler.runUp * 5.5;
    this.bowlerStart.set(rel.x + 0.25, 0, rel.z - 0.9 - runDist);
    this.bowlerAt.set(rel.x + 0.25, 0, rel.z - 0.9).lerp(this.bowlerStart, 1 - k);
    b.group.position.copy(this.bowlerAt);
    faceDir(b.group, 0, 1);
  }

  /** The bowler's run-up (k 0..1) and delivery stride; returns where the ball is in the hand. */
  private poseBowler(k: number, t: number): void {
    const b = this.bowlerP; if (!b) return;
    const stride = 0.78;                    // the last part of the run-up is the delivery stride
    if (k < stride) {
      this.placeBowler(k / stride);
      b.run(t, 1.1);
      if (this.bowler.id === 'nana') b.body.rotation.x = -0.05;
    } else {
      const s = (k - stride) / (1 - stride);
      this.placeBowler(1);
      b.group.position.z += s * 0.6;
      b.rest();
      b.root.position.y = b.hipJoint.y - Math.sin(s * Math.PI) * 0.08;
      // bowling arm: down, back, over the top, through
      const a = Math.PI * (0.2 + s * 1.25);
      b.pointArm(1, tmp.set(0.12, -Math.cos(a), Math.sin(a)));
      b.pointArm(0, tmp.set(-0.25, 0.6 - s * 1.2, -0.7));
      b.body.rotation.x = -0.15 + s * 0.45;
      b.legs[0]?.rotation.set(-0.7 + s * 0.4, 0, 0);
      b.legs[1]?.rotation.set(0.5 - s * 0.6, 0, 0);
    }
  }

  private handBall(): THREE.Vector3 {
    const b = this.bowlerP;
    if (!b || !b.arms[1]) return toV(this.d!.release);
    b.group.updateMatrixWorld(true);
    return b.arms[1].localToWorld(tmp2.copy(b.armRest[1]).multiplyScalar(b.armLen + 0.04));
  }

  // ---------------------------------------------------------------- every frame

  update(dtReal: number): void {
    dtReal = Math.min(dtReal, 1 / 20);
    this.realT += dtReal;
    if (this.paused) { this.render(0); return; }
    this.timeScale = this.realT < this.slowUntil ? 0.28 : Math.min(1, this.timeScale + dtReal * 3);
    const dt = dtReal * this.timeScale;
    this.t += dt; this.phaseT += dt;
    this.input.poll(performance.now());
    const press = this.input.take();
    const ph = this.phase;

    if (ph === 'intro') {
      this.poseBowlerIntro(this.t);
      if (this.phaseT > 2.9) this.nextBall();
    } else if (ph === 'ready') {
      this.bowlerP?.idle(this.t);
      if (this.phaseT > 0.75) { this.setPhase('runup'); this.bowlerMood = 'run'; }
    } else if (ph === 'runup') {
      const k = Math.min(1, this.phaseT / this.bowler.runUp);
      this.poseBowler(k, this.t);
      this.ball.visible = true;
      this.ball.position.copy(this.handBall());
      if (!this.lifted && this.phaseT > this.bowler.runUp * 0.55) { this.lifted = true; this.rig.go(KEYS.backlift, this.bowler.runUp * 0.45 + 0.1); }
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
    }
    if (ph !== 'runup' && ph !== 'intro') this.poseBowlerAfter(dt);

    // fielders, keeper, umpire, non-striker
    const crouch = ph === 'runup' || ph === 'ball';
    this.cast.updateFielders(this.t, dt, this.ball.visible ? this.ball.position : null, crouch);
    this.updateChasers(dt);
    const kMode = this.keeperTake >= 0 ? 'take' : ph === 'runup' || ph === 'ball' ? 'crouch' : (this.stats?.wkts && this.umpSignal === 'out' && ph === 'after') ? 'cheer' : 'stand';
    this.cast.updateKeeper(this.t, kMode as 'crouch' | 'stand' | 'take' | 'cheer', this.keeperTake >= 0 ? Math.min(1, this.keeperTake) : 0);
    if (this.keeperTake >= 0) this.keeperTake += dt * 3;
    this.cast.updateUmpire(this.t, this.umpSignal);
    this.cast.nonStriker?.idle(this.t, 2);
    this.updateNonStriker(dt);

    // the batter's eyes follow the ball
    if (this.ball.visible) this.rig.look.copy(this.ball.position);
    else this.rig.look.set(0.5, 1.6, -19);
    this.rig.update(dt);
    this.rig.setGlow(this.superReady ? 1 : 0);
    if (this.superReady && (ph === 'runup' || ph === 'ball' || ph === 'ready') && (this.flameEvery -= dt) < 0) { this.flameEvery = 0.07; this.fx.flame(this.rig.sweetSpot(tmp), new THREE.Vector3(), false); }

    // stumps flying after a bowled
    for (const s of this.stumpFly) {
      s.v.y -= G * dt;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.spin.x * dt; s.m.rotation.z += s.spin.z * dt;
      if (s.m.position.y < 0.02) { s.m.position.y = 0.02; s.v.multiplyScalar(0.3); s.spin.multiplyScalar(0.5); }
    }
    this.world.update(this.t, dt);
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

  private poseBowlerIntro(t: number): void {
    const b = this.bowlerP; if (!b) return;
    this.placeBowler(0.55);
    faceDir(b.group, 0, 1);
    // a show-off pose for each bowler
    if (this.bowler.id === 'ravi') { b.cheer(t * 0.6); b.pointArm(1, tmp.set(0.3, 1, -0.2)); }
    else if (this.bowler.id === 'tilly') { b.rest(); const w = t * 5; b.pointArm(1, tmp.set(Math.cos(w), 0.2 + Math.sin(w) * 0.3, -0.6)); b.pointArm(0, tmp.set(-0.4, -0.8, 0)); b.body.rotation.y = Math.sin(t * 2) * 0.3; }
    else { b.rest(); b.root.position.y = b.hipJoint.y - 0.02; b.pointArm(1, tmp.set(0.5, 0.5 + Math.sin(t * 6) * 0.3, -0.7)); b.pointArm(0, tmp.set(-0.3, -0.9, 0.2)); b.body.rotation.x = 0.15; }
  }

  private poseBowlerAfter(dt: number): void {
    const b = this.bowlerP; if (!b || this.phase === 'menu') return;
    if (this.phase === 'ball' || this.phase === 'hit' || this.phase === 'after' || this.phase === 'over') {
      // follow-through: a few steps on, then react
      if (this.bowlerMood === 'run') {
        b.group.position.z += dt * 4;
        b.run(this.t, 0.7);
        if (b.group.position.z > this.bowlerAt.z + 3.2) this.bowlerMood = 'idle';
      } else if (this.bowlerMood === 'cheer') b.cheer(this.t);
      else if (this.bowlerMood === 'despair') b.despair(this.t);
      else b.idle(this.t);
    }
  }

  private release(): void {
    const d = this.d!;
    this.setPhase('ball');
    this.ballT = 0;
    this.audio.play('release', 0.6);
    if (d.call) { this.ui.call(d.call); this.audio.play(d.fire ? 'fire' : 'whoosh', 0.7); }
    if (this.aidMarker) { this.world.bounceMark.position.set(d.bounce.x, 0.025, d.bounce.z); (this.world.bounceMark.material as THREE.MeshBasicMaterial).opacity = 0.9; }
    this.stats.balls++;
    this.ballNo++;
    this.updateScore();
  }

  private updateDelivery(dt: number, press: { swing: boolean; slog: boolean }): void {
    const f = this.f!, d = this.d!;
    const prevT = this.ballT;
    // a swing (one per ball)
    if (!this.swing && (press.swing || press.slog) && this.ballT < f.stumpsT) {
      const shot: ShotType = this.superReady ? 'super' : press.slog ? 'slog' : 'drive';
      const err = this.ballT + DOWNSWING - f.contactT;
      const g = grade(err, shot);
      const aim = this.input.aim();
      this.swing = { shot, press: this.ballT, err, grade: g, aim };
      this.audio.play('whoosh', 0.5, shot === 'drive' ? 1.1 : 0.85);
      if (g !== 'miss' && this.ballT < f.contactT) {
        this.rig.swing(toV(f.contact), shot, aim, f.contactT - this.ballT);
      } else {
        this.rig.swing(new THREE.Vector3(0.02, 0.45, CONTACT_Z), shot, aim, DOWNSWING);
        this.ui.timing(err < 0 ? 'TOO EARLY' : 'TOO LATE', 'miss');
        if (shot === 'super') { this.superReady = false; }
        this.breakCombo();
      }
    }
    this.ballT += dt;
    // ball position
    at(f, Math.min(this.ballT, f.t[f.t.length - 1]), tmp as unknown as V3);
    this.ball.position.copy(tmp);
    this.ball.rotation.x += dt * 40;
    if (d.fire && (this.flameEvery -= dt) < 0) { this.flameEvery = 0.025; this.fx.flame(this.ball.position, tmp2.set(0, 0, 30), true); }
    if (d.fire) this.fx.feedTrail(this.ball.position);
    if (prevT < f.bounceT && this.ballT >= f.bounceT) { this.audio.play('bounce', 0.5); this.fx.dust(this.ball.position, 0.6); }

    // the bat meets the ball
    if (this.swing && this.swing.grade !== 'miss' && this.ballT >= f.contactT && !this.hit) return this.doHit();
    // through to the stumps or the keeper
    if (this.ballT >= f.stumpsT && !this.resolved) {
      this.resolved = true;
      if (f.onStumps) {
        this.bowled = true;
        this.audio.play('stumps', 1);
        this.fx.splinters(new THREE.Vector3(0, 0.5, 0));
        this.world.stumps.forEach((m, i) => this.stumpFly.push({ m, v: new THREE.Vector3((i - 1) * 1.5 + (this.rand() - 0.5), 2 + this.rand() * 2, 3 + this.rand() * 3), spin: new THREE.Vector3(4 + this.rand() * 6, 0, (this.rand() - 0.5) * 8) }));
        this.world.bails.forEach(m => this.stumpFly.push({ m, v: new THREE.Vector3((this.rand() - 0.5) * 3, 4 + this.rand() * 3, 2 + this.rand() * 2), spin: new THREE.Vector3(15, 0, 12) }));
        this.ball.visible = false;
        this.out('BOWLED!');
      } else {
        this.keeperTake = 0;
        this.audio.play('glove', 0.8);
        this.ball.visible = false;
        if (!this.swing) this.ui.timing('LEFT IT', 'miss');
        this.stats.log.push('•');
        this.ui.stamp('DOT BALL', 'dot');
        this.updateScore();
        this.toAfter(1.2);
      }
      this.fx.clearTrail();
      return;
    }
  }

  private breakCombo(): void { this.combo = 0; this.ui.hud(this); }

  private doHit(): void {
    const sw = this.swing!, f = this.f!;
    const contact = f.contact;
    const fielders = this.cast.fieldData();
    let hp: HitPlay;
    if (sw.shot === 'super') {
      hp = this.superShot(contact, sw.aim);
      this.superReady = false; this.combo = 0; this.stats.supers++;
      this.slowUntil = this.realT + 0.9;
      this.audio.play('super', 0.9); this.audio.play('batBig', 1);
      this.ui.stamp('SUPER SHOT!', 'super');
      this.input.rumble(1, 1, 400);
      this.shake = 0.35;
    } else {
      const l = launch(sw.shot, sw.grade, sw.aim, sw.err, contact, this.rand, fielders);
      const boxes = this.world.targets.filter(t => t.id !== 'blimp').map(t => t.box);
      hp = play(l, fielders, p => boxes.some(b => b.containsPoint(tmp2.set(p.x, p.y, p.z))), this.rand);
      const g = sw.grade;
      if (g === 'perfect') {
        this.combo += 2; this.stats.perfects++;
        this.slowUntil = this.realT + 0.4;
        this.audio.play(sw.shot === 'slog' ? 'batBig' : 'bat', 1);
        this.input.rumble(0.8, 0.6, 180); this.shake = 0.15;
      } else if (g === 'good') {
        this.combo += 1;
        this.audio.play('bat', 0.85); this.input.rumble(0.4, 0.4, 120);
      } else {
        this.combo = 0;
        this.audio.play('edge', 0.9); this.input.rumble(0.2, 0.5, 90);
      }
      this.ui.timing(g === 'perfect' ? 'PERFECT!' : g === 'good' ? 'GOOD' : 'EDGED!', g === 'perfect' ? 'perfect' : g === 'good' ? 'good' : 'edge');
      this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
      if (this.combo >= COMBO_MAX) { this.combo = COMBO_MAX; this.superReady = true; this.ui.bonus('SUPER SHOT READY! NEXT SWING IS ON FIRE'); this.audio.play('fire', 0.6); }
    }
    this.fx.hitStars(toV(contact), sw.grade === 'perfect' || sw.shot === 'super' ? 1 : sw.grade === 'good' ? 0.6 : 0.25);
    this.hit = hp;
    this.hitT = 0;
    this.fx.clearTrail();
    this.fx.trailColour.set(sw.shot === 'super' ? 0xff8a1a : 0xffd27a);
    this.followFrom.copy(this.camPos);
    this.camMode = 'follow';
    this.input.enabled = false;
    // the batters set off if it isn't going to the rope
    const o = hp.outcome;
    if (o.kind === 'fielded' && o.runs > 0) this.runsToRun = o.runs;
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
        fv.pos.lerpVectors(from, tmp.set(c.to.x, 0, c.to.z), k);
        if (isMain && o.kind === 'caught' && o.dive && k > 0.75) { fv.mode = 'dive'; fv.diveSide = Math.sign((c.to.x - from.x) || 1); fv.modeT = 0; }
        else {
          const dx = c.to.x - from.x, dz = c.to.z - from.z;
          if (k < 1) { faceDir(p.group, dx, dz); p.run(this.t + fv.seed, 1); }
          else if (!isMain) { faceDir(p.group, this.ball.position.x - fv.pos.x, this.ball.position.z - fv.pos.z); p.ready(this.t, fv.seed); }
        }
      } else if (fv.mode === 'dive') {
        fv.modeT += dt;
        p.dive(Math.min(1, fv.modeT * 2.5), fv.diveSide);
      } else if (fv.mode === 'catch') {
        fv.modeT += dt;
        if (fv.modeT < 0.5) { p.rest(); p.pointArm(0, tmp.set(0.2, -0.3, -1)); p.pointArm(1, tmp.set(-0.2, -0.3, -1)); }
        else p.cheer(this.t);
      } else if (fv.mode === 'throw') {
        fv.modeT += dt;
        p.throwBall(Math.min(1, fv.modeT / 0.45));
      } else if (fv.mode === 'despair') p.despair(this.t);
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
    }
    if (this.hitDone) { this.updateThrow(dt); return; }

    if (o.kind === 'six') {
      if (this.hitT >= o.landT) {
        this.hitDone = true;
        // did it end inside something?
        const end = toV(hp.p[hp.p.length - 1]);
        const tgt = this.superTarget ?? this.world.targets.find(t => t.id !== 'blimp' && t.box.containsPoint(end)) ?? null;
        if (tgt && !this.smashed.has(tgt) && !(tgt.id === 'blimp' && this.blimpHit)) this.smash(tgt, this.superTarget?.id === 'blimp' ? this.ball.position.clone() : end);
        this.score(6, 'SIX!', 'six');
        this.stats.sixes++;
        this.audio.play('roar', 1);
        this.world.crowdMood = 2; this.world.crowdUntil = this.t + 3;
        this.fx.confetti(end.clone().setY(2), 40);
        this.umpSignal = 'six';
        this.bowlerMood = 'despair';
        this.rig.go(KEYS.raise, 0.35, 'ease', 0.8).then(KEYS.stance, 0.5); this.rig.bounce = 1;
        this.stats.coins += 5;
        this.toAfter(sw.shot === 'super' ? 3.2 : 2.6);
      }
    } else if (o.kind === 'four') {
      if (this.hitT >= o.ropeT) {
        this.hitDone = true;
        this.score(4, 'FOUR!', 'four');
        this.stats.fours++;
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
        if (o.runs > 0) this.score(o.runs, o.runs === 1 ? '1 RUN' : `${o.runs} RUNS`, 'runs');
        else { this.stats.log.push('•'); this.ui.stamp('NO RUN', 'dot'); this.updateScore(); }
        if (o.runs >= 2) { this.world.crowdMood = 1; this.world.crowdUntil = this.t + 1.5; }
        this.toAfter(Math.max(1.8, this.runsToRun * 1.9));
      }
    }
    if (this.hitT > dur + 2 && !this.hitDone) { this.hitDone = true; this.toAfter(1); }
  }

  /** After a fielder has it: the throw back to the keeper. */
  private updateThrow(dt: number): void {
    const fv = this.holder;
    if (fv && !this.throwArc) {
      this.ball.position.copy(fv.hands(tmp));
      if (fv.mode === 'throw' && fv.modeT > 0.3) {
        this.throwArc = { from: this.ball.position.clone(), to: new THREE.Vector3(0.5, 1.0, 6.0), t: 0, dur: Math.max(0.5, this.ball.position.length() / 26) };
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
      if (k >= 1) { this.throwArc = null; this.ball.visible = false; this.keeperTake = 0; this.audio.play('glove', 0.6); }
    } else if (!fv) this.fx.feedTrail(null);
  }

  private updateAfter(dt: number): void {
    if (this.hit && this.phase !== 'over') { this.hitT += dt; this.updateThrow(dt); }
    if (this.hit && !this.holder && !this.throwArc && this.ball.visible && this.phaseT > 0.1) {
      // the ball sits where it stopped (or in the crowd)
      this.fx.feedTrail(null);
    }
    // the camera comes back to the batter once the ball is on its way back
    if (this.camMode === 'follow' && (this.phaseT > 1.4 || (this.throwArc && this.throwArc.t > 0.2))) this.camMode = 'bat';
  }

  private toAfter(time: number): void {
    this.afterFor = time;
    this.updateScore();
    this.setPhase('after');
    if (this.stats.runs >= this.bowler.target) { this.afterFor = Math.min(time, 1.6); }
  }

  private updateNonStriker(dt: number): void {
    const ns = this.cast.nonStriker; if (!ns) return;
    if (this.runsToRun > 0 && (this.phase === 'hit' || this.phase === 'after')) {
      const runT = Math.max(0, (this.phase === 'hit' ? this.hitT : this.hitT) - 0.15);
      const len = 17.7, speed = 8.5;
      const total = this.runsToRun * len;
      const dist = Math.min(total, runT * speed);
      const legs = Math.floor(dist / len), into = dist - legs * len;
      const dir = legs % 2 === 0 ? 1 : -1;       // non-striker runs to the batter's end first (+z)
      const z0 = dir > 0 ? 0 : len;
      ns.group.position.set(this.cast.nonStrikerHome.x, 0, this.cast.nonStrikerHome.z + (dist >= total ? (this.runsToRun % 2 ? len : 0) : z0 + dir * into));
      if (dist < total) { faceDir(ns.group, 0, dir); ns.run(this.t, 1.2); }
      // the hero runs the other way
      const r = this.rig.run;
      r.on = dist < total;
      if (r.on) { r.dir = dir > 0 ? -1 : 1; r.z = dir > 0 ? -into : -len + into; }
      else if (!this.ranDone) { this.ranDone = true; this.rig.place(); this.rig.go(KEYS.stance, 0.2); }
      void dt;
    }
  }

  private out(how: string): void {
    this.stats.wkts++;
    this.stats.log.push('W');
    this.combo = 0;
    this.umpSignal = 'out';
    this.bowlerMood = 'cheer';
    this.ui.stamp(how, 'out');
    this.audio.play('groan', 0.7);
    this.audio.play('ooh', 0.4);
    this.rig.go(KEYS.slump, 0.6, 'ease');
    this.input.rumble(0.9, 0.3, 300);
    this.updateScore();
    this.toAfter(2.4);
  }

  private score(runs: number, label: string, kind: 'six' | 'four' | 'runs'): void {
    this.stats.runs += runs;
    this.stats.log.push(String(runs));
    this.ui.stamp(label, kind);
    if (runs >= 4) this.audio.play('coin', 0.5);
    this.updateScore();
  }

  private smash(t: Target, at: THREE.Vector3): void {
    if (this.smashed.has(t)) return;
    if (t.id === 'sightscreen') { this.smashed.add(t); this.audio.play('thud', 0.9); this.fx.dust(at, 1); return; }      // straight sixes land here: no bonus
    this.smashed.add(t);
    t.hits++;
    this.stats.smashes++;
    const bonus = t.id === 'blimp' ? 4 : 2;
    this.stats.runs += bonus;
    this.stats.coins += 10;
    this.shake = 0.3;
    this.input.rumble(1, 0.8, 350);
    this.audio.play('coin', 0.7, 1.2);
    switch (t.id) {
      case 'blimp': this.blimpHit = true; this.world.blimpPop = 4.5; this.audio.play('pop', 1); this.fx.confetti(at, 120); this.fx.smoke(at); this.ui.bonus(`BLIMP POPPED! +${bonus} RUNS`); break;
      case 'pavilion': this.audio.play('glass', 1); this.fx.shards(at, 34); this.ui.bonus(`PAVILION WINDOW! +${bonus} RUNS`); break;
      case 'scoreboard': this.audio.play('thud', 1); this.audio.play('beep', 0.6); this.fx.shards(at, 14); this.fx.smoke(at); this.scramble = 2.2; this.ui.bonus(`SCOREBOARD SCRAMBLED! +${bonus} RUNS`); break;
      case 'car': this.audio.play('glass', 0.7); this.audio.play('alarm', 0.6); this.fx.shards(at, 16); this.carWobble = { obj: t.obj, t: 0 }; this.ui.bonus(`CAR ALARM! +${bonus} RUNS`); break;
      case 'marquee': this.audio.play('thud', 1); this.fx.smoke(at); this.fx.confetti(at, 30); this.tentWobble = 1.6; this.ui.bonus(`TEA TENT! +${bonus} RUNS`); break;
      default: this.audio.play('thud', 1); this.ui.bonus(`SIGHT SCREEN! +${bonus} RUNS`);
    }
    this.updateScore();
  }
  /** Tests: hold the camera still at a chosen spot. */
  camOverride: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private scramble = 0;
  private carWobble: { obj: THREE.Object3D; t: number } | null = null;
  private tentWobble = 0;

  private updateScore(): void {
    const s = this.stats; if (!s) return;
    const left = this.bowler.balls - s.balls;
    const need = Math.max(0, this.bowler.target - s.runs);
    this.needText = need <= 0 ? 'TARGET REACHED!' : `NEED ${need} OFF ${left}`;
    this.world.score(s.runs, s.wkts, this.bowler.target, left, this.scramble);
    this.ui.hud(this);
  }

  // ---------------------------------------------------------------- the camera

  private render(dt: number): void {
    const cam = this.camera;
    const want = tmp, look = tmp2;
    if (this.camOverride) { cam.position.copy(this.camOverride.pos); cam.lookAt(this.camOverride.look); return; }
    if (this.camMode === 'menu') {
      const a = this.realT * 0.06;
      want.set(Math.sin(a) * 38, 16 + Math.sin(this.realT * 0.2) * 2, -10 + Math.cos(a) * 38);
      look.set(0, 1, -10);
    } else if (this.camMode === 'intro') {
      const b = this.bowlerP?.group.position ?? new THREE.Vector3(0, 0, -26);
      const a = 0.6 + this.phaseT * 0.25;
      want.set(b.x + Math.sin(a) * 4.2, 1.6, b.z + Math.cos(a) * 4.2);
      look.set(b.x, 1.1, b.z);
    } else if (this.camMode === 'bat') {
      want.copy(BAT_CAM);
      look.copy(BAT_LOOK);
      if (this.phase === 'ball' && this.f) look.x += Math.max(-0.6, Math.min(0.6, this.ball.position.x * 0.2));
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
    const snap = this.camMode === 'follow' ? 4.5 : this.camMode === 'bat' ? 5 : 2.2;
    const k = dt > 0 ? 1 - Math.exp(-dt * snap) : 0;
    this.camPos.lerp(want, k);
    this.camLook.lerp(look, this.camMode === 'follow' ? 1 - Math.exp(-dt * 9) : k);
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.5;
    }
    cam.lookAt(this.camLook);
    // the scoreboard scramble and the wobbles
    if (this.scramble > 0) { this.scramble = Math.max(0, this.scramble - dt); if (this.stats) this.world.score(this.stats.runs, this.stats.wkts, this.bowler.target, this.bowler.balls - this.stats.balls, this.scramble); }
    if (this.carWobble) { const c = this.carWobble; c.t += dt; c.obj.position.y = Math.max(0, Math.sin(c.t * 25) * 0.08 * Math.max(0, 1 - c.t / 1.5)); if (c.t > 1.5) this.carWobble = null; }
    if (this.tentWobble > 0) { this.tentWobble = Math.max(0, this.tentWobble - dt); this.world.marquee.scale.set(1 + Math.sin(this.tentWobble * 20) * 0.04 * this.tentWobble, 1 - Math.sin(this.tentWobble * 20) * 0.05 * this.tentWobble, 1); }
  }

  /** For the menu camera: snap straight to the batting view (used by ?autostart tests). */
  snapCamera(): void { this.camPos.copy(BAT_CAM); this.camLook.copy(BAT_LOOK); }
}

export { BOWLERS, BAT_SPOT };
export type { Sfx };
