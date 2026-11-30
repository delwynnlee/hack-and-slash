/**
 * Pace model of the loot harness (SPEC §4.13, r2 constants) [est]. Owner: stream A. Pure, seeded (core Rng).
 *
 * Every constant below is the SPEC §4.13 text, kept in one table so the report prints it next to measured values.
 *
 * Calibration (lead ruling, Inc 2): stream B's `tests/balance/dungeon.sim.ts` writes the MEASURED per-role room seconds
 * as a typed object in `tests/balance/dungeonPace.ts` (generated, committed). This module reads ONE agreed export,
 * `DUNGEON_PACE` (`DungeonPaceLike`: `humanPace` and `roles[role].firstSec` in BOT seconds, optional `meanCombatBudget`),
 * through `import.meta.glob` so the harness compiles and runs before B's file lands; with no file it uses
 * `FALLBACK_PACE` (the SPEC §4.13 constants). A file that exists without a fitting `DUNGEON_PACE` THROWS (never a silent
 * fallback). Calibrated seconds = `firstSec × humanPace` (bot × 1.3, SPEC §1.4); they are role MEANS, so the SPEC's
 * additive treasure-guard and straggler terms are not added on top. Combat rooms scale with their encounter budget by the
 * SPEC formula, relative to the budget the measured mean refers to: B's `meanCombatBudget` when reported, else the mean
 * combat budget of a fixed generator sample (`generatorCombatBudget`: the same generator B's bots cleared), never the
 * 6.5 [est]. The report says which source was used (`PaceCalibration.source`).
 */
import type { Rng } from '../../src/core/rng';
import { generateFloor } from '../../src/sim/dungeon/generate';
import type { RoomRole } from '../../src/sim/types';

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
 * a secret found with p 0.6 on a first visit and 0.85 later; one urn per expedition (floor 1). The v1 harness walks
 * real layouts instead; only the secret-find chances and the stand-in `floorSec` (kept for the Inc 1 tests) use it.
 */
export const FLOOR_PROFILE = {
  rooms: 12.5, leaves: 4, combatRooms: [4.1, 4.6] as const, elites: [1, 1.5, 1.5] as const, chests: 1.4, transits: 2.9,
  fonts: 0.6, kills: [29, 32] as const, branchRooms: 3, secretFirst: 0.6, secretLater: 0.85,
} as const;

// ───────────────────────────── Per-role clear seconds (calibration seam) ─────────────────────────────

/** Seconds per room role at skill 1 (combat: at MEAN_COMBAT_BUDGET); missing roles fall back to FALLBACK_ROLE_SEC. */
export type RoleSeconds = Partial<Record<RoomRole, number>>;

/** The combat budget the combat seconds refer to (SPEC §4.13 stand-in mean). */
export const MEAN_COMBAT_BUDGET = PACE.combatBudget;

/** SPEC §4.13 r2 constants as per-role seconds at skill 1 (fallback until dungeon.sim's measured table lands). */
export const FALLBACK_ROLE_SEC: Readonly<Required<Pick<RoleSeconds, 'combat' | 'elite' | 'treasure' | 'transit' | 'entry' | 'exit' | 'font' | 'secret' | 'antechamber'>>> = {
  combat: PACE.combatBase + PACE.combatPerBudget * MEAN_COMBAT_BUDGET,
  elite: PACE.eliteSec,
  treasure: PACE.treasureSec,
  transit: PACE.transitSec,
  entry: PACE.entrySec,
  exit: PACE.exitSec,
  font: PACE.fontSec,
  secret: PACE.treasureSec,
  antechamber: PACE.exitSec,
};

const ROLES: readonly RoomRole[] = ['entry', 'combat', 'elite', 'treasure', 'transit', 'font', 'exit', 'secret', 'antechamber', 'boss'];

/** The one export of tests/balance/dungeonPace.ts the harness reads (agreed with stream B). */
export const DUNGEON_PACE_EXPORT = 'DUNGEON_PACE';

/** What the harness needs of B's generated table (B's `DungeonPace` is a structural superset). */
export interface DungeonPaceLike {
  /** Bot → human multiplier (SPEC §1.4: × 1.3). */
  humanPace: number;
  /** Per-role BOT seconds of a first visit (role means over the cleared floors). */
  roles: Partial<Record<RoomRole, { firstSec: number }>>;
  /** Mean encounter budget of the combat rooms the bots cleared (optional; else `generatorCombatBudget()`). */
  meanCombatBudget?: number;
}

/** The pace the harness walks with. */
export interface PaceCalibration {
  /** Human seconds per role at skill 1 (combat: at `combatRefBudget`); missing roles use the SPEC constants. */
  sec: RoleSeconds;
  /** The encounter budget `sec.combat` refers to: a combat room of budget b takes sec.combat × (6 + 3.5 b) / (6 + 3.5 ref). */
  combatRefBudget: number;
  /** true = measured role means (guard packs and stragglers included on average: no SPEC additive terms on top). */
  measured: boolean;
  source: string;
}

/** The SPEC §4.13 constants (the CI guard's fixed pace, and the harness's until B's table lands). */
export const FALLBACK_PACE: PaceCalibration = Object.freeze({
  sec: Object.freeze({ ...FALLBACK_ROLE_SEC }), combatRefBudget: MEAN_COMBAT_BUDGET, measured: false, source: 'fallback (SPEC §4.13 constants)',
}) as PaceCalibration;

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

let genBudget: number | null = null;
/**
 * Mean encounter budget of the combat rooms of a fixed generator sample: run seeds 1000–1063 × Descents I and V × floors
 * 1–3 (dungeon.sim's 64 seeds × Descents I and V, SPEC §1.4). Cached; the W0 stub gives the authored floors' mean.
 */
export function generatorCombatBudget(): number {
  if (genBudget !== null) return genBudget;
  let sum = 0, n = 0;
  for (let k = 0; k < 64; k++) for (const d of [1, 5]) for (const f of [1, 2, 3]) {
    for (const r of generateFloor(1000 + k, d, f).rooms) if (r.role === 'combat' && r.encounter) { sum += r.encounter.budget; n++; }
  }
  genBudget = n > 0 ? sum / n : MEAN_COMBAT_BUDGET;
  return genBudget;
}

/** B's `DUNGEON_PACE` as a calibration; throws when it does not fit `DungeonPaceLike` (no silent fallback). */
export function paceFromDungeonPace(t: unknown, refBudget: () => number = generatorCombatBudget): PaceCalibration {
  const fail = (why: string): never => { throw new Error(`tests/balance/dungeonPace.ts ${DUNGEON_PACE_EXPORT}: ${why} (lootPace.ts DungeonPaceLike)`); };
  if (!t || typeof t !== 'object') fail('not an object');
  const o = t as Record<string, unknown>;
  if (!positive(o.humanPace)) fail('humanPace must be a positive number');
  if (!o.roles || typeof o.roles !== 'object') fail('roles missing');
  const roles = o.roles as Record<string, unknown>;
  const human = o.humanPace as number;
  const sec: RoleSeconds = {};
  for (const r of ROLES) {
    const v = roles[r] as Record<string, unknown> | undefined;
    if (v === undefined) continue;
    if (!v || typeof v !== 'object' || !positive(v.firstSec)) fail(`roles.${r}.firstSec must be a positive number`);
    sec[r] = (v.firstSec as number) * human;
  }
  if (sec.combat === undefined) fail('roles.combat missing');
  const reported = o.meanCombatBudget;
  if (reported !== undefined && !positive(reported)) fail('meanCombatBudget must be a positive number');
  const ref = positive(reported) ? reported : refBudget();
  const refText = positive(reported) ? `B's meanCombatBudget ${ref.toFixed(2)}` : `${ref.toFixed(2)}, the generator sample's mean`;
  return { sec, combatRefBudget: ref, measured: true, source: `calibrated (dungeon.sim ${DUNGEON_PACE_EXPORT}: bot seconds × humanPace ${human}; combat measured at budget ${refText})` };
}

/** The pace for a glob of tests/balance/dungeonPace.ts: none → FALLBACK_PACE; a module → its `DUNGEON_PACE` or a throw. */
export function resolvePace(mods: Record<string, Record<string, unknown>>, refBudget?: () => number): PaceCalibration {
  const files = Object.keys(mods);
  if (files.length === 0) return FALLBACK_PACE;
  const mod = mods[files[0]];
  if (!(DUNGEON_PACE_EXPORT in mod)) {
    throw new Error(`tests/balance/dungeonPace.ts exists but exports no ${DUNGEON_PACE_EXPORT} (exports: ${Object.keys(mod).join(', ') || 'none'})`);
  }
  return paceFromDungeonPace(mod[DUNGEON_PACE_EXPORT], refBudget);
}

const B_PACE = import.meta.glob('./dungeonPace.ts', { eager: true }) as Record<string, Record<string, unknown>>;

/** The calibration in use: B's measured `DUNGEON_PACE` when tests/balance/dungeonPace.ts exists, else FALLBACK_PACE. */
export function roleSeconds(): PaceCalibration {
  return resolvePace(B_PACE);
}

// ───────────────────────────── Draws ─────────────────────────────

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

/** SPEC §4.13 combat seconds of an encounter budget at skill 1, before noise: 6 + 3.5 × budget. */
export const specCombatSec = (budget: number): number => PACE.combatBase + PACE.combatPerBudget * budget;

/**
 * Seconds of one combat encounter of `budget` for skill `s`: the SPEC formula, or with a calibration `calibrated`
 * seconds measured at `refBudget`, that time scaled by the formula's ratio (6 + 3.5 budget) / (6 + 3.5 refBudget).
 */
export function combatSec(rng: Rng, budget: number, s: number, calibrated?: number, refBudget: number = MEAN_COMBAT_BUDGET): number {
  const f = Math.max(PACE.combatMinFactor, 1 + PACE.combatNoise * normal(rng));
  const spec = specCombatSec(budget);
  const scale = calibrated !== undefined ? calibrated / specCombatSec(refBudget) : 1;
  return spec * scale * s * f;
}

/** A count with a fractional mean: ⌊m⌋ + Bernoulli(m − ⌊m⌋). */
export function fracCount(rng: Rng, mean: number): number {
  const n = Math.floor(mean);
  return n + (rng.next() < mean - n ? 1 : 0);
}

/** Seconds of one stand-in floor (the Inc 1 activity profile; kept for tests/loot-harness.test.ts). */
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
