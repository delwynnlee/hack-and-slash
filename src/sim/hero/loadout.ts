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
import { baseDef } from '../items/catalog';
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
  // Inc 2: the rig shows what the hero wears (render reads `vis.equipment`; not part of the lab golden hash).
  e.vis.equipment = heroEquipmentVisuals(equipped);
  refreshDerived(e);
}

/**
 * The rig equipment keys of a loadout (Inc 2, C; consumed by D's 6 Revenant rig parts, SPEC §11.2): `weapon` / `offhand`
 * / `helm` / `chest` from each equipped item's base (`BaseDef.visual.equip`, e.g. 'grave_maul', 'scrap_plate'); a missing
 * or unknown-base weapon and chest show the Hollow look (`tierEquipment('hollow')`: the rusted greatsword and rags), a
 * missing or unknown helm / off-hand shows nothing. A veiled item shows its base (the veil hides the name, not the
 * silhouette). `applyLoadout` writes it into `e.vis.equipment` (outside the lab golden hash; the lab never calls it).
 */
export function heroEquipmentVisuals(equipped: HeroSpec['equipped']): EquipmentVisuals {
  const hollow = tierEquipment('hollow');
  const key = (slot: 'weapon' | 'offhand' | 'helm' | 'chest'): string | undefined => {
    const it = equipped[slot];
    return it ? baseDef(it.baseId)?.visual.equip : undefined;
  };
  const out: EquipmentVisuals = { weapon: key('weapon') ?? hollow.weapon, chest: key('chest') ?? hollow.chest };
  const offhand = key('offhand');
  const helm = key('helm');
  if (offhand) out.offhand = offhand;
  if (helm) out.helm = helm;
  return out;
}
