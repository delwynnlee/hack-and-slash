/**
 * Item rolling rules as data (SPEC §3.2–§3.4, ITEM_DESIGN §1, §3, §4.1, §10.2). Owner: stream A.
 *
 * Every number the roller (`sim/items/roll.ts`), the stat-line builder (`sim/items/stats.ts`) and the tooltip
 * model (`sim/items/describe.ts`) use lives here or in bases.ts / affixes.ts, so content-docparity can compare
 * them with the design docs. `ITEM_DATA_VERSION` is revision-controlled (SPEC §14): bump it (with an item
 * migration in persist/itemMigrations.ts, stream C) whenever a change would alter a stored item's meaning.
 */
import type { AffixTierN, BaseCategory, BaseSlot, ClassId, Rarity, StatId } from '../../sim/items/types';

/** Content version stamped into every rolled item (`ItemInstance.defVersion`). Starts at 1 (SPEC §14). */
export const ITEM_DATA_VERSION = 1;

/** Highest M2 item level: the base-tier I band is 1–19 (SPEC §3.4 step 3). */
export const ITEM_LEVEL_CAP = 19;
/** Base-tier bands by item level: I 1–19, II 20–39, III 40–60 (ITEM_DESIGN §3 formulas). */
export const BASE_TIER_BANDS: readonly (readonly [number, number])[] = [[1, 19], [20, 39], [40, 60]];
/** Required level = max(base.reqLevel[tier − 1], itemLevel − REQ_LEVEL_SLACK, 1) (SPEC §3.4 step 3). */
export const REQ_LEVEL_SLACK = 3;

/** Weapon average damage = WEAPON_BASE_DAMAGE × factor × (1 + WEAPON_LEVEL_STEP (i − 1))^WEAPON_LEVEL_EXP. */
export const WEAPON_BASE_DAMAGE = 12;
export const WEAPON_LEVEL_STEP = 0.1;
export const WEAPON_LEVEL_EXP = 1.15;
/** Armour = A1 × (1 + ARMOUR_LEVEL_STEP (i − 1)). */
export const ARMOUR_LEVEL_STEP = 0.12;
/** Enhance multiplies base damage, armour and implicits by 1 + ENHANCE_STEP × enhance (0..10). */
export const ENHANCE_STEP = 0.03;
export const ENHANCE_MAX = 10;
/**
 * Forge Enhance cost to REACH +n, at index n − 1 (ITEM_DESIGN §6, SPEC §7.9; Inc 2 W0, the single numeric source for
 * C's meta/forge.ts `enhanceCost`, E's Enhance tab and A's content-docparity): 10 × n² Grave Ash, plus n − 5 Oath
 * Embers from +6. +1: 10 Ash · +5: 250 · +10: 1 000 Ash + 5 Embers; +0 → +10 in total 3 850 Ash + 15 Embers.
 */
export const ENHANCE_COSTS: readonly Readonly<{ ash: number; embers: number }>[] = Object.freeze(
  Array.from({ length: ENHANCE_MAX }, (_, k) => Object.freeze({ ash: 10 * (k + 1) ** 2, embers: Math.max(0, k + 1 - 5) })),
);
/** Displayed (and applied) precision of local weapon damage and armour: one decimal. */
export const LOCAL_PRECISION = 0.1;

/** Affix tiers unlock at item level: T5 1 · T4 12 · T3 24 · T2 36 · T1 48 (ITEM_DESIGN §4.1). */
export const AFFIX_TIER_UNLOCK: Readonly<Record<AffixTierN, number>> = { 5: 1, 4: 12, 3: 24, 2: 36, 1: 48 };

/** Magic potency: a Magic affix value = rolled value × 1.3, rounded to the family step (SPEC §3.3). */
export const MAGIC_POTENCY = 1.3;
/** Magic tier bias: the highest unlocked tier weighs × 2 (SPEC §3.3 [M2 decision]). */
export const MAGIC_TOP_TIER_WEIGHT = 2;
/** Magic affix count: 1 with this chance, else 2 (one prefix + one suffix). */
export const MAGIC_ONE_AFFIX_CHANCE = 0.55;
/** Rare: exactly 4 affixes below ilvl 24, ≤ 3 prefixes and ≤ 3 suffixes (SPEC §3.4 step 4). */
export const RARE_AFFIXES = 4;
export const RARE_MAX_PER_KIND = 3;
/** Legendary random affixes (SPEC §3.4 step 4: 2, not 2–3). Named items carry their own `randomAffixes`. */
export const LEGENDARY_RANDOM_AFFIXES = 2;

/** Marks per rarity (ITEM_DESIGN §6; SPEC §3.4 step 9). */
export const MARKS: Readonly<Record<Rarity, number>> = { common: 0, magic: 6, rare: 3, legendary: 2, set: 2, mythic: 0 };

/** Sockets: a Common rolls its base maximum with this chance, else uniform 0…max−1 (SPEC §3.4 step 8). */
export const COMMON_MAX_SOCKET_CHANCE = 0.55;
/** Rare sockets: uniform 0…max(0, max − RARE_SOCKET_DROP). */
export const RARE_SOCKET_DROP = 2;
/** Fixed sockets: Legendary 0, Mythic 1 (SPEC §3.4 step 8). */
export const NAMED_SOCKETS: Readonly<Record<'legendary' | 'mythic', number>> = { legendary: 0, mythic: 1 };
/** Bases whose row says "always 1 socket": exactly 1 socket at every rarity (#44 Tin Locket). */
export const ALWAYS_ONE_SOCKET: readonly string[] = ['locket'];

/**
 * Slot drop weights (SPEC §3.2 [M2 decision]): weapon 16, offhand 6, helm 10, chest 10, gloves 9, boots 9,
 * belt 8, amulet 8, ring 16. Within a slot: family dropWeight × CLASS_LEAN_MULT for the active class's lean
 * families × OFF_LEAN_WEAPON_MULT for the off-lean weapon categories.
 */
export const SLOT_DROP_WEIGHTS: Readonly<Record<BaseSlot, number>> = {
  weapon: 16, offhand: 6, helm: 10, chest: 10, gloves: 9, boots: 9, belt: 8, amulet: 8, ring: 16,
};
export const CLASS_LEAN_MULT = 1.5;
export const OFF_LEAN_WEAPON_MULT = 0.5;
/** Weapon categories weighted × 0.5 for the Revenant (useless-to-Revenant weapons stay rare, never forbidden). */
export const OFF_LEAN_WEAPON_CATEGORIES: Readonly<Record<ClassId, readonly BaseCategory[]>> = {
  revenant: ['w1caster', 'w2caster', 'w2ranged'],
  arcanist: [], nightstalker: [], gravebinder: [],
};

/** Two-handed categories: they block the off-hand slot (SPEC §3.2 hand rules). */
export const TWO_HANDED_CATEGORIES: readonly BaseCategory[] = ['w2', 'w2ranged', 'w2caster'];
/** Off-hand categories (no dual wielding: the off-hand never takes a weapon). */
export const OFFHAND_CATEGORIES: readonly BaseCategory[] = ['shield', 'focus'];

/**
 * Stats with no consumer for the Revenant (SPEC §3.2, §3.6): real stats, displayed with a grey
 * "(no effect for the Revenant)" after their tooltip line.
 */
export const INERT_FOR_REVENANT: readonly StatId[] = [
  'castSpeed', 'projectileSpeed', 'summonDamage', 'summonLife', 'spellDamage', 'trapDamage', 'statusDuration', 'xpGain',
];

/** The playable class in M2 (class lean, `classOnly` families). */
export const ACTIVE_CLASS: ClassId = 'revenant';
