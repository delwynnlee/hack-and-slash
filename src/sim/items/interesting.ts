/**
 * `isInterestingRare(item, hero)` (SPEC §4.6): one pure function for the anchor, the harness, telemetry and
 * the UI, plus the compare helpers ProfileView's compare uses (so a ▲ marker and the interesting-Rare rule can
 * never disagree). Owner: stream C. Pure, no RNG.
 *
 * Rule: rarity 'rare'; not veiled; `requiredLevel ≤ hero.level`; ≥ 2 DISTINCT affix families from the Revenant
 * useful list (content/loot/rules.ts USEFUL_FAMILIES); and Strike or Toughness ≥ +3 % (`estimate`) versus what
 * the item replaces:
 *  - an EMPTY slot compares against the starter baseline (`STARTER_BASELINE`: a Common tier-I item of the slot's
 *    baseline family at item level 1 with no affixes, A's `baselineItem`), never against nothing;
 *  - a ring compares against the weaker equipped ring (`weakerRingSlot`: an empty ring slot first, else the
 *    ring whose replacement by its baseline costs the least);
 *  - a two-hander compares against weapon + off-hand together (the off-hand leaves with it);
 *  - an off-hand while a two-hander is worn cannot be equipped and is never interesting.
 */
import { STARTER_BASELINE, USEFUL_FAMILIES } from '../../content/loot/rules';
import { baseDef } from './catalog';
import { equipSlotsFor, isTwoHandedItem } from './equip';
import type { EquippedItems } from './estimate';
import { estimate, relDelta } from './estimate';
import { baselineItem } from './roll';
import type { EquipSlot, ItemInstance } from './types';

export interface InterestingHero { level: number; equipped: EquippedItems; areaLevel: number }

/** A Strike or Toughness gain of at least this fraction makes a qualifying Rare interesting (and a ▲ upgrade). */
export const INTERESTING_GAIN = 0.03;
/** At least this many distinct useful families. */
export const INTERESTING_USEFUL = 2;

const baselineCache = new Map<EquipSlot, ItemInstance>();

/** The starter-baseline item of a slot (cached; never equipped, never stored). */
export function slotBaseline(slot: EquipSlot): ItemInstance {
  let it = baselineCache.get(slot);
  if (!it) {
    it = baselineItem(STARTER_BASELINE[slot]);
    baselineCache.set(slot, it);
  }
  return it;
}

/** `equipped` with the slot's starter baseline filled in when the slot is empty. */
export function withBaseline(equipped: EquippedItems, slot: EquipSlot): Partial<Record<EquipSlot, ItemInstance>> {
  const out: Partial<Record<EquipSlot, ItemInstance>> = { ...equipped };
  if (!out[slot]) out[slot] = slotBaseline(slot);
  return out;
}

/** The loadout after putting `item` into `slot` (a two-hander in the weapon slot takes the off-hand with it). */
export function loadoutWith(equipped: EquippedItems, item: ItemInstance, slot: EquipSlot): Partial<Record<EquipSlot, ItemInstance>> {
  const out: Partial<Record<EquipSlot, ItemInstance>> = { ...equipped };
  for (const s of Object.keys(out) as EquipSlot[]) if (out[s]?.uid === item.uid) delete out[s];
  out[slot] = item;
  if (slot === 'weapon' && isTwoHandedItem(item)) delete out.offhand;
  return out;
}

/** Combined score of a loadout change (sum of the relative Strike and Toughness changes). */
function score(level: number, before: EquippedItems, after: EquippedItems, areaLevel: number): number {
  const a = estimate(level, after, areaLevel);
  const b = estimate(level, before, areaLevel);
  return relDelta(a.strike, b.strike) + relDelta(a.toughness, b.toughness);
}

/**
 * The weaker ring slot: an empty ring slot (ring1 first), else the ring whose replacement by the ring baseline
 * loses the least (ties: ring1).
 */
export function weakerRingSlot(level: number, equipped: EquippedItems, areaLevel: number): 'ring1' | 'ring2' {
  if (!equipped.ring1) return 'ring1';
  if (!equipped.ring2) return 'ring2';
  const base = slotBaseline('ring1');
  const loss1 = score(level, equipped, { ...equipped, ring1: base }, areaLevel);
  const loss2 = score(level, equipped, { ...equipped, ring2: base }, areaLevel);
  return loss2 > loss1 ? 'ring2' : 'ring1';
}

/** The slot a compare uses for `item` (rings: the weaker ring); null for an unknown base. */
export function compareSlot(item: ItemInstance, hero: InterestingHero): EquipSlot | null {
  const slots = equipSlotsFor(item);
  if (slots.length === 0) return null;
  if (slots.length > 1) return weakerRingSlot(hero.level, hero.equipped, hero.areaLevel);
  return slots[0];
}

/** The "before" side of a compare into `slot`: the loadout with the slot's baseline filled in when empty. */
export function compareBefore(slot: EquipSlot, hero: InterestingHero): { strike: number; toughness: number } {
  return estimate(hero.level, withBaseline(hero.equipped, slot), hero.areaLevel);
}

/**
 * Strike / Toughness deltas (fractions) of equipping `item` into `slot`, against the baseline for an empty slot.
 * `before` may be passed when the caller already has `compareBefore(slot, hero)` (ProfileView caches it per slot).
 */
export function compareDeltas(item: ItemInstance, slot: EquipSlot, hero: InterestingHero, before?: { strike: number; toughness: number }): { strike: number; toughness: number } {
  before ??= compareBefore(slot, hero);
  const after = estimate(hero.level, loadoutWith(hero.equipped, item, slot), hero.areaLevel);
  return { strike: relDelta(after.strike, before.strike), toughness: relDelta(after.toughness, before.toughness) };
}

/**
 * Verdict of a compare (SPEC §7.4 markers): 'upgrade' = one axis ≥ +threshold and none ≤ −threshold; 'mixed' =
 * both; 'downgrade' = only a loss; else 'same'. The one source of the ▲ rule (meta/view.ts `verdictOf` and the
 * opening urn's first-runs check in sim/loot/drops.ts use it).
 */
export function compareVerdict(strike: number, toughness: number, threshold = INTERESTING_GAIN): 'upgrade' | 'mixed' | 'downgrade' | 'same' {
  const up = Math.max(strike, toughness) >= threshold - 1e-12;
  const down = Math.min(strike, toughness) <= -threshold + 1e-12;
  if (up && !down) return 'upgrade';
  if (up && down) return 'mixed';
  if (down) return 'downgrade';
  return 'same';
}

/** Distinct useful families on the item. */
export function usefulFamilyCount(item: ItemInstance): number {
  const seen = new Set<string>();
  for (const a of item.affixes) if (USEFUL_FAMILIES.includes(a.family)) seen.add(a.family);
  return seen.size;
}

export function isInterestingRare(item: ItemInstance, hero: InterestingHero): boolean {
  if (item.rarity !== 'rare' || item.veiled) return false;
  if (item.requiredLevel > hero.level) return false;
  if (!baseDef(item.baseId)) return false;
  if (usefulFamilyCount(item) < INTERESTING_USEFUL) return false;
  const slot = compareSlot(item, hero);
  if (!slot) return false;
  if (slot === 'offhand' && hero.equipped.weapon && isTwoHandedItem(hero.equipped.weapon)) return false;
  const d = compareDeltas(item, slot, hero);
  return d.strike >= INTERESTING_GAIN - 1e-12 || d.toughness >= INTERESTING_GAIN - 1e-12;
}
