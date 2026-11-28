/**
 * `isInterestingRare(item, hero)` (SPEC §4.6): one pure function for the anchor, the harness, telemetry and
 * the UI. Owner after W0: stream C.
 *
 * Rule (C implements): rarity 'rare'; `requiredLevel ≤ hero.level`; ≥ 2 families from the Revenant useful list
 * (content/loot/rules.ts); and Strike or Toughness ≥ +3 % (via `estimate`) versus the item in that slot. An
 * EMPTY slot compares against the starter baseline (`STARTER_BASELINE`: a Common tier-I item of the slot's
 * baseline family at item level 1 with no affixes), never against nothing; rings compare against the weaker
 * equipped ring.
 *
 * W0 STUB: always false (no item is interesting until C lands it).
 */
import type { EquippedItems } from './estimate';
import type { ItemInstance } from './types';

export interface InterestingHero { level: number; equipped: EquippedItems; areaLevel: number }

export function isInterestingRare(item: ItemInstance, hero: InterestingHero): boolean {
  void item; void hero;
  return false;
}
