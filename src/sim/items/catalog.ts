/**
 * Item content lookups (bases, affix families, named items) built once from `src/content/items/**`. Owner: A.
 * Pure: no RNG, no world. Unknown ids return undefined (an item from a newer build, or a removed family, is
 * handled by C's item migrations; the stat builder skips what it cannot resolve).
 */
import { clamp } from '../../core/math';
import { AFFIXES } from '../../content/items/affixes';
import { BASES } from '../../content/items/bases';
import { NAMED } from '../../content/items/named';
import { TWO_HANDED_CATEGORIES } from '../../content/items/rules';
import type { AffixFamilyDef, BaseDef, ItemInstance, NamedItemDef, SlotCode } from './types';

const byId = <T extends { id: string }>(list: readonly T[]): ReadonlyMap<string, T> => {
  const m = new Map<string, T>();
  for (const x of list) m.set(x.id, x);
  return m;
};

const BASE_MAP = byId(BASES);
const AFFIX_MAP = byId(AFFIXES);
const NAMED_MAP = byId(NAMED);

export function baseDef(id: string): BaseDef | undefined { return BASE_MAP.get(id); }
export function affixDef(id: string): AffixFamilyDef | undefined { return AFFIX_MAP.get(id); }
export function namedDef(id: string): NamedItemDef | undefined { return NAMED_MAP.get(id); }

/**
 * Read a saved power roll using its authored bounds. Missing rolls use the first (worst) endpoint.
 * Cooldowns can improve by getting shorter, so their endpoints may be in descending order.
 */
export function powerRollValue(item: Pick<ItemInstance, 'powerRolls'>, named: NamedItemDef, key: string): number {
  const roll = named.power.rolls[key];
  if (!roll) return 0;
  const [worst, best] = roll.range;
  const value = item.powerRolls?.[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? clamp(value, Math.min(worst, best), Math.max(worst, best))
    : worst;
}

/** The base of an item (throws on an unknown base: callers validate items they did not roll). */
export function baseOf(item: Pick<ItemInstance, 'baseId'>): BaseDef {
  const b = BASE_MAP.get(item.baseId);
  if (!b) throw new Error(`unknown base '${item.baseId}'`);
  return b;
}

export function allBases(): readonly BaseDef[] { return BASES; }
export function allAffixes(): readonly AffixFamilyDef[] { return AFFIXES; }
export function allNamed(): readonly NamedItemDef[] { return NAMED; }

/** Two-handers (w2, w2ranged, w2caster) block the off-hand (SPEC §3.2). */
export function isTwoHanded(b: BaseDef): boolean { return TWO_HANDED_CATEGORIES.includes(b.category); }

/** Affix slot code of a base (`BaseDef.slotCode`). */
export function slotCodeOf(b: BaseDef): SlotCode { return b.slotCode; }

/** The tier-I display name of a base (only tier I is displayed in M2). */
export function baseName(b: BaseDef, tier: 1 | 2 | 3 = 1): string { return b.names[tier - 1]; }
