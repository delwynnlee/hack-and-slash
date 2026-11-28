/**
 * Hero contract (M2, SPEC §5.1). Owner after W0: stream C. Types only.
 *
 * Items enter the sim ONLY through `HeroSpec` (built by meta from the profile); everything else about the
 * profile stays outside the sim (SPEC §2.1). The hero is the M1 Revenant built by `createPlayer(…, 'hollow')`
 * plus the hero base sheet, the loadout's item modifiers and per-level growth (+12 life, +2 armour, +1 poise
 * per level above 1, modifier source 'lvl', SPEC §5.3); `PlayerState.powerTier` stays 'hollow' and
 * `PlayerState.heroId` is set (the HUD shows "Revenant · Lv N").
 *
 * Import hero code from `src/sim/hero/<module>`, NEVER through the `src/sim/player.ts` barrel
 * (tests/arena.test.ts mocks it).
 *
 * Module map (C): create.ts `createHero`, `heroCarry`, `applyCarry` · loadout.ts `applyLoadout` (publishes
 * `e.data['hero.equipped']`) · derive.ts `refreshDerived` · xp.ts `grantXp`, `xpToNext` · growth.ts level growth ·
 * sheet.ts `heroStatSheet` (the same sheet without a world: estimate / ProfileView) · feel.ts `weaponFeelOf`
 * (A reads it in Inc 2). The class data (base-sheet overrides, growth, XP curve) is content/classes/revenant.ts.
 */
import type { Entity } from '../types';
import type { EquipSlot, ItemInstance, WeaponFeel } from '../items/types';

export type { EquipSlot, ItemInstance, WeaponFeel };

/** What survives a world swap (chamber / floor / resume). Dropped at a swap: statuses, barrier, riposte window. */
export interface HeroCarry {
  lifeFrac: number; rage: number; potions: number; potionFill: number;
  /** Charges left and seconds of recharge progress. */
  dodgeCharges: number; dodgeRecharge: number;
  /** Remaining seconds per ability slot. */
  slotCooldowns: [number, number, number];
  /** PowerClock export (key → remaining seconds), SPEC §3.8. */
  powerCooldowns: Record<string, number>;
}

/** Everything the sim needs to build the hero (meta builds it from HeroDoc; ProfileService.heroSpec). */
export interface HeroSpec {
  heroId: string;
  /** 1..20. */
  level: number;
  /** XP into the current level. */
  xp: number;
  equipped: Readonly<Partial<Record<EquipSlot, ItemInstance>>>;
  /** null = full vitals (a new run). */
  carry: HeroCarry | null;
}

/** Signature of feel.ts `weaponFeelOf`: the handling of the weapon the entity swings (greatsword defaults without one). */
export type WeaponFeelOf = (e: Entity) => WeaponFeel;
