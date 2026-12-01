/**
 * The loot sink a world was installed with (A's runtime state): what a real pickup in that world goes through. An
 * expedition world's sink is the session's tallying wrapper of the profile's sink (ExpeditionSession `tallied`), so a
 * test that hands an item to the hero "as a pickup" uses this, never `profile.lootSink()` directly.
 */
import { WORLDS } from '../../src/sim/loot/state';
import type { LootSink } from '../../src/sim/loot/types';
import type { World } from '../../src/sim/world';

export function worldLootSink(w: World): LootSink {
  const st = WORLDS.get(w);
  if (!st) throw new Error('worldLootSink: no loot installed in this world');
  return st.sink;
}
