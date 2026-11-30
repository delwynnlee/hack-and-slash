/**
 * The committed baseline of the loot-ci guard (tests/loot-ci.test.ts; SPEC §4.13: P50 bounds ± 25 %). Owner: stream A.
 *
 * Re-baseline ONLY on purpose (a loot-rate, pace or layout change), from the numbers the failing guard prints, and
 * write the reason here and in the commit; re-run `npm run sim` so docs/LOOT_REPORT.md moves with it.
 *  - `layouts: 'w0-stub'` = the 20 CI entries resolved by the generator stub (the three authored floors) because B's
 *    `scripts/dungeon-dump.mjs` had not committed tests/fixtures/layouts/ci/*.json yet. Re-baseline when it does.
 *  - The guard runs with the SPEC §4.13 constant pace (not dungeon.sim's calibration) and without the C7 proxy (its
 *    estimates double the run time; loot.sim reports it), so only loot / layout / XP changes move it.
 *  - firstInterestingRareP50 and level10P50 also read stream C's `isInterestingRare` / `estimate` and XP curve.
 * 2026-11-30 (Inc 2 A, w0-stub layouts): first baseline, 2.3 s on the shared 4-CPU machine.
 */
import type { HarnessSummary } from './lootHarness';

export const LOOT_CI_KEYS = [
  'floorP50', 'firstRareP50', 'firstInterestingRareP50', 'level10P50', 'itemRollsPerHour', 'rarePerHour', 'ashPerHour', 'embersPerHour',
] as const;
export type LootCiKey = (typeof LOOT_CI_KEYS)[number];

/** The guarded numbers of one summary (minutes of play for the P50s). */
export function lootCiMetrics(s: HarnessSummary): Record<LootCiKey, number | null> {
  return {
    floorP50: s.pct.floor[1], firstRareP50: s.pct.firstRare[1], firstInterestingRareP50: s.pct.firstInterestingRare[1],
    level10P50: s.pct.level10[1], itemRollsPerHour: s.itemRollsPerHour, rarePerHour: s.rarePerHour, ashPerHour: s.ashPerHour,
    embersPerHour: s.embersPerHour,
  };
}

export const LOOT_CI_BASELINE: { layouts: 'w0-stub' | 'dump'; date: string; metrics: Record<LootCiKey, number> } = {
  layouts: 'w0-stub',
  date: '2026-11-30',
  metrics: {
    floorP50: 4.5, firstRareP50: 15.35, firstInterestingRareP50: 27.5, level10P50: 59.8,
    itemRollsPerHour: 98.7, rarePerHour: 7.65, ashPerHour: 464.5, embersPerHour: 10.93,
  },
};
