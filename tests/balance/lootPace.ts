/**
 * Pace model of the loot harness (SPEC §4.13, r2 constants) [est]. Owner: stream A. Pure, seeded (core Rng).
 *
 * Every constant below is the SPEC §4.13 text, kept in one table so the report can print it next to measured
 * values. It is CALIBRATED LATER: from `tests/balance/dungeon.sim.ts` (M1 bots + room navigation, Inc 2) and from
 * report v3 room logs (Inc 5). Inc 1 has no Ossuary generator, so the per-floor room counts come from the §4.12
 * activity profile (`FLOOR_PROFILE`), not from generated floors: the harness labels that as a stand-in.
 */
import type { Rng } from '../../src/core/rng';

export const PACE = {
  /** Skill s ~ LogNormal(0, 0.25). */
  skillSigma: 0.25,
  /** Combat room: (6 + 3.5 × budget) s × s × N(1, 0.2), the factor ≥ 0.6. */
  combatBase: 6, combatPerBudget: 3.5, combatNoise: 0.2, combatMinFactor: 0.6,
  /** Mean combat-room budget of an Ossuary floor [est; the Inc 2 encounter table replaces it]. */
  combatBudget: 6.5,
  eliteSec: 45,
  /** Treasure room 12 s (+ 20 s × s with the 50 % guard pack). */
  treasureSec: 12, treasureGuardSec: 20, treasureGuardChance: 0.5,
  /** Transit 8 s + 2 s per straggler (1 on average [est]). */
  transitSec: 8, transitStragglerSec: 2, transitStragglers: 1,
  entrySec: 4, exitSec: 6, fontSec: 6,
  /** Vigil 8 s + 85 s × s; 15 % need a second attempt (× 1.6). */
  vigilBaseSec: 8, vigilSec: 85, vigilRetryChance: 0.15, vigilRetryMult: 1.6,
  /** Door transitions 1.0 s each, (R − 1) + (R − L) crossings per floor. */
  doorSec: 1,
  /** Backtracking 2.9 s per branch room. */
  backtrackSec: 2.9,
  floorSummarySec: 6, secretDetourSec: 11,
  /** Death 5 % per floor (floor time × 1.5). */
  deathChance: 0.05, deathMult: 1.5,
  /** Chapel time per expedition: menu time, OUTSIDE playSec. */
  chapelSec: 90,
  /** Courtyard Spoils: 3 s intro, 4 s between encounters, ≈ 6 s to walk to the reliquary, 2.5 s to the run end. */
  courtyardIntroSec: 3, courtyardBetweenSec: 4, courtyardChestWalkSec: 6, courtyardEndSec: 2.5,
} as const;

/**
 * Per-floor room counts of the §4.12 activity profile (r2 floor recipe) [est]: 12.5 regular rooms, 4.1–4.6 combat
 * rooms, 1 elite on floor 1 and 1.5 on floors 2–3, 1.4 treasure chests, 2.9 transits, 0.6 fonts, ≈ 29–32 kills;
 * a secret found with p 0.6 on a first visit and 0.85 later; one urn per expedition (floor 1).
 */
export const FLOOR_PROFILE = {
  rooms: 12.5, leaves: 4, combatRooms: [4.1, 4.6] as const, elites: [1, 1.5, 1.5] as const, chests: 1.4, transits: 2.9,
  fonts: 0.6, kills: [29, 32] as const, branchRooms: 3, secretFirst: 0.6, secretLater: 0.85,
} as const;

/** Standard normal (Box–Muller, two draws). */
export function normal(rng: Rng): number {
  const u = Math.max(1e-12, rng.next());
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** A player's skill factor (time multiplier: > 1 is slower). */
export function drawSkill(rng: Rng): number {
  return Math.exp(PACE.skillSigma * normal(rng));
}

/** Seconds of one combat encounter of `budget` for skill `s`. */
export function combatSec(rng: Rng, budget: number, s: number): number {
  const f = Math.max(PACE.combatMinFactor, 1 + PACE.combatNoise * normal(rng));
  return (PACE.combatBase + PACE.combatPerBudget * budget) * s * f;
}

/** A count with a fractional mean: ⌊m⌋ + Bernoulli(m − ⌊m⌋). */
export function fracCount(rng: Rng, mean: number): number {
  const n = Math.floor(mean);
  return n + (rng.next() < mean - n ? 1 : 0);
}

/** Seconds of one Ossuary floor (everything but the Vigil) given its counted rooms. */
export function floorSec(rng: Rng, s: number, rooms: { combat: number; elites: number; chests: number; secret: boolean }): number {
  let t = 0;
  for (let k = 0; k < rooms.combat; k++) t += combatSec(rng, PACE.combatBudget, s);
  t += rooms.elites * PACE.eliteSec * s;
  for (let k = 0; k < rooms.chests; k++) t += PACE.treasureSec + (rng.next() < PACE.treasureGuardChance ? PACE.treasureGuardSec * s : 0);
  t += FLOOR_PROFILE.transits * (PACE.transitSec + PACE.transitStragglerSec * PACE.transitStragglers);
  t += PACE.entrySec + PACE.exitSec + FLOOR_PROFILE.fonts * PACE.fontSec;
  const R = FLOOR_PROFILE.rooms, L = FLOOR_PROFILE.leaves;
  t += ((R - 1) + (R - L)) * PACE.doorSec + FLOOR_PROFILE.branchRooms * PACE.backtrackSec + PACE.floorSummarySec;
  if (rooms.secret) t += PACE.secretDetourSec;
  if (rng.next() < PACE.deathChance) t *= PACE.deathMult;
  return t;
}

/** Seconds of one Vigil fight. */
export function vigilSec(rng: Rng, s: number): number {
  const t = PACE.vigilBaseSec + PACE.vigilSec * s;
  return rng.next() < PACE.vigilRetryChance ? t * PACE.vigilRetryMult : t;
}

/** Ossuary area of Descent d, floor f (SPEC §5.5); the Vigil chamber is min(16, area(d, 3) + 1). */
export const ossuaryArea = (d: number, f: number): number => 3 * (d - 1) + f + 1;
export const vigilArea = (d: number): number => Math.min(16, ossuaryArea(d, 3) + 1);
