/**
 * The fixed layout set of A's `loot-ci` guard (SPEC §4.13: 200 players × 2 h on 20 committed layouts, ≤ 10 s, P50
 * bounds ± 25 %). Seeded by the lead at the Inc 2 W0 delta so A's baselines and B's dump agree on WHICH floors;
 * OWNER AFTER W0: stream B (`tests/fixtures/layouts/**`; B's `scripts/dungeon-dump.mjs` writes the JSON files).
 *
 *  - `CI_LAYOUT_SET`: exactly 20 (runSeed, descent, floor) entries — runSeeds 101–120, Descents I–V and floors 1–3 in
 *    turn, so every Descent and floor index appears. Changing the set is a lead decision (A re-baselines).
 *  - `ciLayouts()`: the committed `ci/<k>.json` dumps (k = 01..20, sorted) when they exist — written by B's dump and
 *    refreshed only with GEN_VERSION —, else (until the dump first runs) `generateFloor` of each entry, which is the W0
 *    stub (the authored floors with the entry's seed and Descent). A's loot-ci baselines taken on the stub layouts
 *    must be re-taken once the real dumps are committed.
 */
import { generateFloor } from '../../../../src/sim/dungeon/generate';
import type { DungeonLayout } from '../../../../src/sim/dungeon/types';

export interface CiLayoutEntry { runSeed: number; descent: number; floor: 1 | 2 | 3 }

export const CI_LAYOUT_SET: readonly CiLayoutEntry[] = Object.freeze(Array.from({ length: 20 }, (_, k): CiLayoutEntry => ({
  runSeed: 101 + k, descent: 1 + (k % 5), floor: (1 + (k % 3)) as 1 | 2 | 3,
})));

const DUMPS = import.meta.glob('./*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

/** The 20 loot-ci layouts (committed dumps, else the generator of each entry; see the module doc). */
export function ciLayouts(): DungeonLayout[] {
  const files = Object.keys(DUMPS).sort();
  if (files.length > 0) return files.map((f) => JSON.parse(JSON.stringify(DUMPS[f])) as DungeonLayout);
  return CI_LAYOUT_SET.map((e) => generateFloor(e.runSeed, e.descent, e.floor));
}
