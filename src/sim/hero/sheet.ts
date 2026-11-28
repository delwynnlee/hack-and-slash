/**
 * The hero stat sheet as pure data (SPEC §3.5). Owner: stream C.
 *
 * `heroStatSheet(level, equipped)` builds exactly the sheet `createHero` gives the entity — the M1 Revenant base
 * sheet with `HERO_SHEET_OVERRIDES` (weapon damage comes from the weapon item), the Hollow tier package (empty),
 * the `lvl` growth and every equipped item's `itemModifiers` (source `eq:<slot>`) — without a world. The
 * estimator (`sim/items/estimate.ts`, hence ProfileView and compare) uses it, so the hero card can never disagree
 * with the fighting hero. No RNG, no world, no allocation beyond the sheet.
 */
import { HERO_SHEET_OVERRIDES } from '../../content/classes/revenant';
import { EQUIP_SLOTS } from '../items/equip';
import { itemModifiers } from '../items/stats';
import type { EquipSlot, ItemInstance } from '../items/types';
import { REVENANT_BASE_STATS } from '../player/constants';
import { Stats } from '../stats';
import type { StatId, StatModifier, StatSheet } from '../types';
import { applyGrowth } from './growth';

/** Base values of the hero sheet (M1 Revenant base with the hero overrides). */
export const HERO_BASE_STATS: Readonly<Partial<Record<StatId, number>>> = Object.freeze({ ...REVENANT_BASE_STATS, ...HERO_SHEET_OVERRIDES });

/** Read-only equipped map (a missing key = an empty slot). */
export type HeroEquipped = Readonly<Partial<Record<EquipSlot, ItemInstance>>>;

/** Set the hero base values on an existing sheet (createHero: the entity came from createPlayer). */
export function applyHeroBase(stats: StatSheet): void {
  for (const k of Object.keys(HERO_SHEET_OVERRIDES) as StatId[]) stats.setBase(k, HERO_SHEET_OVERRIDES[k] ?? 0);
}

/** Append the modifiers of every equipped item (doll order) to `out`. */
export function loadoutModifiers(equipped: HeroEquipped, out: StatModifier[]): void {
  for (const slot of EQUIP_SLOTS) {
    const item = equipped[slot];
    if (item) itemModifiers(item, slot, out);
  }
}

/** The full hero sheet for a level and loadout (see module doc). */
export function heroStatSheet(level: number, equipped: HeroEquipped): Stats {
  const s = new Stats(HERO_BASE_STATS);
  applyGrowth(s, level);
  const mods: StatModifier[] = [];
  loadoutModifiers(equipped, mods);
  for (const m of mods) s.addModifier(m);
  return s;
}
