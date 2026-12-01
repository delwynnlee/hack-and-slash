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
 * 2026-12-01 (M2 Inc 3 A-lead, harness v2): RE-BASELINED ON PURPOSE. Reason: the guard now runs the C2 settings (pool
 *   'inc3' explicitly per R2, the played-time anchors live — ANCHORS_LIVE true —, the Ashen Vigil modelled after floor 3)
 *   and the Inc 3 tuning knobs (the Ossuary's rareMinArea 4 → 5, legendaryMinPlaySec 20 → 25 min; GAME_BALANCE §8.2),
 *   and it guards one more number, the first Legendary P50. Same 20 dumps (layoutsHash unchanged), same SPEC pace.
 *   Moves against the Inc 2 baseline: first Rare +21.6 % (the Ossuary Rare gate), Embers/h +79 % (Vigil kills), Rare/h
 *   +39 % and item rolls/h +7 % (the Vigil's 4–5 rolls at Rare × 2.5), level 10 −10 % (Vigil XP).
 * 2026-12-01 (Inc 3 B, on top of the A-lead's harness v2 baseline; re-baselined by stream B, R1): B's re-dump of the 20
 *   CI layouts with GEN_VERSION 2 (every floor re-seeded; floor 3 is the 5 x 5 Vigil floor ending at the antechamber, beside
 *   the arena) and ENCOUNTER_VERSION 2 (the reliquary keepers of floors 2–3). Same harness v2 settings (pool inc3, anchors
 *   live, the Vigil modelled), same SPEC pace. Every metric within 5 % of the harness v2 baseline: floor P50 +4.6 %, first
 *   Rare +2.6 %, first interesting Rare −1.6 %, first Legendary +2.9 %, Lv 10 +1.0 %, item rolls/h −1.9 %, Rares/h −1.4 %,
 *   Ash/h −2.8 %, Embers/h −3.8 %.
 */
import { hashString64 } from '../../src/core/rng';
import type { DungeonLayout } from '../../src/sim/dungeon/types';
import type { HarnessSummary } from './lootHarness';

/** Fingerprint of a layout list (its JSON): what the baseline's `layoutsHash` records. */
export const ciLayoutsHash = (layouts: readonly DungeonLayout[]): string => hashString64(JSON.stringify(layouts));

export const LOOT_CI_KEYS = [
  'floorP50', 'firstRareP50', 'firstInterestingRareP50', 'firstLegendaryP50', 'level10P50', 'itemRollsPerHour', 'rarePerHour', 'ashPerHour',
  'embersPerHour',
] as const;
export type LootCiKey = (typeof LOOT_CI_KEYS)[number];

/** The guarded numbers of one summary (minutes of play for the P50s). */
export function lootCiMetrics(s: HarnessSummary): Record<LootCiKey, number | null> {
  return {
    floorP50: s.pct.floor[1], firstRareP50: s.pct.firstRare[1], firstInterestingRareP50: s.pct.firstInterestingRare[1],
    firstLegendaryP50: s.pct.firstLegendary[1],
    level10P50: s.pct.level10[1], itemRollsPerHour: s.itemRollsPerHour, rarePerHour: s.rarePerHour, ashPerHour: s.ashPerHour,
    embersPerHour: s.embersPerHour,
  };
}

export const LOOT_CI_BASELINE: { layouts: 'w0-stub' | 'dump'; layoutsHash: string; date: string; metrics: Record<LootCiKey, number> } = {
  layouts: 'dump',
  layoutsHash: '08f89xo0e9wstq', // ciLayoutsHash(ciLayouts()) of B's 20 committed dumps (tests/fixtures/layouts/ci), GEN_VERSION 2
  date: '2026-12-01',
  metrics: {
    floorP50: 5.15, firstRareP50: 19.72, firstInterestingRareP50: 26.71, firstLegendaryP50: 53.73, level10P50: 53.58,
    itemRollsPerHour: 101.12, rarePerHour: 9.84, ashPerHour: 510.0, embersPerHour: 16.7,
  },
};
