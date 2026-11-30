/**
 * C7 decision (b), "two competing upgrades" (SPEC §9 r2): two upgrades for one slot found on the same floor, both
 * beating the equipped item; one is equipped, the other kept or salvaged. Pure; the InventoryScreen logs the decision
 * (QA Q12: before this, nothing in the game emitted kind 'competing', while the loot harness's C7 proxy counted it).
 *
 * The rule follows the harness proxy (tests/balance/lootHarness.ts `noteDecision`) so the device line and the harness
 * line stay comparable: both items Magic or better, both from the same Ossuary Descent and floor, and both beat the worn
 * item on Strike + Toughness (sum of the relative deltas > 0, the harness's test).
 *
 * Approximations, from what the ProfileView carries (no save-schema change):
 *  - "The same floor of this run": `acquired.descent` and `acquired.floor` are equal and the two items were rolled
 *    within COMPETING_FLOOR_WINDOW_SEC of hero play time (`acquired.playSec` is HeroDoc.playSec, monotonic). Items carry
 *    no run id, so two expeditions through the same floor less than that much play apart (an abandon and an immediate
 *    restart) can still pair.
 *  - "Beats the item worn when the first of them arrived": the harness compares against the loadout at the floor's
 *    start; the view only knows the current loadout, so both are compared against the item worn at the moment of the
 *    equip (before it).
 */
import { RARITY_LABELS } from '../../content/items/names';
import type { CompareModel, ProfileView } from '../../meta/types';
import { itemTitle } from '../../sim/items/describe';
import type { EquipSlot, ItemInstance } from '../../sim/items/types';
import { fitsSlot } from './grid';

/** Hero play time (s) within which two finds of one Descent and floor count as one floor of one run (P90 floor ≤ 6:30). */
export const COMPETING_FLOOR_WINDOW_SEC = 900;

/** Both found on the same Ossuary Descent and floor, within one floor's play time of each other (see module doc). */
export function sameFloorFinds(a: ItemInstance, b: ItemInstance): boolean {
  const x = a.acquired, y = b.acquired;
  return x.areaId === 'ossuary' && y.areaId === 'ossuary'
    && x.descent !== undefined && x.descent === y.descent
    && x.floor !== undefined && x.floor === y.floor
    && Math.abs(x.playSec - y.playSec) <= COMPETING_FLOOR_WINDOW_SEC;
}

/** The harness's "beats the worn item": Strike + Toughness deltas sum above zero, and nothing blocks the equip. */
export function beatsWorn(c: Pick<CompareModel, 'strikeDelta' | 'toughnessDelta' | 'blocked'> | null): boolean {
  return !!c && c.blocked === null && c.strikeDelta + c.toughnessDelta > 0;
}

export interface CompetingFind { other: ItemInstance; otherCompare: CompareModel }

/**
 * The strongest other bag item competing with `item` for `c.slot` (read from the view BEFORE the equip), or null.
 * `item` is the bag item about to be equipped and `c` its compare for that slot.
 */
export function competingFind(v: ProfileView, item: ItemInstance, c: CompareModel): CompetingFind | null {
  if (item.rarity === 'common' || !beatsWorn(c)) return null;
  const slot: EquipSlot = c.slot;
  let best: CompetingFind | null = null;
  let bestScore = 0;
  for (const other of v.bag) {
    if (!other || other.uid === item.uid || other.rarity === 'common' || !fitsSlot(other, slot) || !sameFloorFinds(item, other)) continue;
    const oc = v.compare(other.uid, slot);
    if (!oc || !beatsWorn(oc)) continue;
    const score = oc.strikeDelta + oc.toughnessDelta;
    if (score > bestScore) { best = { other, otherCompare: oc }; bestScore = score; }
  }
  return best;
}

/** Order-free key of a pair (one 'competing' equip per pair). */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
const nameOf = (it: ItemInstance): string => `${RARITY_LABELS[it.rarity]} ${itemTitle(it)} (ilvl ${it.itemLevel})`;

/** One decision-log line: "equipped Magic Kettle Hat (ilvl 5) over Magic Iron Cap (ilvl 4): two upgrades from Descent I, floor 2". */
export function competingText(action: 'equip' | 'salvage', item: ItemInstance, other: ItemInstance): string {
  const d = item.acquired.descent ?? 0;
  const where = `Descent ${ROMAN[d] ?? d}, floor ${item.acquired.floor ?? '?'}`;
  return action === 'equip'
    ? `equipped ${nameOf(item)} over ${nameOf(other)}: two upgrades from ${where}`
    : `salvaged ${nameOf(item)} after equipping ${nameOf(other)}: two upgrades from ${where}`;
}
