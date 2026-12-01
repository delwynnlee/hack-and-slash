/**
 * `npm run sim` — dungeon.sim (SPEC §1.4, §12.3; M2_PLAN §3.7 C7): bots play generated floors in the chamber presentation
 * (tests/balance/dungeonRun.ts) and the floor time is asserted: bot seconds × 1.3 (human pace) P50 ≤ 5:00 and P90 ≤ 6:30
 * on Descents I and V. It also writes tests/balance/dungeonPace.ts — the measured per-role room seconds A's loot.sim
 * imports (lead ruling after W0: a typed object generated here and committed, never hand-copied).
 *
 * Environment: DUNGEON_SEEDS (default 64 per Descent; floor = 1 + seed mod 3), DUNGEON_BOT (default 'reactive'),
 * DUNGEON_PACE_OUT (default tests/balance/dungeonPace.ts; '-' = do not write).
 *
 * Calibration (review B-7): the SPEC bounds are upper bounds, so a floor far SHORTER than the 5:00 target passes them. The
 * sim therefore also prints a LOW-PACE WARNING when the human P50 is under 3:30 (`LOW_PACE_WARN_SEC`) and writes the
 * human estimates, the targets and that warning into dungeonPace.ts, so a consumer (A's loot.sim per-hour rates) sees the
 * gap instead of inheriting it silently. It is a warning, not a failure: what closes the gap (the recipe, the human-pace
 * factor or the report v3 floor times, SPEC §1.4) is a lead / owner decision. dungeonRun.ts lists what the bot does not
 * model (loot pickup and decisions above all).
 */
import { expect, it } from 'vitest';
import { generateFloor } from '../../src/sim/dungeon/generate';
import type { BotName } from './bots';
import { LOW_PACE_WARN_SEC, TARGET_FLOOR_SEC, runFloor } from './dungeonRun';
import type { FloorRunResult } from './dungeonRun';
import { env, writeTextFile } from './env';

/** Human pace (SPEC §1.4): bot × 1.3. */
export const HUMAN_PACE = 1.3;
const SEEDS = Math.max(1, Number(env.DUNGEON_SEEDS ?? 64) | 0);
const BOT = (env.DUNGEON_BOT ?? 'reactive') as BotName;
const OUT = env.DUNGEON_PACE_OUT ?? 'tests/balance/dungeonPace.ts';

const pct = (xs: readonly number[], p: number): number => {
  const s = xs.slice().sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
};
const mean = (xs: readonly number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
const r1 = (x: number): number => Math.round(x * 10) / 10;

it(`dungeon.sim: ${SEEDS} seeds x Descents I and V, floor time P50 <= 5:00 and P90 <= 6:30 (bot x ${HUMAN_PACE})`, async () => {
  const t0 = performance.now();
  const runs: FloorRunResult[] = [];
  const lines: string[] = [];
  for (const descent of [1, 5]) {
    const mine: FloorRunResult[] = [];
    for (let s = 1; s <= SEEDS; s++) {
      const floor = 1 + (s % 3);
      const l = generateFloor(1000 + s, descent, floor);
      mine.push(runFloor(BOT, l, s, { secret: s % 5 < 3 }));
    }
    runs.push(...mine);
    const sec = mine.map((r) => r.seconds * HUMAN_PACE);
    lines.push(`Descent ${descent}: floors ${mine.length}, done ${mine.filter((r) => r.done).length}, stuck ${mine.filter((r) => r.stuck).length}, `
      + `timed out ${mine.filter((r) => r.timedOut).length}, deaths ${mine.reduce((k, r) => k + r.deaths, 0)}, `
      + `floor time P50 ${r1(pct(sec, 0.5))} s, P90 ${r1(pct(sec, 0.9))} s, mean kills ${r1(mean(mine.map((r) => r.kills)))}, `
      + `unplanned trapdoor exits ${mine.reduce((k, r) => k + r.unplannedTrapdoorExits, 0)} (after the ladder ${mine.reduce((k, r) => k + r.ladderRefalls, 0)})`);
    (descent === 1 ? stats1 : stats5).push(...sec);
  }
  // Per-role room seconds (first visits; revisits = backtracking) for A's pace model.
  const roles = ['entry', 'combat', 'elite', 'treasure', 'transit', 'font', 'exit', 'secret'] as const;
  const pace: Record<string, { firstSec: number; firstP90: number; revisitSec: number; n: number }> = {};
  // Floor 3's exit is the antechamber under GEN_VERSION 2 (Inc 3): its visits count as the 'exit' role here (the pace
  // file's role keys are A's contract; the antechamber ends the floor exactly as the stairs / the sealed gate did).
  const roleOf = (v: { role: string }): string => (v.role === 'antechamber' ? 'exit' : v.role);
  for (const role of roles) {
    const first = runs.flatMap((r) => r.visits.filter((v) => roleOf(v) === role && v.first).map((v) => v.sec));
    const again = runs.flatMap((r) => r.visits.filter((v) => roleOf(v) === role && !v.first).map((v) => v.sec));
    pace[role] = { firstSec: r1(mean(first)), firstP90: r1(pct(first, 0.9)), revisitSec: r1(mean(again)), n: first.length };
  }
  const floorSec = runs.map((r) => r.seconds);
  const humanP50 = r1(pct(floorSec, 0.5) * HUMAN_PACE), humanP90 = r1(pct(floorSec, 0.9) * HUMAN_PACE);
  const lowPaceWarning = humanP50 < LOW_PACE_WARN_SEC
    ? `human P50 ${humanP50} s is under ${LOW_PACE_WARN_SEC} s (target ${TARGET_FLOOR_SEC.p50} s, ratio ${(TARGET_FLOOR_SEC.p50 / humanP50).toFixed(2)}x): `
      + 'per-hour rates derived from these seconds run that much above the SPEC 1.4 / 4.12 activity profile; loot pickup and decisions are not modelled'
    : null;
  const summary = {
    bot: BOT, seeds: SEEDS, humanPace: HUMAN_PACE, floors: runs.length,
    botFloorSecP50: r1(pct(floorSec, 0.5)), botFloorSecP90: r1(pct(floorSec, 0.9)),
    swapsPerFloor: r1(mean(runs.map((r) => r.swaps))), killsPerFloor: r1(mean(runs.map((r) => r.kills))),
    deathsPerFloor: Math.round(mean(runs.map((r) => r.deaths)) * 1000) / 1000,
    humanFloorSecP50: humanP50, humanFloorSecP90: humanP90, targetFloorSecP50: TARGET_FLOOR_SEC.p50, targetFloorSecP90: TARGET_FLOOR_SEC.p90,
    lowPaceWarning,
  };
  const wall = (performance.now() - t0) / 1000;
  const report = [`dungeon.sim (${BOT}, ${SEEDS} seeds per Descent, ${r1(wall)} s wall)`, ...lines,
    ...roles.map((k) => `  ${k.padEnd(9)} first ${pace[k].firstSec} s (P90 ${pace[k].firstP90}) revisit ${pace[k].revisitSec} s  n ${pace[k].n}`),
    `  per floor: swaps ${summary.swapsPerFloor}, kills ${summary.killsPerFloor}, deaths ${summary.deathsPerFloor}`,
    ...(lowPaceWarning ? [`  LOW-PACE WARNING: ${lowPaceWarning}`] : [])].join('\n');
  console.log(report);
  if (OUT !== '-' && SEEDS >= 64) await writeTextFile(OUT, paceModule(summary, pace));
  for (const sec of [stats1, stats5]) {
    expect(pct(sec, 0.5), 'P50').toBeLessThanOrEqual(TARGET_FLOOR_SEC.p50);
    expect(pct(sec, 0.9), 'P90').toBeLessThanOrEqual(TARGET_FLOOR_SEC.p90);
  }
  expect(runs.filter((r) => !r.done).length, 'floors not finished').toBe(0);
  // QA Q1/Q22: the ladder never drops the hero straight back through the trapdoor. (Other unplanned trapdoor exits, a
  // door-to-door walk across the open hatch on a later visit, are printed above, not asserted: the hatch is a visible exit.)
  expect(runs.reduce((k, r) => k + r.ladderRefalls, 0), 'trapdoor exits right after a ladder arrival').toBe(0);
});

const stats1: number[] = [];
const stats5: number[] = [];

function paceModule(summary: Record<string, unknown>, pace: Record<string, unknown>): string {
  return `/**
 * GENERATED by tests/balance/dungeon.sim.ts (stream B; \`npm run sim\`) — do not edit by hand. Measured Ossuary room seconds
 * for A's loot.sim pace model (lead ruling after the Inc 2 W0: imported, never hand-copied). Bot seconds (multiply by
 * \`humanPace\` for the human estimate); first visits include the walk to the next door; revisits are backtracking.
 * Not modelled: loot pickup and item decisions (no loot runtime), banners, hesitation. \`lowPaceWarning\` (non-null) says
 * the measured floor is far shorter than the SPEC 1.4 target: per-hour rates built on these seconds run high by about
 * \`targetFloorSecP50 / humanFloorSecP50\` (review B-7; the fields after \`deathsPerFloor\` are optional for older readers).
 */
export interface DungeonPaceRole { firstSec: number; firstP90: number; revisitSec: number; n: number }
export interface DungeonPace {
  bot: string; seeds: number; humanPace: number; floors: number; botFloorSecP50: number; botFloorSecP90: number;
  swapsPerFloor: number; killsPerFloor: number; deathsPerFloor: number;
  humanFloorSecP50?: number; humanFloorSecP90?: number; targetFloorSecP50?: number; targetFloorSecP90?: number;
  lowPaceWarning?: string | null;
  roles: Record<'entry' | 'combat' | 'elite' | 'treasure' | 'transit' | 'font' | 'exit' | 'secret', DungeonPaceRole>;
}

export const DUNGEON_PACE: DungeonPace = ${JSON.stringify({ ...summary, roles: pace }, null, 2)};
`;
}
