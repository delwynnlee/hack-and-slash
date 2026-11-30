/**
 * Pace model of the loot harness (SPEC §4.13, r2 constants) [est]. Owner: stream A. Pure, seeded (core Rng).
 *
 * Every constant below is the SPEC §4.13 text, kept in one table so the report prints it next to measured values.
 *
 * Calibration (lead ruling, Inc 2): stream B's `tests/balance/dungeon.sim.ts` writes the MEASURED per-role clear seconds
 * (bot × 1.3 human pace) as a typed object in `tests/balance/dungeonPace.ts` (generated, committed). This module loads
 * that file when it exists (`import.meta.glob`, so the harness compiles and runs before B's file lands) and otherwise
 * uses `FALLBACK_ROLE_SEC`, the SPEC §4.13 constants. Accepted shape of B's export (any export name): an object whose
 * values are seconds per `RoomRole` — `{ combat: 31.2, elite: 44.0, … }` — or that object under a `clearSec` key
 * (`{ clearSec: { combat: … }, … }`). A role value is a number or `{ mean: number }` / `{ p50: number }`. Combat seconds are
 * for the mean combat budget `MEAN_COMBAT_BUDGET` and scale with the room's budget as the SPEC formula does. The report
 * says which source was used ("calibrated (dungeon.sim)" or "fallback (SPEC §4.13 constants)").
 */
import type { Rng } from '../../src/core/rng';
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

function roleValue(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    for (const k of ['mean', 'p50', 'sec']) if (typeof o[k] === 'number' && Number.isFinite(o[k]) && (o[k] as number) > 0) return o[k] as number;
  }
  return null;
}

/** Read a per-role seconds table out of an arbitrary module export (see module doc); null when it does not fit. */
export function adaptRoleSeconds(v: unknown): RoleSeconds | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const src = o.clearSec && typeof o.clearSec === 'object' ? (o.clearSec as Record<string, unknown>) : o;
  const out: RoleSeconds = {};
  let n = 0;
  for (const r of ROLES) {
    const x = roleValue(src[r]);
    if (x !== null) { out[r] = x; n++; }
  }
  return n > 0 && out.combat !== undefined ? out : null;
}

const B_PACE = import.meta.glob('./dungeonPace.ts', { eager: true }) as Record<string, Record<string, unknown>>;

/** The calibration in use: B's measured table when tests/balance/dungeonPace.ts exists and fits, else the fallback. */
export function roleSeconds(): { sec: RoleSeconds; source: 'calibrated (dungeon.sim)' | 'fallback (SPEC §4.13 constants)' } {
  for (const mod of Object.values(B_PACE)) {
    for (const v of Object.values(mod)) {
      const t = adaptRoleSeconds(v);
      if (t) return { sec: t, source: 'calibrated (dungeon.sim)' };
    }
  }
  return { sec: { ...FALLBACK_ROLE_SEC }, source: 'fallback (SPEC §4.13 constants)' };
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

/** Seconds of one combat encounter of `budget` for skill `s` (SPEC formula; `perBudgetScale` = calibrated / fallback). */
export function combatSec(rng: Rng, budget: number, s: number, calibrated?: number): number {
  const f = Math.max(PACE.combatMinFactor, 1 + PACE.combatNoise * normal(rng));
  const spec = PACE.combatBase + PACE.combatPerBudget * budget;
  const scale = calibrated !== undefined ? calibrated / FALLBACK_ROLE_SEC.combat : 1;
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
