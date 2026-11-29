/**
 * The hero stat sheet as pure data (SPEC §3.5). Owner: stream C.
 *
 * `heroStatSheet(level, equipped)` builds exactly the sheet `createHero` gives the entity — the M1 Revenant base
 * sheet with `HERO_SHEET_OVERRIDES` (weapon damage comes from the weapon item), the Hollow tier package (empty),
 * the `lvl` growth and every equipped item's `itemModifiers` (source `eq:<slot>`) — without a world. The
 * estimator (`sim/items/estimate.ts`, hence ProfileView and compare) uses it, so the hero card can never disagree
 * with the fighting hero. No RNG, no world, no allocation beyond the sheet.
 *
 * Without a weapon item (the profile never builds one — the weapon slot is never empty — but test worlds and the
 * W0-era callers pass `equipped: {}`) the overrides are NOT applied: the hero then swings the M1 Rusted Greatsword
 * numbers of the base sheet (9–15), exactly as the W0 stub did, instead of hitting for 0.
 */
import { HERO_SHEET_OVERRIDES } from '../../content/classes/revenant';
import { baseDef } from '../items/catalog';
import { EQUIP_SLOTS } from '../items/equip';
import { itemModifiers } from '../items/stats';
import type { EquipSlot, ItemInstance } from '../items/types';
import { REVENANT_BASE_STATS } from '../player/constants';
import { Stats } from '../stats';
import type { StatId, StatModifier, StatSheet } from '../types';
import { applyGrowth } from './growth';

/** Base values of the hero sheet (M1 Revenant base with the hero overrides). */
export const HERO_BASE_STATS: Readonly<Partial<Record<StatId, number>>> = Object.freeze({ ...REVENANT_BASE_STATS, ...HERO_SHEET_OVERRIDES });

/**
 * The worn weapon gives weapon damage: there is one AND this build knows its base. A weapon of a base from a newer
 * build ("Unrecognised relic", kept raw) has no stats here; counting it as a weapon would set the overrides with
 * nothing adding damage, and the hero would swing for 0. It counts as no weapon instead (Inc 1 fixer).
 */
export function hasUsableWeapon(weapon: ItemInstance | undefined): boolean {
  return !!weapon && baseDef(weapon.baseId) !== undefined;
}

/** Read-only equipped map (a missing key = an empty slot). */
export type HeroEquipped = Readonly<Partial<Record<EquipSlot, ItemInstance>>>;

/**
 * Set the hero base values on an existing sheet (the entity came from createPlayer): the overrides with a weapon
 * item, the M1 base sheet values without one (see module doc). Idempotent; applyLoadout calls it on every change.
 */
export function applyHeroBase(stats: StatSheet, hasWeapon = true): void {
  for (const k of Object.keys(HERO_SHEET_OVERRIDES) as StatId[]) {
    stats.setBase(k, hasWeapon ? (HERO_SHEET_OVERRIDES[k] ?? 0) : (REVENANT_BASE_STATS[k] ?? 0));
  }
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
  if (!hasUsableWeapon(equipped.weapon)) applyHeroBase(s, false);
  applyGrowth(s, level);
  const mods: StatModifier[] = [];
  loadoutModifiers(equipped, mods);
  for (const m of mods) s.addModifier(m);
  return s;
}
