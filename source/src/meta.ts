// Between matches: the coin shop (bats, kits, second lives) and the three missions for each bowler, all saved on
// this device.

import type { BowlerDef, DeliveryKind } from './sim/physics';

// ---------------------------------------------------------------- the shop

export interface BatDef { id: string; name: string; blurb: string; price: number; colour: number; grip: number; window: number; power: number; flames?: boolean }
export const BATS: BatDef[] = [
  { id: 'willow', name: 'Old Willow', blurb: 'Your trusty bat. Does the job.', price: 0, colour: 0xe9cf98, grip: 0x1f3f8a, window: 1, power: 1 },
  { id: 'bertha', name: 'Big Bertha', blurb: 'Fat edges, huge sweet spot: easier PERFECT timing.', price: 150, colour: 0xf3d27a, grip: 0xd8262f, window: 1.15, power: 1 },
  { id: 'thunder', name: 'The Thunder', blurb: 'Heavy blade: every hit flies further.', price: 200, colour: 0x6b4a2a, grip: 0xffc526, window: 1, power: 1.08 },
  { id: 'blaze', name: 'Flaming Handle', blurb: 'Sparks off every good hit. A bit bigger sweet spot and a bit more power.', price: 300, colour: 0x2a2a2a, grip: 0xff6a1a, window: 1.07, power: 1.04, flames: true },
];

export interface KitDef { id: string; name: string; blurb: string; price: number; trim: number | null; whites: number | null }
export const KITS: KitDef[] = [
  { id: 'navy', name: 'Club Whites', blurb: 'Dunmore C.C. navy and cream.', price: 0, trim: null, whites: null },
  { id: 'pink', name: 'Neon Pink', blurb: 'Pink helmet and trim. Bowlers can see you coming.', price: 100, trim: 0xff3ea5, whites: null },
  { id: 'green', name: 'Garden Green', blurb: 'Green helmet and trim, like the outfield.', price: 100, trim: 0x22a046, whites: null },
  { id: 'gold', name: 'Gold Rush', blurb: 'Gold all over. For proper sloggers.', price: 250, trim: 0xd9a21a, whites: 0xffe9a8 },
];

export const LIFE_PRICE = 60;

export interface Save {
  coins: number; owned: string[]; bat: string; kit: string; lives: number; stars: Record<string, boolean[]>;
  /** 0.11.0 modes: best endless score and best Target Smash points; today's daily challenge. */
  best: { endless: number; smash: number };
  daily: { date: string; best: number; tries: number; log: string[] };
}

const KEY = 'sloggers.meta';
export function loadSave(): Save {
  const s: Save = { coins: 0, owned: ['willow', 'navy'], bat: 'willow', kit: 'navy', lives: 0, stars: {}, best: { endless: 0, smash: 0 }, daily: { date: '', best: -1, tries: 0, log: [] } };
  try {
    s.coins = Number(localStorage.getItem('sloggers.coins') || 0) || 0;
    Object.assign(s, JSON.parse(localStorage.getItem(KEY) || '{}'));
  } catch { /* fresh */ }
  s.best = Object.assign({ endless: 0, smash: 0 }, s.best);
  s.daily = Object.assign({ date: '', best: -1, tries: 0, log: [] as string[] }, s.daily);
  if (!s.owned.includes('willow')) s.owned.push('willow');
  if (!s.owned.includes('navy')) s.owned.push('navy');
  return s;
}
export function storeSave(s: Save): void {
  try {
    localStorage.setItem('sloggers.coins', String(s.coins));
    const { coins: _c, ...rest } = s; void _c;
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch { /* private mode */ }
}
export const batOf = (s: Save): BatDef => BATS.find(b => b.id === s.bat) ?? BATS[0];
export const kitOf = (s: Save): KitDef => KITS.find(k => k.id === s.kit) ?? KITS[0];

// ---------------------------------------------------------------- missions

/** What happened in a match so far, for the missions. */
export interface Tally {
  sixKinds: Set<DeliveryKind>;
  smashed: Set<string>;
  fours: number;
  stepSix: boolean;
  scoopBoundary: boolean;
  bestRun: number;
  wkts: number;
  won: boolean;
}
export const newTally = (): Tally => ({ sixKinds: new Set(), smashed: new Set(), fours: 0, stepSix: false, scoopBoundary: false, bestRun: 0, wkts: 0, won: false });

export interface Mission { text: string; done: (t: Tally) => boolean; atEnd?: boolean }
export const MISSIONS: Record<BowlerDef['id'], Mission[]> = {
  ravi: [
    { text: 'Hit a FIREBALL for six', done: t => t.sixKinds.has('fireball') },
    { text: 'Smash the pavilion window', done: t => t.smashed.has('pavilion') },
    { text: 'Hit 3 fours', done: t => t.fours >= 3 },
  ],
  tilly: [
    { text: 'Step down the pitch and hit a six', done: t => t.stepSix },
    { text: 'Scoop one over the keeper for 4 or 6', done: t => t.scoopBoundary },
    { text: 'Run a three', done: t => t.bestRun >= 3 },
  ],
  nana: [
    { text: 'Hit a MOON BALL for six', done: t => t.sixKinds.has('moon') },
    { text: 'Pop the blimp', done: t => t.smashed.has('blimp') },
    { text: 'Win without losing a wicket', done: t => t.won && t.wkts === 0, atEnd: true },
  ],
};
export const MISSION_FIRST = 30;      // coins the first time a mission is done
export const MISSION_AGAIN = 5;
