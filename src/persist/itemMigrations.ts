/**
 * Item data migrations (SPEC §8.3; C). A content change that alters stored items bumps `ITEM_DATA_VERSION`
 * (content/items/rules.ts, A) and adds a pure step here: `ITEM_MIGRATIONS[n]` converts an item stored at
 * `defVersion` n into n + 1. Inc 1 is version 1: there is nothing to migrate yet.
 *
 * Rules: a step never deletes an item and never changes its uid; an id it does not recognise stays raw (the UI
 * shows "Unrecognised relic", no stats); an item from a NEWER build (defVersion above the target) is left as it
 * is. The profile runs `migrateItems` on every item after load (`app/profile`, which passes the target version,
 * since persist cannot import content).
 */
import type { ItemInstance } from '../sim/items/types';

/** migrations[n]: defVersion n → n + 1 (pure; returns a new item). */
export const ITEM_MIGRATIONS: Readonly<Record<number, (item: ItemInstance) => ItemInstance>> = {};

/** The item migrated up to `target` (unchanged when already there, newer, or a step is missing). */
export function migrateItem(item: ItemInstance, target: number): ItemInstance {
  let it = item;
  for (let v = it.defVersion; v < target; v++) {
    const step = ITEM_MIGRATIONS[v];
    if (!step) return it;
    it = { ...step(it), defVersion: v + 1 };
  }
  return it;
}

/** Migrate a list (same array when nothing changed). */
export function migrateItems(items: readonly ItemInstance[], target: number): ItemInstance[] {
  let changed = false;
  const out = items.map((i) => { const m = migrateItem(i, target); if (m !== i) changed = true; return m; });
  return changed ? out : (items as ItemInstance[]);
}
