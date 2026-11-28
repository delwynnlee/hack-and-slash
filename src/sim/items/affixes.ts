/**
 * Affix value semantics (SPEC §3.3–§3.4 steps 6–7). Owner: stream A. Pure, deterministic.
 *
 * ONE definition of what values an affix can hold, used by the roller (`roll.ts`), the stat lines (`stats.ts`:
 * the tooltip range) and the eligibility test:
 *  - a base roll is uniform in [min × slotMult, max × slotMult] of its tier, rounded to the family's `step`;
 *  - a Magic value is that rounded roll × 1.3, rounded to `step` again (SPEC §3.3 Magic potency);
 *  - rounding is monotone, so the reachable values are exactly [round(lo), round(hi)] — the range the tooltip
 *    shows (`affixRange`). Nothing is clamped, nothing is rounded away after the roll (display = effect).
 */
import type { Rng } from '../../core/rng';
import { AFFIX_TIER_UNLOCK, MAGIC_POTENCY, MAGIC_TOP_TIER_WEIGHT } from '../../content/items/rules';
import type { AffixFamilyDef, AffixTierDef, AffixTierN, SlotCode, ValueUnit } from './types';

/** Decimal places of a step (1 → 0, 0.1 → 1, 0.01 → 2). */
export function stepDecimals(step: number): number {
  if (step >= 1) return 0;
  return Math.max(0, Math.round(-Math.log10(step)));
}

/** `v` rounded to the nearest multiple of `step`, as a clean decimal (no 0.30000000000000004). */
export function roundStep(v: number, step: number): number {
  const n = Math.round(v / step + (v >= 0 ? 1e-9 : -1e-9));
  const r = Number((n * step).toFixed(stepDecimals(step)));
  return Object.is(r, -0) ? 0 : r;
}

/** Display value → stat value: 'pct' ÷ 100 once; 'flat', 'perSec' and 'multi' unchanged (SPEC §3.1). */
export function toStatValue(v: number, unit: ValueUnit): number {
  return unit === 'pct' ? v / 100 : v;
}

/** slotMult of a family for an affix slot code (Hale on Ch/Sh × 1.4, Iron-bound on Ch × 1.5, 3–9 on W2 × 1.6). */
export function familyMult(fam: AffixFamilyDef, code: SlotCode): number {
  return fam.slotMult?.[code] ?? 1;
}

/** Draw weight of a family for an affix slot code (`slotWeight` overrides `weight`: Fleet on Am = 100). */
export function familyWeight(fam: AffixFamilyDef, code: SlotCode): number {
  return fam.slotWeight?.[code] ?? fam.weight;
}

/** The tier definition of a family, or undefined. */
export function tierDef(fam: AffixFamilyDef, tier: AffixTierN): AffixTierDef | undefined {
  for (const t of fam.tiers) if (t.tier === tier) return t;
  return undefined;
}

/** Tiers of a family unlocked at an item level (T5 1 · T4 12 · T3 24 · T2 36 · T1 48), highest tier first. */
export function unlockedTiers(fam: AffixFamilyDef, itemLevel: number): AffixTierDef[] {
  const out: AffixTierDef[] = [];
  for (const t of fam.tiers) if (t.minIlvl <= itemLevel && AFFIX_TIER_UNLOCK[t.tier] <= itemLevel) out.push(t);
  return out.sort((a, b) => a.tier - b.tier);
}

/** The highest tier of a family unlocked at an item level (the Mythic's fixed families, SPEC §3.7). */
export function highestUnlockedTier(fam: AffixFamilyDef, itemLevel: number): AffixTierDef | undefined {
  return unlockedTiers(fam, itemLevel)[0];
}

/**
 * Exact bounds [lo, hi] of the values a family holds at a tier on a slot code (Magic: × 1.3), in display units.
 * This is the range the tooltip shows; every rolled value lies inside it.
 */
export function affixRange(fam: AffixFamilyDef, t: AffixTierDef, code: SlotCode, magic: boolean): [number, number] {
  const m = familyMult(fam, code);
  const lo = roundStep(t.min * m, fam.step);
  const hi = roundStep(t.max * m, fam.step);
  if (!magic) return [lo, hi];
  return [roundStep(lo * MAGIC_POTENCY, fam.step), roundStep(hi * MAGIC_POTENCY, fam.step)];
}

/** Roll one value (one RNG draw): uniform inside the tier × slotMult, rounded to step; Magic × 1.3 then rounded. */
export function rollAffixValue(rng: Rng, fam: AffixFamilyDef, t: AffixTierDef, code: SlotCode, magic: boolean): number {
  const m = familyMult(fam, code);
  const base = roundStep(rng.range(t.min * m, t.max * m), fam.step);
  return magic ? roundStep(base * MAGIC_POTENCY, fam.step) : base;
}

/**
 * Pick a tier (one RNG draw when there is a choice): uniform over the unlocked tiers for Rare / Legendary; Magic
 * gives the highest unlocked tier × 2 weight (SPEC §3.3 [M2 decision]); a Magic never exceeds the unlock.
 */
export function rollTier(rng: Rng, fam: AffixFamilyDef, itemLevel: number, magic: boolean): AffixTierDef | undefined {
  const tiers = unlockedTiers(fam, itemLevel);
  if (tiers.length === 0) return undefined;
  if (tiers.length === 1) return tiers[0];
  return rng.weighted(tiers, (t) => (magic && t === tiers[0] ? MAGIC_TOP_TIER_WEIGHT : 1));
}
