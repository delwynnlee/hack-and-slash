/**
 * The committed baseline of the loot-ci guard (tests/loot-ci.test.ts; SPEC §4.13: P50 bounds ± 25 %). Owner: stream A.
 *
 * Re-baseline ONLY on purpose (a loot-rate, pace or layout change), from the numbers the failing guard prints, and
 * write the reason here and in the commit; re-run `npm run sim` so docs/LOOT_REPORT.md moves with it.
 *  - `layouts: 'w0-stub'` = the 20 CI entries resolved by the generator stub (the three authored floors) because B's
 *    `scripts/dungeon-dump.mjs` had not committed tests/fixtures/layouts/ci/*.json yet. Re-baseline when it does.
 *    loot-ci CHECKS the label: 'w0-stub' needs no committed dump and every CI layout equal to its authored fallback
 *    floor; 'dump' needs the committed dumps. `layoutsHash` (`ciLayoutsHash`) fingerprints the 20 layouts the baseline
 *    was taken on, so a real generator (before its dump), a new dump or an encounter-roster change cannot reuse it.
 *  - The guard runs with the SPEC §4.13 constant pace (not dungeon.sim's calibration) and without the C7 proxy (its
 *    estimates double the run time; loot.sim reports it), so only loot / layout / XP changes move it.
 *  - firstInterestingRareP50 and level10P50 also read stream C's `isInterestingRare` / `estimate` and XP curve.
 * 2026-11-30 (Inc 2 A, w0-stub layouts): first baseline, 2.3 s on the shared 4-CPU machine.
 * 2026-11-30 (Inc 2 A review fix): `layoutsHash` added (the same w0-stub layouts; metrics unchanged).
 * 2026-11-30 (Inc 2 integration, A+B merge): re-baselined on B's 20 committed dumps (`layouts: 'dump'`, generator after
 *   the B review fix: hash and stamp free of encounter data). Every metric was already within ± 25 % of the w0-stub
 *   baseline (largest move: embers/h −11.6 %, first interesting Rare −8.3 %); this records the real-layout numbers.
 * 2026-12-01 (Inc 3 B, GEN_VERSION 2 — R1, re-baselined by stream B for the A-lead): B's re-dump of the 20 CI layouts
 *   (every floor re-seeded by GEN_VERSION 2; floor 3 is the 5 x 5 Vigil floor ending at the antechamber, the arena not
 *   toured; the reliquary keepers of floors 2–3, ENCOUNTER_VERSION 2). Same harness settings (pool inc2, anchors off, no
 *   Vigil). Every metric moved < 8 % from the Inc 2 baseline: floor P50 +3.9 %, first Rare +7.9 %, first interesting Rare
 *   +0.2 %, Lv 10 +0.1 %, item rolls/h −2.0 %, Rares/h −0.9 %, Ash/h −2.7 %, Embers/h −3.4 %.
 */
import { hashString64 } from '../../src/core/rng';
import type { DungeonLayout } from '../../src/sim/dungeon/types';
import type { HarnessSummary } from './lootHarness';

/** Fingerprint of a layout list (its JSON): what the baseline's `layoutsHash` records. */
export const ciLayoutsHash = (layouts: readonly DungeonLayout[]): string => hashString64(JSON.stringify(layouts));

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

export const LOOT_CI_BASELINE: { layouts: 'w0-stub' | 'dump'; layoutsHash: string; date: string; metrics: Record<LootCiKey, number> } = {
  layouts: 'dump',
  layoutsHash: '08f89xo0e9wstq', // ciLayoutsHash(ciLayouts()) of B's 20 committed dumps (tests/fixtures/layouts/ci), GEN_VERSION 2
  date: '2026-12-01',
  metrics: {
    floorP50: 5.12, firstRareP50: 17.06, firstInterestingRareP50: 25.29, level10P50: 59.07,
    itemRollsPerHour: 94.4, rarePerHour: 7.1, ashPerHour: 453.4, embersPerHour: 9.35,
  },
};
