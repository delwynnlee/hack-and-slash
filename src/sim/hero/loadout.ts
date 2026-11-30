/**
 * Applying a loadout (SPEC §3.5). Owner: stream C.
 *
 * `applyLoadout(e, equipped, level)`: the hero base (sheet.ts `applyHeroBase`: weapon damage from the weapon item);
 * for each CHANGED slot (by item identity against the map the entity last
 * published) `removeBySource('eq:' + slot)` and add `itemModifiers(item, slot, …)`; then re-apply the `lvl`
 * growth of `level`, set the PlayerState level fields, publish the equipped map in
 * `e.data['hero.equipped']` (A's `sim/loot/hero.ts` reads it for LootRollCtx.loadout / equipped and the
 * interesting-Rare flag) and `refreshDerived(e)` (life / poise / Rage maxima keep their fractions, dodge and
 * flask maxima, slot cooldown maxima, Wrath sync).
 *
 * Runs only on equip or level-up (≤ 0.2 ms, about 80 modifiers), never per frame; draws no RNG. Equip RULES
 * (2H eviction, rings, level requirement, weapon never empty) live only in A's `sim/items/equip.ts`; this
 * module applies whatever map it is given. A non-player entity is ignored.
 *
 * Mid-run equip (the inventory pause flow): the shell calls
 * `applyLoadout(hero, profile.heroSpec(null).equipped, hero.player.level)` after an InventoryActions call.
 */
import { EQUIP_SLOTS } from '../items/equip';
import { equipSource, itemModifiers } from '../items/stats';
import type { EquipSlot, ItemInstance } from '../items/types';
import { HERO_EQUIPPED_KEY, heroEquipped } from '../loot/hero';
import { tierEquipment } from '../player/tiers';
import type { EquipmentVisuals, Entity, StatModifier } from '../types';
import { refreshDerived } from './derive';
import { applyGrowth, clampHeroLevel } from './growth';
import { applyHeroBase, hasUsableWeapon } from './sheet';
import type { HeroSpec } from './types';
import { HERO_LEVEL_CAP, xpToNext } from './xp';

export { HERO_EQUIPPED_KEY };

/** Scratch list reused by every call (no per-call allocation beyond the published map). */
const scratch: StatModifier[] = [];

/** Apply `equipped` and the growth of `level` to the hero entity (see module doc). */
export function applyLoadout(e: Entity, equipped: HeroSpec['equipped'], level: number): void {
  const st = e.player;
  const stats = e.stats;
  if (!st || !stats) return;
  const prev = heroEquipped(e);
  for (const slot of EQUIP_SLOTS) {
    const item: ItemInstance | undefined = equipped[slot];
    if (prev && prev[slot] === item) continue;
    stats.removeBySource(equipSource(slot));
    if (!item) continue;
    scratch.length = 0;
    itemModifiers(item, slot, scratch);
    for (const m of scratch) stats.addModifier(m);
  }
  scratch.length = 0;
  applyHeroBase(stats, hasUsableWeapon(equipped.weapon));
  const lv = clampHeroLevel(level);
  applyGrowth(stats, lv);
  st.level = lv;
  st.xpToNext = xpToNext(lv);
  if (lv >= HERO_LEVEL_CAP) st.xp = 0;
  else if (st.xp !== undefined) st.xp = Math.max(0, st.xp);
  const published: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const slot of EQUIP_SLOTS) { const it = equipped[slot]; if (it) published[slot] = it; }
  e.data[HERO_EQUIPPED_KEY] = Object.freeze(published);
  refreshDerived(e);
}

/**
 * Inc 2 W0 STUB (owner C; consumed by D's 6 Revenant rig parts, SPEC §11.2): the rig equipment keys of a loadout —
 * `weapon` / `offhand` / `helm` / `chest` from each equipped item's base (`BaseDef.visual.equip`, e.g. 'grave_maul',
 * 'scrap_plate'), the Hollow look for a missing or unknown-base weapon and chest. C makes it real and calls it from
 * `applyLoadout` (writing `e.vis.equipment`; `vis` is outside the lab golden hash) in Inc 2. W0 default: the Hollow
 * look (`tierEquipment('hollow')`) for every loadout, and `applyLoadout` does not call it yet (no visible change).
 */
export function heroEquipmentVisuals(equipped: HeroSpec['equipped']): EquipmentVisuals {
  void equipped;
  return tierEquipment('hollow');
}
