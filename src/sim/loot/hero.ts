/**
 * What the loot runtime reads from the hero entity at roll time (SPEC §4.2 LootRollCtx: "read from the hero
 * entity at roll time; level-ups and equips mid-world count"). Owner: stream A.
 *
 * The equipped map is read from `e.data[HERO_EQUIPPED_KEY]`, which C's `sim/hero/loadout.ts applyLoadout` is
 * requested to set (A's report, REQUEST to C). Without it the hero counts as wearing the starter kit (a Common
 * two-hander, every other slot empty), which is exact for a fresh hero.
 */
import { loadoutSummary } from '../items/equip';
import type { EquippedMap } from '../items/equip';
import type { LoadoutSummary } from './types';
import type { Entity } from '../types';

/** `Entity.data` key of the hero's equipped map (Readonly<Partial<Record<EquipSlot, ItemInstance>>>). */
export const HERO_EQUIPPED_KEY = 'hero.equipped';

/** The hero's equipped items, or undefined when the hero entity does not publish them. */
export function heroEquipped(e: Entity): EquippedMap | undefined {
  const v = e.data[HERO_EQUIPPED_KEY];
  return v && typeof v === 'object' ? (v as EquippedMap) : undefined;
}

const STARTER_SUMMARY: LoadoutSummary = Object.freeze({
  weaponHands: 2, offhand: null,
  slotsEmpty: Object.freeze(['offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2']) as LoadoutSummary['slotsEmpty'],
  slotsCommon: Object.freeze(['weapon']) as LoadoutSummary['slotsCommon'],
}) as LoadoutSummary;

/** Loadout summary of the hero (starter kit when the entity does not publish its equipped map). */
export function heroLoadout(e: Entity): LoadoutSummary {
  const eq = heroEquipped(e);
  return eq ? loadoutSummary(eq) : STARTER_SUMMARY;
}

/**
 * Monster XP (SPEC §5.2): `baseXp × (1 + 0.12 (a − 1)) × gap`, `gap = max(0.25, 1 − 0.08 × max(0, |L − a| − 3))`.
 * `baseXp` is `Entity.xp` (base × elite multiplier). Granted by the runtime through C's `grantXp` on the same two
 * paths as drops, once per source key per run.
 */
export function killXp(baseXp: number, heroLevel: number, areaLevel: number): number {
  if (!(baseXp > 0)) return 0;
  const gap = Math.max(0.25, 1 - 0.08 * Math.max(0, Math.abs(heroLevel - areaLevel) - 3));
  return baseXp * (1 + 0.12 * (areaLevel - 1)) * gap;
}
