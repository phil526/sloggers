// The cricket itself, with no drawing: deliveries, the shot off the bat, fielders, runs and dismissals.
// Everything here is plain numbers so the tests can run it without a browser.
//
// The ground (metres, y up): the batter's stumps at z = 0, the bowler's stumps at z = -20.12, so the ball comes
// towards +z. Screen right (as the camera sees it, behind the batter) is +x: that is the off side for our
// right-handed batter, the leg side is -x.

export interface V3 { x: number; y: number; z: number }
export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });

export const G = 9.81;
export const STUMPS_Z = 0;
export const CREASE_Z = -1.22;           // popping crease
export const CONTACT_Z = -1.75;          // where the bat meets the ball
export const STUMP_HALF = 0.115;         // half the width of the stumps, ball included
export const STUMP_TOP = 0.74;
export const FIELD_CENTRE = v3(0, 0, -10);
export const BOUNDARY_R = 56;
/** where a bowler may let go, across the pitch (x): just to the off side of the far stumps, over the wicket */
export const REL_X: Record<string, [number, number]> = { ravi: [0.8, 1.05], tilly: [0.65, 0.9], nana: [0.55, 0.8] };

// ---------------------------------------------------------------- random numbers that repeat for a seed
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- deliveries

export type DeliveryKind = 'normal' | 'bouncer' | 'yorker' | 'fireball' | 'spin' | 'drifter' | 'moon' | 'wobble' | 'sneaky';

export interface Delivery {
  kind: DeliveryKind;
  /** Shown to the player when the ball is let go ("FIREBALL!"); empty for an ordinary ball. */
  call: string;
  speed: number;           // m/s along the ground to the bounce
  release: V3;
  bounce: V3;              // where it pitches
  swing: number;           // sideways pull in the air, m/s² (spinners' drift)
  turn: number;            // sideways kick off the pitch, m/s
  bounceKeep: number;      // how much of the downward speed comes back up
  wobble: number;          // a zig-zag in the air (Nana's wobble ball), metres
  fire: boolean;           // drawn on fire
}

/** Where the ball is at each moment, from release until it passes the stumps. */
export interface Flight {
  t: number[]; p: V3[];
  /** Time and place it pitches. */
  bounceT: number;
  /** When it reaches the bat (crosses CONTACT_Z), and where it is then. */
  contactT: number; contact: V3;
  /** Would it hit the stumps if missed? */
  onStumps: boolean;
  /** Time it reaches the stumps' line (or the keeper). */
  stumpsT: number; atStumps: V3;
}

const DT = 1 / 240;

export function fly(d: Delivery): Flight {
  const R = d.release, B = d.bounce;
  const dist = Math.hypot(B.x - R.x, B.z - R.z);
  const t1 = dist / d.speed;
  const vx0 = (B.x - R.x - 0.5 * d.swing * t1 * t1) / t1;
  const vz0 = (B.z - R.z) / t1;
  const vy0 = (B.y - R.y + 0.5 * G * t1 * t1) / t1;
  const f: Flight = { t: [], p: [], bounceT: t1, contactT: -1, contact: v3(), onStumps: false, stumpsT: -1, atStumps: v3() };
  let x = R.x, y = R.y, z = R.z, vx = vx0, vy = vy0, vz = vz0, t = 0, bounced = false;
  let prev = v3(x, y, z);
  for (let i = 0; i < 4000; i++) {
    const wob = d.wobble && !bounced ? d.wobble * Math.sin(t * 13) * Math.min(1, t * 2) : 0;
    const p = v3(x + wob, y, z);
    f.t.push(t); f.p.push(p);
    if (f.contactT < 0 && prev.z < CONTACT_Z && p.z >= CONTACT_Z) {
      const k = (CONTACT_Z - prev.z) / (p.z - prev.z);
      f.contactT = t - DT + k * DT; f.contact = lerp3(prev, p, k);
    }
    if (f.stumpsT < 0 && prev.z < STUMPS_Z && p.z >= STUMPS_Z) {
      const k = (STUMPS_Z - prev.z) / (p.z - prev.z);
      f.stumpsT = t - DT + k * DT; f.atStumps = lerp3(prev, p, k);
      f.onStumps = Math.abs(f.atStumps.x) < STUMP_HALF && f.atStumps.y < STUMP_TOP && f.atStumps.y > -0.1;
    }
    if (z > 3.2) break;
    prev = p;
    // step
    if (!bounced) {
      vx += d.swing * DT;
      vy -= G * DT;
      x += vx * DT; y += vy * DT; z += vz * DT;
      if (t + DT >= t1) {
        // land exactly on the bounce spot, then come up off it
        x = B.x; y = B.y; z = B.z; bounced = true;
        vy = -vy * d.bounceKeep; vx = vx * 0.85 + d.turn; vz *= 0.9;
      }
    } else {
      vy -= G * DT;
      x += vx * DT; y += vy * DT; z += vz * DT;
      if (y < 0.036) { y = 0.036; vy = Math.abs(vy) * 0.5; }
    }
    t += DT;
  }
  return f;
}

export function at(f: Flight, t: number, out: V3 = v3()): V3 {
  if (t <= 0) return Object.assign(out, f.p[0]);
  const i = Math.min(f.p.length - 2, Math.floor(t / DT));
  const k = Math.min(1, (t - f.t[i]) / DT);
  const a = f.p[i], b = f.p[i + 1];
  out.x = a.x + (b.x - a.x) * k; out.y = a.y + (b.y - a.y) * k; out.z = a.z + (b.z - a.z) * k;
  return out;
}

/** When and where the ball crosses the line z (footwork moves the batter's hitting point). */
export function crossAt(f: Flight, z: number): { t: number; p: V3 } | null {
  for (let i = 1; i < f.p.length; i++) {
    const a = f.p[i - 1], b = f.p[i];
    if (a.z < z && b.z >= z) { const k = (z - a.z) / (b.z - a.z); return { t: f.t[i - 1] + k * (f.t[i] - f.t[i - 1]), p: lerp3(a, b, k) }; }
  }
  return null;
}

function lerp3(a: V3, b: V3, k: number): V3 { return v3(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k); }

// ---------------------------------------------------------------- the three bowlers

export interface BowlerDef {
  id: 'ravi' | 'tilly' | 'nana';
  name: string;
  title: string;
  trick: string;
  target: number;          // runs to chase
  balls: number;
  wickets: number;
  runUp: number;           // seconds of run-up
  boss?: boolean;
}

export const BOWLERS: BowlerDef[] = [
  { id: 'ravi', name: 'ROCKET RAVI', title: 'Fast bowler', trick: 'Every third ball is a FIREBALL. Watch for bouncers.', target: 24, balls: 12, wickets: 3, runUp: 2.1 },
  { id: 'tilly', name: 'TWIRLY TILLY', title: 'Spin bowler', trick: 'Slow, but the ball curls in the air and spins off the pitch.', target: 28, balls: 12, wickets: 3, runUp: 1.5 },
  { id: 'nana', name: 'NANA GOOGLY', title: 'Boss bowler', trick: 'Moon balls, wobble balls and a sneaky fast one. Never trust her.', target: 26, balls: 12, wickets: 3, runUp: 1.8, boss: true },
];

/**
 * The next ball from a bowler. `n` counts balls in the match from 0. `ease` (0.7 to 1.15) scales the pace with the
 * difficulty setting.
 */
export function bowl(id: BowlerDef['id'], n: number, r: () => number, ease = 1, angry = false): Delivery {
  const base: Delivery = {
    kind: 'normal', call: '', speed: 30, release: v3(0.9, 2.25, -18.6), bounce: v3(0, 0, -6),
    swing: 0, turn: 0, bounceKeep: 0.62, wobble: 0, fire: false,
  };
  const line = () => -0.35 + r() * 0.55;            // mostly at the stumps, some outside off/leg
  const d = { ...base, release: { ...base.release }, bounce: { ...base.bounce } };
  if (id === 'ravi') {
    d.speed = 31 + r() * 5;
    d.bounce = v3(line(), 0, -4.5 - r() * 3.5);
    if (angry) d.speed *= 1.07;
    if (n % 3 === 2 || (angry && n % 2 === 1)) { d.kind = 'fireball'; d.call = 'FIREBALL!'; d.fire = true; d.speed = 39; d.bounce.z = -3.2 - r() * 1.2; d.bounce.x = -0.05 + r() * 0.1; }
    else if (r() < 0.25) { d.kind = 'bouncer'; d.call = 'BOUNCER!'; d.bounce.z = -9.5 - r(); d.bounceKeep = 0.78; }
    else if (r() < 0.2) { d.kind = 'yorker'; d.call = 'YORKER!'; d.bounce.z = -2.4; d.bounce.x = -0.02; }
  } else if (id === 'tilly') {
    d.release = v3(0.75, 2.1, -18.9);
    d.speed = 19 + r() * 3;
    d.kind = 'spin';
    const way = r() < 0.5 ? -1 : 1;
    d.bounce = v3(0.25 * -way + line() * 0.6, 0, -4.2 - r() * 2.2);
    d.swing = way * (1.6 + r() * 2.2);
    d.turn = -way * (1.4 + r() * 1.8);
    d.bounceKeep = 0.55;
    if (angry) { d.swing *= 1.5; d.turn *= 1.4; }
    if (n % 4 === 3 || (angry && n % 2 === 1)) { d.kind = 'drifter'; d.call = 'MEGA DRIFT!'; d.swing = way * 6.5; d.bounce.x = -way * 0.9 + 0.1; d.turn = -way * 1.2; }
  } else {
    // 0.10.3 (Philip, 16 Dec: players found the boss too hard, tune her down ~25%): chase 26 not 32, the sneaky
    // fast one every 5th ball at 31 m/s (was every 4th at 37), smaller wobble, a touch slower all round
    d.release = v3(0.65, 2.0, -18.7);
    const pick = n % 5 === 4 || (angry && r() < 0.25) ? 'sneaky' : angry ? (['moon', 'wobble'] as const)[Math.floor(r() * 2)] : (['normal', 'moon', 'wobble'] as const)[Math.floor(r() * 3)];
    d.speed = 20 + r() * 3;
    d.bounce = v3(line(), 0, -4.5 - r() * 2);
    if (pick === 'moon') {
      d.kind = 'moon'; d.call = 'MOON BALL!'; d.speed = 10.5; d.bounce = v3(line() * 0.5, 0, -2.6 - r() * 1.2); d.bounceKeep = 0.5;
    } else if (pick === 'wobble') {
      d.kind = 'wobble'; d.call = 'WOBBLE BALL!'; d.wobble = angry ? 0.34 : 0.24; d.speed = 18.5;
    } else if (pick === 'sneaky') {
      d.kind = 'sneaky'; d.call = 'SNEAKY ONE!'; d.speed = 31; d.bounce = v3(-0.03, 0, -2.6); d.fire = false;
    }
  }
  d.speed *= ease;
  // keep every ball within reach of the bat: slide the whole path sideways (swing and turn don't care) so it
  // arrives between just leg side of the stumps and a little outside off
  const c = fly(d).contact.x;
  const want = Math.max(-0.28, Math.min(0.38, c));
  // 0.10.1 (Philip: the bowler should come in to the centre): the release only slides a little, so the bowler always
  // lets go right beside the stumps; the rest of the correction angles the ball through its bounce instead
  const [r0, r1] = REL_X[id] ?? [0.5, 0.8];
  const rx = Math.max(r0, Math.min(r1, d.release.x + want - c)) - d.release.x;
  d.release.x += rx; d.bounce.x += rx;
  for (let i = 0; i < 3; i++) {
    const c1 = fly(d).contact.x;
    if (Math.abs(c1 - want) < 0.005) break;
    d.bounce.x += 0.1;
    const slope = (fly(d).contact.x - c1) / 0.1;
    d.bounce.x -= 0.1;
    if (Math.abs(slope) < 0.2) { d.release.x += want - c1; d.bounce.x += want - c1; break; }   // never happens; safe
    d.bounce.x += (want - c1) / slope;
  }
  return d;
}

// ---------------------------------------------------------------- timing and the shot

/** drive (SWING), loft (SWING + up), ground (SWING + down), slog (SLOG), scoop (SLOG + down), super (combo full). */
export type ShotType = 'drive' | 'loft' | 'ground' | 'slog' | 'scoop' | 'super';
export const shotFor = (slog: boolean, v: number): ShotType => slog ? (v < -0.5 ? 'scoop' : 'slog') : v > 0.5 ? 'loft' : v < -0.5 ? 'ground' : 'drive';
export type Grade = 'perfect' | 'good' | 'edge' | 'miss';

/** How long the bat takes from the press to meeting the ball, seconds. */
export const DOWNSWING = 0.13;
export const WINDOW = { perfect: 0.04, good: 0.085, edge: 0.14 };

/** `k` widens (or narrows) the windows: footwork, power charge and the bat. */
export function grade(err: number, shot: ShotType, k = 1): Grade {
  const e = Math.abs(err);
  const w = (shot === 'super' ? 3 : shot === 'slog' || shot === 'scoop' ? 0.85 : shot === 'loft' ? 0.92 : 1) * k;
  if (e <= WINDOW.perfect * w) return 'perfect';
  if (e <= WINDOW.good * w) return 'good';
  if (e <= WINDOW.edge * (shot === 'super' ? 2 : 1)) return 'edge';
  return 'miss';
}

export interface Launch { pos: V3; vel: V3; grade: Grade; shot: ShotType; drag: number; azimuth: number }

/**
 * The ball off the bat. `aim` -1 (leg side, screen left) .. +1 (off side, screen right); `err` the timing error in
 * seconds (negative = early). Azimuth 0 is straight back past the bowler (-z), positive towards +x.
 */
export function launch(shot: ShotType, g: Grade, aim: number, err: number, contact: V3, r: () => number, fielders: Fielder[] = [], power = 1): Launch {
  const deg = Math.PI / 180;
  let az = aim * 62 * deg;
  if (shot === 'scoop') {
    // over the keeper's head: fine leg side unless aimed off
    const side = aim > 0.3 ? 1 : -1;
    az = side * (160 + r() * 16) * deg + Math.max(-1, Math.min(1, err / WINDOW.edge)) * 10 * deg;
    const sp = g === 'perfect' ? 31 : g === 'good' ? 26 + r() * 3 : 12 + r() * 5;
    const el = (g === 'perfect' ? 37 : g === 'good' ? 41 : 62 + r() * 12) * deg;
    const hh = Math.cos(el) * sp * power;
    return { pos: { ...contact }, grade: g, shot, azimuth: az, vel: v3(Math.sin(az) * hh, Math.sin(el) * sp * power, -Math.cos(az) * hh), drag: 0.011 };
  }
  if (g === 'perfect' && (shot === 'drive' || shot === 'ground') && fielders.length) az = findGap(az, fielders, 16 * deg);
  // early pulls it round to the leg side, late carves it out to the off side
  az += Math.max(-1, Math.min(1, err / WINDOW.edge)) * (g === 'perfect' ? 6 : g === 'good' ? 22 : 40) * deg;
  let speed = 0, elev = 0;
  if (shot === 'super') { speed = 46; elev = 36 * deg; }
  else if (shot === 'loft') {
    // over the top: carries the infield, can clear the rope, can be caught in the deep
    if (g === 'perfect') { speed = 36; elev = 24 * deg; }
    else if (g === 'good') { speed = 31 + r() * 3; elev = (18 + r() * 8) * deg; }
    else { speed = 14 + r() * 8; elev = (30 + r() * 25) * deg; }
  } else if (shot === 'ground') {
    // along the carpet: safe from catches, rarely a boundary unless perfect
    if (g === 'perfect') { speed = 31; elev = -2 * deg; }
    else if (g === 'good') { speed = 25 + r() * 3; elev = -3 * deg; }
    else { speed = 10 + r() * 6; elev = (r() < 0.7 ? -5 : 15 + r() * 15) * deg; }
  } else if (shot === 'drive') {
    if (g === 'perfect') { speed = 34; elev = 7 * deg; }
    else if (g === 'good') { speed = 28; elev = (3 + r() * 7) * deg; }
    else { speed = 12 + r() * 8; elev = (r() < 0.5 ? -6 : 18 + r() * 20) * deg; if (err > 0 && r() < 0.6) az = (r() < 0.5 ? -1 : 1) * (115 + r() * 40) * deg; }
  } else {
    if (g === 'perfect') { speed = 38; elev = 33 * deg; }
    else if (g === 'good') { speed = 33 + r() * 3; elev = (34 + r() * 6) * deg; }
    else { speed = 17 + r() * 6; elev = (52 + r() * 18) * deg; }
  }
  speed *= power;
  const h = Math.cos(elev) * speed;
  return {
    pos: { ...contact }, grade: g, shot, azimuth: az,
    vel: v3(Math.sin(az) * h, Math.sin(elev) * speed, -Math.cos(az) * h),
    drag: shot === 'super' ? 0.004 : 0.011,
  };
}

/** The angle within `spread` of `az` that is furthest from any fielder inside 36 m (a perfect drive finds the gap). */
export function findGap(az: number, fielders: Fielder[], spread: number): number {
  let best = az, bestGap = -1;
  for (let k = -8; k <= 8; k++) {
    const a = az + spread * k / 8;
    let gap = 1e9;
    for (const f of fielders) {
      const d = Math.hypot(f.pos.x, f.pos.z);
      if (d > 36) continue;
      const fa = Math.atan2(f.pos.x, -f.pos.z);
      let da = Math.abs(fa - a); if (da > Math.PI) da = 2 * Math.PI - da;
      gap = Math.min(gap, da);
    }
    if (gap > bestGap + 1e-6 || (Math.abs(gap - bestGap) < 1e-6 && Math.abs(a - az) < Math.abs(best - az))) { bestGap = gap; best = a; }
  }
  return best;
}

// ---------------------------------------------------------------- after the hit: flight, fielders, runs

export interface Fielder { id: string; pos: V3; keeper?: boolean }

/** Where the fielders stand: angle from straight (degrees, + is the off side) and distance from the batter. */
export const FIELD: [string, number, number][] = [
  ['point', 82, 23], ['cover', 42, 27], ['mid_off', 14, 29], ['mid_on', -14, 29], ['midwicket', -48, 26],
  ['square_leg', -88, 24], ['fine_leg', -150, 32], ['deep_midwicket', -58, 49], ['long_off', 26, 54],
];

export function fieldPositions(): Fielder[] {
  return FIELD.map(([id, a, d]) => {
    const r = a * Math.PI / 180;
    let p = v3(Math.sin(r) * d, 0, -Math.cos(r) * d);
    // keep everyone inside the rope
    const dx = p.x - FIELD_CENTRE.x, dz = p.z - FIELD_CENTRE.z, dd = Math.hypot(dx, dz);
    if (dd > BOUNDARY_R - 4) { const k = (BOUNDARY_R - 4) / dd; p = v3(FIELD_CENTRE.x + dx * k, 0, FIELD_CENTRE.z + dz * k); }
    return { id, pos: p };
  });
}

export function outsideRope(p: V3): boolean { return Math.hypot(p.x - FIELD_CENTRE.x, p.z - FIELD_CENTRE.z) > BOUNDARY_R; }

export type Outcome =
  | { kind: 'six'; landT: number }
  | { kind: 'four'; ropeT: number }
  | { kind: 'caught'; by: number; t: number; at: V3; dive: boolean }
  | { kind: 'fielded'; by: number; t: number; at: V3; runs: number; short: number };

/** Seconds the batters need for 1, 2, 3 runs before the ball is back (fielding time plus the throw). */
export const RUN_TIMES = [2.0, 4.3, 6.6];
/** Safe runs for a ball that takes `total` seconds to get back, and how far short (s) the next run would be. */
export function safeRuns(total: number): { runs: number; short: number } {
  let runs = 0; while (runs < 3 && total >= RUN_TIMES[runs]) runs++;
  return { runs, short: runs < 3 ? RUN_TIMES[runs] - total : 9 };
}

export interface HitPlay {
  t: number[]; p: V3[];
  /** Time the ball first touches the grass (-1 if it never does inside the samples). */
  landT: number;
  outcome: Outcome;
  /** For each fielder, where they run to and when they get there. */
  chase: { to: V3; t: number }[];
}

const HDT = 1 / 120;
export const FIELDER_SPEED = 6.2;
export const REACT = 0.32;
export const CATCH_HEIGHT = 2.5;
export const REACH = 1.1;

/** Fly the ball from the bat (drag, a bounce or two, then rolling) and decide what happens. */
export function play(l: Launch, fielders: Fielder[], obstacles: ((p: V3) => boolean) | null = null, r: () => number = Math.random): HitPlay {
  const t: number[] = [], p: V3[] = [];
  let x = l.pos.x, y = l.pos.y, z = l.pos.z, vx = l.vel.x, vy = l.vel.y, vz = l.vel.z, time = 0;
  let landT = -1, rolling = false, ropeT = -1, ropeAir = false;
  for (let i = 0; i < 120 * 14; i++) {
    const pt = v3(x, y, z);
    t.push(time); p.push(pt);
    if (ropeT < 0 && outsideRope(pt)) { ropeT = time; ropeAir = landT < 0; if (!ropeAir) break; }
    if (ropeT >= 0 && ropeAir && (y <= 0.04 || (obstacles && obstacles(pt)))) break;
    if (rolling && Math.hypot(vx, vz) < 0.15) break;
    const sp = Math.hypot(vx, vy, vz);
    if (!rolling) {
      vx -= l.drag * sp * vx * HDT; vz -= l.drag * sp * vz * HDT; vy -= (G + l.drag * sp * vy) * HDT;
      x += vx * HDT; y += vy * HDT; z += vz * HDT;
      if (y <= 0.036 && vy < 0) {
        y = 0.036;
        if (landT < 0) landT = time;
        vy = -vy * 0.32; vx *= 0.8; vz *= 0.8;
        if (vy < 1.2) { rolling = true; vy = 0; }
      }
    } else {
      const hs = Math.hypot(vx, vz), dec = Math.min(hs, (hs > 8 ? 1.6 : 3.2) * HDT);
      vx -= vx / hs * dec; vz -= vz / hs * dec;
      x += vx * HDT; z += vz * HDT;
    }
    time += HDT;
  }

  // the earliest moment any fielder can reach the ball
  let best: { i: number; f: number; air: boolean; run: number } | null = null;
  fielders.forEach((f, fi) => {
    for (let i = 0; i < t.length; i++) {
      const q = p[i];
      if (ropeT >= 0 && t[i] >= ropeT) break;
      if (q.y > CATCH_HEIGHT) continue;
      // a ball travelling very fast is hard to get hands on: the fielder must be almost in its path
      const j = Math.min(i + 1, p.length - 1);
      const sp = Math.hypot(p[j].x - q.x, p[j].y - q.y, p[j].z - q.z) / HDT;
      const air = landT < 0 || t[i] < landT;
      const hands = sp > (air ? 26 : 17) ? 0.5 : REACH + (q.y < 0.5 ? 0.4 : 0);
      const reach = Math.max(0, t[i] - REACT) * FIELDER_SPEED + hands;
      const d = Math.hypot(q.x - f.pos.x, q.z - f.pos.z);
      if (d <= reach) {
        if (!best || t[i] < t[best.i]) best = { i, f: fi, air: landT < 0 || t[i] < landT, run: d };
        break;
      }
    }
  });
  const chase = fielders.map(f => ({ to: { ...f.pos }, t: 0 }));
  let outcome: Outcome;
  const b = best as { i: number; f: number; air: boolean; run: number } | null;
  if (b && (ropeT < 0 || t[b.i] < ropeT)) {
    const q = p[b.i];
    chase[b.f] = { to: v3(q.x, 0, q.z), t: t[b.i] };
    const dive = b.run > (t[b.i] - REACT) * FIELDER_SPEED * 0.6;
    if (b.air && t[b.i] > 0.35 && !(dive && r() < 0.45)) outcome = { kind: 'caught', by: b.f, t: t[b.i], at: { ...q }, dive };
    else {
      const back = Math.hypot(q.x, q.z + 10) / 24 + 0.5;
      const total = t[b.i] + back;
      const sr = safeRuns(total);
      outcome = { kind: 'fielded', by: b.f, t: t[b.i], at: { ...q }, runs: sr.runs, short: sr.short };
    }
  } else if (ropeT >= 0) {
    outcome = ropeAir ? { kind: 'six', landT: t[t.length - 1] } : { kind: 'four', ropeT };
  } else {
    // stopped inside the rope with nobody near: the nearest fielder walks to it, the batters run three
    let fi = 0, bd = 1e9;
    const end = p[p.length - 1];
    fielders.forEach((f, i) => { const d = Math.hypot(end.x - f.pos.x, end.z - f.pos.z); if (d < bd) { bd = d; fi = i; } });
    chase[fi] = { to: v3(end.x, 0, end.z), t: Math.max(t[t.length - 1], REACT + bd / FIELDER_SPEED) };
    outcome = { kind: 'fielded', by: fi, t: chase[fi].t, at: { ...end }, runs: 3, short: 9 };
  }
  // the others drift towards the ball a little
  fielders.forEach((f, i) => {
    if (chase[i].t > 0) return;
    const end = p[Math.min(p.length - 1, Math.floor(p.length * 0.6))];
    const dx = end.x - f.pos.x, dz = end.z - f.pos.z, d = Math.hypot(dx, dz);
    const go = Math.min(d * 0.4, 9);
    chase[i] = { to: v3(f.pos.x + dx / (d || 1) * go, 0, f.pos.z + dz / (d || 1) * go), t: REACT + go / FIELDER_SPEED };
  });
  return { t, p, landT, outcome, chase };
}

export function hitAt(h: HitPlay, time: number, out: V3 = v3()): V3 {
  const i = Math.max(0, Math.min(h.p.length - 2, Math.floor(time / HDT)));
  const k = Math.max(0, Math.min(1, (time - h.t[i]) / HDT));
  const a = h.p[i], b = h.p[i + 1] ?? a;
  out.x = a.x + (b.x - a.x) * k; out.y = a.y + (b.y - a.y) * k; out.z = a.z + (b.z - a.z) * k;
  return out;
}

export function hitDuration(h: HitPlay): number { return h.t[h.t.length - 1] ?? 0; }

/** A super shot is steered: a launch that flies to `target` in `time` seconds (light drag ignored). */
export function aimAt(from: V3, target: V3, time: number): V3 {
  return v3((target.x - from.x) / time, (target.y - from.y + 0.5 * G * time * time) / time, (target.z - from.z) / time);
}
