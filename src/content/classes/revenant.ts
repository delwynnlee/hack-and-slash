/**
 * The Revenant as an M2 hero class (SPEC §3.5, §5.2–§5.4; GAME_BALANCE §7). Owner: stream C. Pure data plus the
 * pure XP-curve arithmetic (content may import sim TYPES only, tests/arch-boundaries.test.ts).
 *
 *  - Hero base sheet = the M1 `REVENANT_BASE_STATS` (src/sim/player/constants.ts, the single source of the M1
 *    numbers) with the overrides below: the weapon ITEM supplies flat weaponMin / weaponMax (the starter Rusted
 *    Greatsword i1 gives 9–15), so a fresh Lv 1 hero with the starter kit equals the Hollow tier (hero-parity test).
 *    sim/hero/sheet.ts merges the two; content cannot import the sim value.
 *  - Level growth per level above 1 (modifier source `lvl`): +12 maxLife, +2 armour, +1 maxPoise (SPEC §5.3,
 *    [M2 decision]; tuned only by tests/balance/curve.sim.ts). Lv 20: 120 + 19 × 12 = 348 base life.
 *  - XP: `xpToNext(L) = round10(50 × T(L) × (1 + 0.12 (L − 1)))`, `T(L) = 3.9 + 0.044 L + 0.0212 L²`, cap Lv 20
 *    (XP stops). Cumulative XP to reach Lv 20 = 15 610 (SPEC §5.2 table).
 *  - Abilities: Grave Cleave, Ruinous Leap, Reaping Gale and Earthsplitter from Lv 1 (SPEC §5.4 [M2 decision]: the
 *    MASTER §6.1 unlock levels apply from M3).
 *
 * Revision-controlled (SPEC §14): growth values and the curve change only with a balance note in GAME_BALANCE.
 */
import type { StatId } from '../../sim/types';

/** Highest hero level in M2; XP stops there. */
export const HERO_LEVEL_CAP = 20;

/** Overrides applied to the M1 Revenant base sheet for the M2 hero (the weapon item adds its own damage). */
export const HERO_SHEET_OVERRIDES: Readonly<Partial<Record<StatId, number>>> = { weaponMin: 0, weaponMax: 0 };

/** Flat growth per level above 1 (modifier source `LEVEL_SOURCE`). */
export const LEVEL_GROWTH: Readonly<Partial<Record<StatId, number>>> = { maxLife: 12, armor: 2, maxPoise: 1 };

/** StatModifier source of the level growth. */
export const LEVEL_SOURCE = 'lvl';

/** GAME_BALANCE §7 curve constants. */
export const XP_CURVE = { base: 50, t0: 3.9, t1: 0.044, t2: 0.0212, perLevel: 0.12, roundTo: 10 } as const;

/** XP needed to go from `level` to level + 1 (0 at and above the cap). */
export function xpToNextLevel(level: number): number {
  const L = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  if (L >= HERO_LEVEL_CAP) return 0;
  const c = XP_CURVE;
  const t = c.t0 + c.t1 * L + c.t2 * L * L;
  return Math.round((c.base * t * (1 + c.perLevel * (L - 1))) / c.roundTo) * c.roundTo;
}

/** Total XP from Lv 1 / 0 XP to reach `level` (0 for Lv 1; 15 610 for Lv 20). */
export function cumulativeXp(level: number): number {
  const L = Math.max(1, Math.min(HERO_LEVEL_CAP, Math.floor(level)));
  let sum = 0;
  for (let l = 1; l < L; l++) sum += xpToNextLevel(l);
  return sum;
}

/** The hero's ability loadout in M2 (HeroDoc.loadout): primary + three slots, all four from Lv 1. */
export const HERO_PRIMARY = 'grave_cleave';
export const HERO_SLOTS: readonly string[] = ['ruinous_leap', 'reaping_gale', 'earthsplitter'];

/** Class id stored in HeroDoc / AccountDoc. */
export const HERO_CLASS_ID = 'revenant' as const;
