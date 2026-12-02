/**
 * Item stats: the ONE source of every number an item shows or applies (SPEC §3.5). Owner: stream A.
 *
 *  - `itemStatLines(item)` computes the local base (weapon min/max after families 2 and 3 and enhance; armour
 *    after 40, 41 and enhance; attacks per second after the weapon's local family 22), the implicits and
 *    drawbacks of the base tier, and every affix — each line with its value, tier and exact roll range.
 *  - `itemModifiers(item, slot, out)` APPENDS exactly those numbers as StatModifiers with source `eq:<slot>`
 *    (it never clears `out`; nothing else produces item modifiers):
 *      weapon → flat weaponMin / weaponMax, `more attackSpeed = AS × (1 + local AS %) − 1` (when ≠ 0);
 *      armour → flat armor; shield → flat blockChance / blockReduction;
 *      every non-local line → its stat (allEleRes → resFire, resCold, resLightning; deepFlask → potionCharges).
 *    Local lines (weaponPct, weaponFlat, armorFlatLocal, armorPctLocal, attackSpeedLocal) are already inside the
 *    weapon / armour numbers and add no modifier of their own. Criterion 4 is exact by construction.
 *  - Pure, deterministic, no RNG. Values are DISPLAY units in the lines; `toStatValue` converts once.
 *
 * M2 scope: glyph bonuses (Inc 4) and named-item power rolls (Inc 3, see describe.ts) add no lines yet; an
 * item whose base is unknown (a newer build's content) yields the empty model and no modifiers.
 */
import {
  ARMOUR_LEVEL_STEP, BASE_TIER_BANDS, ENHANCE_MAX, ENHANCE_STEP, INERT_FOR_REVENANT, LOCAL_PRECISION, WEAPON_BASE_DAMAGE,
  WEAPON_LEVEL_EXP, WEAPON_LEVEL_STEP,
} from '../../content/items/rules';
import type { StatId, StatModifier } from '../types';
import { affixRange, roundStep, tierDef, toStatValue } from './affixes';
import { affixDef, baseDef, namedDef, powerRollValue } from './catalog';
import type { AffixTarget, BaseDef, EquipSlot, ItemInstance, ItemStatLine, ItemStatLines } from './types';

export { toStatValue };

/** Modifier source of the item equipped in `slot` (removeBySource('eq:' + slot) on unequip). */
export function equipSource(slot: EquipSlot): string {
  return `eq:${slot}`;
}

const EMPTY_LINES: ItemStatLines = Object.freeze({ weapon: null, armour: null, block: null, lines: Object.freeze([]) }) as ItemStatLines;

/** Targets folded into the item's own weapon / armour numbers (SPEC §3.3 local modifiers). */
export const LOCAL_TARGETS: ReadonlySet<AffixTarget> = new Set<AffixTarget>(['weaponPct', 'weaponFlat', 'armorFlatLocal', 'armorPctLocal', 'attackSpeedLocal']);
/** Stats an 'allEleRes' line applies to (family 54 of the Covenant). */
export const ALL_ELE_RES: readonly StatId[] = ['resFire', 'resCold', 'resLightning'];
const INERT: ReadonlySet<string> = new Set<string>(INERT_FOR_REVENANT);

/** Effective base level i: the item level clamped to the base tier's band (I 1–19, II 20–39, III 40–60). */
export function effectiveLevel(item: Pick<ItemInstance, 'itemLevel' | 'baseTier'>): number {
  const [lo, hi] = BASE_TIER_BANDS[item.baseTier - 1];
  return Math.max(lo, Math.min(hi, item.itemLevel));
}

/** Average weapon damage of a base at level i (ITEM_DESIGN §3): 12 × factor × (1 + 0.1 (i − 1))^1.15. */
export function weaponAverage(b: BaseDef, i: number): number {
  return WEAPON_BASE_DAMAGE * (b.weapon?.factor ?? 0) * Math.pow(1 + WEAPON_LEVEL_STEP * (i - 1), WEAPON_LEVEL_EXP);
}

/** Base armour of a base at level i: A1 × (1 + 0.12 (i − 1)). */
export function baseArmour(b: BaseDef, i: number): number {
  return (b.armor ?? 0) * (1 + ARMOUR_LEVEL_STEP * (i - 1));
}

const isInert = (t: AffixTarget): boolean => INERT.has(t);

/** Every number of `item` (SPEC §3.5). */
export function itemStatLines(item: ItemInstance): ItemStatLines {
  const base = baseDef(item.baseId);
  if (!base) return EMPTY_LINES;
  const tierIdx = item.baseTier - 1;
  const i = effectiveLevel(item);
  const enh = 1 + ENHANCE_STEP * (item.enhance ?? 0);
  const code = base.slotCode;
  const magic = item.rarity === 'magic';
  const isWeapon = !!base.weapon;
  const lines: ItemStatLine[] = [];

  for (const l of base.implicit) {
    lines.push({ kind: 'implicit', target: l.stat, modKind: l.kind, value: roundStep(l.values[tierIdx] * enh, 0.01), unit: l.unit, family: null, tier: null, range: null, inert: isInert(l.stat) });
  }
  for (const l of base.drawback) {
    lines.push({ kind: 'drawback', target: l.stat, modKind: l.kind, value: l.values[tierIdx], unit: l.unit, family: null, tier: null, range: null, inert: isInert(l.stat) });
  }

  let flatW = 0, pctW = 0, flatA = 0, pctA = 0, localAS = 0;
  for (const a of item.affixes) {
    const fam = affixDef(a.family);
    if (!fam) continue;
    const t = tierDef(fam, a.tier);
    let target: AffixTarget = fam.target;
    if (fam.target === 'attackSpeed' && isWeapon) target = 'attackSpeedLocal';
    if (target === 'weaponFlat') flatW += a.value;
    else if (target === 'weaponPct') pctW += a.value;
    else if (target === 'armorFlatLocal') flatA += a.value;
    else if (target === 'armorPctLocal') pctA += a.value;
    else if (target === 'attackSpeedLocal') localAS += a.value;
    lines.push({
      kind: 'affix', target, modKind: fam.modKind, value: a.value, unit: fam.unit, family: fam.id, tier: a.tier,
      range: t ? affixRange(fam, t, code, magic) : null, inert: isInert(target),
    });
  }

  let weapon: ItemStatLines['weapon'] = null;
  if (base.weapon) {
    const avg = weaponAverage(base, i) * enh;
    const sp = base.weapon.spread;
    const mult = 1 + pctW / 100;
    const min = roundStep((avg * (1 - sp) + Math.round(flatW / 2)) * mult, LOCAL_PRECISION);
    const max = roundStep((avg * (1 + sp) + flatW) * mult, LOCAL_PRECISION);
    const attacksPerSec = roundStep(base.weapon.attackSpeed * (1 + localAS / 100), 0.01);
    weapon = { min, max, attacksPerSec, hands: base.weapon.hands, reach: base.weapon.feel.reach };
  }
  let armour: number | null = null;
  if (base.armor !== undefined) armour = roundStep((baseArmour(base, i) * enh + flatA) * (1 + pctA / 100), LOCAL_PRECISION);
  const block = base.block ? { chance: base.block.chance, reduction: base.block.reduction } : null;
  return { weapon, armour, block, lines };
}

/** Append the StatModifiers of one stat line (non-local lines only). */
function pushLine(l: ItemStatLine, source: string, out: StatModifier[]): void {
  if (LOCAL_TARGETS.has(l.target)) return;
  const value = toStatValue(l.value, l.unit);
  if (l.target === 'allEleRes') {
    for (const stat of ALL_ELE_RES) out.push({ stat, kind: l.modKind, value, source });
    return;
  }
  if (l.target === 'deepFlask') {
    out.push({ stat: 'potionCharges', kind: 'flat', value, source });
    return;
  }
  out.push({ stat: l.target as StatId, kind: l.modKind, value, source });
}

/** Append `item`'s modifiers for `slot` to `out` with source `eq:<slot>` (see module doc). */
/**
 * Forge Enhance preview (SPEC §7.9 "exact before / after values"; Inc 2 W0, final): the stat lines of `item` now and at
 * enhance level `to` (default the next level), from the one stat source (`itemStatLines` on a clone). Null when `to`
 * is not above the current level, is beyond ENHANCE_MAX, or the base is unknown to this build. Pure.
 */
export function enhancePreview(item: ItemInstance, to: number = (item.enhance ?? 0) + 1): { before: ItemStatLines; after: ItemStatLines } | null {
  const now = item.enhance ?? 0;
  if (!baseDef(item.baseId) || !Number.isInteger(to) || to <= now || to > ENHANCE_MAX) return null;
  return { before: itemStatLines(item), after: itemStatLines({ ...item, enhance: to }) };
}

export function itemModifiers(item: ItemInstance, slot: EquipSlot, out: StatModifier[]): void {
  const s = itemStatLines(item);
  const source = equipSource(slot);
  if (s.weapon) {
    out.push({ stat: 'weaponMin', kind: 'flat', value: s.weapon.min, source });
    out.push({ stat: 'weaponMax', kind: 'flat', value: s.weapon.max, source });
    const more = roundStep(s.weapon.attacksPerSec - 1, 0.0001);
    if (more !== 0) out.push({ stat: 'attackSpeed', kind: 'more', value: more, source });
  }
  if (s.armour !== null && s.armour !== 0) out.push({ stat: 'armor', kind: 'flat', value: s.armour, source });
  if (s.block) {
    out.push({ stat: 'blockChance', kind: 'flat', value: s.block.chance, source });
    out.push({ stat: 'blockReduction', kind: 'flat', value: s.block.reduction, source });
  }
  for (const l of s.lines) pushLine(l, source, out);
  // Inc 3 A-lead: a named item's static power stats (PowerSpec.stats; the tooltip shows them in the power text).
  const named = item.namedId ? namedDef(item.namedId) : undefined;
  if (named?.power.stats) {
    for (const ps of named.power.stats) {
      const v = typeof ps.value === 'number' ? ps.value : powerRollValue(item, named, ps.value.roll) * ps.value.scale;
      if (v !== 0 && Number.isFinite(v)) out.push({ stat: ps.stat, kind: ps.kind, value: v, source });
    }
  }
}

/** The item's modifiers as a fresh list (convenience for tests and the estimator). */
export function itemModifierList(item: ItemInstance, slot: EquipSlot): StatModifier[] {
  const out: StatModifier[] = [];
  itemModifiers(item, slot, out);
  return out;
}
