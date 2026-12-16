// 0.11.0: the ways to play. MATCH is the original chase against one bowler; ENDLESS bats on until you're out while
// the bowlers take turns and get quicker; TARGET SMASH is 60 seconds of smashing things for points; the DAILY
// CHALLENGE is the same over for everyone each day; 2 PLAYERS takes turns at the same over on one screen.

import { BOWLERS, bowl, rng, type BowlerDef, type Delivery } from './sim/physics';

export type ModeId = 'match' | 'endless' | 'smash' | 'daily' | 'duo';

export interface Rules { target: number; balls: number; wickets: number }

export const MODES: { id: ModeId; name: string; blurb: string }[] = [
  { id: 'match', name: 'WORLD TOUR', blurb: 'Chase down each bowler\'s total at their own ground.' },
  { id: 'endless', name: 'ENDLESS', blurb: 'Bat until you\'re out. The bowlers take turns and get quicker every over.' },
  { id: 'smash', name: 'TARGET SMASH', blurb: '60 seconds. Smash the lit target, build your multiplier.' },
  { id: 'daily', name: 'DAILY CHALLENGE', blurb: 'One over, the same balls for everyone today. Share your score.' },
  { id: 'duo', name: '2 PLAYERS', blurb: 'Take turns at the same over. Highest score wins.' },
];

export const SMASH_TIME = 60;
export const SMASH_OUT_COST = 5;
export const ENDLESS_PACE_STEP = 0.04;      // the pace goes up this much (x) each over
export const ENDLESS_PACE_MAX = 1.36;

/** The local date, as "2026-12-16", and a seed from it. */
export function today(d = new Date()): { key: string; seed: number; day: number } {
  const y = d.getFullYear(), m = d.getMonth() + 1, dd = d.getDate();
  const key = `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const day = Math.floor(Date.UTC(y, m - 1, dd) / 86400000);
  return { key, seed: y * 10000 + m * 100 + dd, day };
}

/** Today's bowler for the daily challenge: the three take turns, day by day. */
export function dailyBowler(day = today().day): BowlerDef { return BOWLERS[day % BOWLERS.length]; }

/** A fixed over: the same six balls for everyone with the same seed (no tempers, a fixed pace). */
export function planOver(id: BowlerDef['id'], seed: number, ease: number, n = 6): Delivery[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => bowl(id, i, r, ease, false));
}

export function rulesFor(mode: ModeId, b: BowlerDef, chase = 0): Rules {
  switch (mode) {
    case 'endless': return { target: 0, balls: Infinity, wickets: 1 };
    case 'smash': return { target: 0, balls: Infinity, wickets: Infinity };
    case 'daily': return { target: 0, balls: 6, wickets: 2 };
    case 'duo': return { target: chase, balls: 6, wickets: 2 };
    default: return { target: b.target, balls: b.balls, wickets: b.wickets };
  }
}
