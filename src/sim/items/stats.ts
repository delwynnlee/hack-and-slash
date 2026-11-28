/**
 * Item stats: the ONE source of every number an item shows or applies (SPEC §3.5). Owner after W0: stream A.
 *
 * W0 STUB: `itemStatLines` returns an empty model and `itemModifiers` adds nothing, so a hero built from
 * items has only its base sheet until A lands the real implementation (Inc 1, day 2). Signatures are final:
 *
 *  - `itemStatLines(item)` computes the local base (weapon min/max after families 2 and 3 and enhance; armour
 *    after 40, 41 and enhance; attack speed after 22), implicits and drawbacks for the base tier, affixes,
 *    glyph bonuses by slot class and power rolls; each line with value, tier and range.
 *  - `itemModifiers(item, slot, out)` APPENDS exactly those lines as StatModifiers with source `eq:<slot>`
 *    (it never clears `out`; nothing else produces item modifiers). Pure, deterministic, no RNG.
 *
 * Consumers: C's `sim/hero/loadout.ts` (applyLoadout), C's `sim/items/estimate.ts` (Strike / Toughness),
 * A's `sim/items/describe.ts` (tooltip model), E's `ui/items/{tooltip,compare}.ts` via describe.
 */
import type { StatModifier } from '../types';
import type { EquipSlot, ItemInstance, ItemStatLines } from './types';

/** Modifier source of the item equipped in `slot` (removeBySource('eq:' + slot) on unequip). */
export function equipSource(slot: EquipSlot): string {
  return `eq:${slot}`;
}

const EMPTY_LINES: ItemStatLines = Object.freeze({ weapon: null, armour: null, block: null, lines: Object.freeze([]) }) as ItemStatLines;

/** Every number of `item` (W0 stub: an empty, frozen model). */
export function itemStatLines(item: ItemInstance): ItemStatLines {
  void item;
  return EMPTY_LINES;
}

/** Append `item`'s modifiers for `slot` to `out` with source `eq:<slot>` (W0 stub: appends nothing). */
export function itemModifiers(item: ItemInstance, slot: EquipSlot, out: StatModifier[]): void {
  void item; void slot; void out;
}
