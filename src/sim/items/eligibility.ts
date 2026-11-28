/**
 * Affix eligibility (SPEC §3.3, §3.4 step 5). Owner: stream A. Pure.
 *
 * A family may roll on an item when: its `slots` contain the base's slot code; `classOnly` is absent or the
 * active class; it is not on the item yet (once per item); no family of its exclusive group is on the item
 * (ADDED, STATUS, SUSTAIN, TF, MOBILITY, CLASS); a tier is unlocked at the item level; its pool is active; and the
 * prefix / suffix caps of the rarity leave room for its kind.
 */
import { AFFIXES } from '../../content/items/affixes';
import { ACTIVE_POOL, inPool } from '../../content/items/pools';
import { ACTIVE_CLASS, AFFIX_TIER_UNLOCK } from '../../content/items/rules';
import { affixDef } from './catalog';
import { unlockedTiers } from './affixes';
import type { AffixFamilyDef, AffixRoll, BaseDef, ClassId, LootPoolId } from './types';

export interface EligibilityOpts {
  itemLevel: number;
  classId?: ClassId;
  pool?: LootPoolId;
  /** Families already on the item. */
  taken?: readonly AffixFamilyDef[];
  /** Only this kind (Magic one-prefix-one-suffix, Rare caps). */
  kind?: 'prefix' | 'suffix';
}

/** True when `fam` may be added to an item of `base` with `opts.taken` already on it. */
export function isEligible(fam: AffixFamilyDef, base: BaseDef, opts: EligibilityOpts): boolean {
  if (!fam.slots.includes(base.slotCode)) return false;
  if (fam.classOnly && fam.classOnly !== (opts.classId ?? ACTIVE_CLASS)) return false;
  if (!inPool(fam.pool, opts.pool ?? ACTIVE_POOL)) return false;
  if (opts.kind && fam.kind !== opts.kind) return false;
  const taken = opts.taken ?? [];
  for (const t of taken) {
    if (t.id === fam.id) return false;
    if (fam.group !== null && t.group === fam.group) return false;
  }
  return hasUnlockedTier(fam, opts.itemLevel);
}

/** True when a tier of `fam` is unlocked at `itemLevel` (allocation-free). */
export function hasUnlockedTier(fam: AffixFamilyDef, itemLevel: number): boolean {
  for (const t of fam.tiers) if (t.minIlvl <= itemLevel && AFFIX_TIER_UNLOCK[t.tier] <= itemLevel) return true;
  return false;
}

/** Every family eligible for `base` (in content order, so draws are deterministic). */
export function eligibleFamilies(base: BaseDef, opts: EligibilityOpts): AffixFamilyDef[] {
  const out: AffixFamilyDef[] = [];
  for (const f of AFFIXES) if (isEligible(f, base, opts)) out.push(f);
  return out;
}

/** Families of a rolled affix list (unknown ids skipped). */
export function familiesOf(affixes: readonly AffixRoll[]): AffixFamilyDef[] {
  const out: AffixFamilyDef[] = [];
  for (const a of affixes) { const f = affixDef(a.family); if (f) out.push(f); }
  return out;
}

/**
 * Validate an item's affixes against the rules (tests and C's item migrations): known families, legal slot
 * code, class, unique, groups, tier unlocked at the item level, and the prefix / suffix caps given. Returns the
 * list of problems (empty = legal). Value ranges are checked by `stats.ts` / tests through `affixRange`.
 */
export function affixProblems(base: BaseDef, itemLevel: number, affixes: readonly AffixRoll[], caps: { prefix: number; suffix: number }, classId: ClassId = ACTIVE_CLASS): string[] {
  const problems: string[] = [];
  const taken: AffixFamilyDef[] = [];
  let p = 0, s = 0;
  for (const a of affixes) {
    const f = affixDef(a.family);
    if (!f) { problems.push(`unknown family ${a.family}`); continue; }
    if (!f.slots.includes(base.slotCode)) problems.push(`${f.id} not allowed on ${base.slotCode}`);
    if (f.classOnly && f.classOnly !== classId) problems.push(`${f.id} is ${f.classOnly} only`);
    for (const t of taken) {
      if (t.id === f.id) problems.push(`${f.id} twice`);
      else if (f.group !== null && t.group === f.group) problems.push(`${f.id} and ${t.id} share group ${f.group}`);
    }
    if (!unlockedTiers(f, itemLevel).some((t) => t.tier === a.tier)) problems.push(`${f.id} T${a.tier} not unlocked at ilvl ${itemLevel}`);
    if (f.kind === 'prefix') p++; else s++;
    taken.push(f);
  }
  if (p > caps.prefix) problems.push(`${p} prefixes > ${caps.prefix}`);
  if (s > caps.suffix) problems.push(`${s} suffixes > ${caps.suffix}`);
  return problems;
}
