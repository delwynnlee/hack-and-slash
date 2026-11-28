/**
 * The 62 M2 affix families (ITEM_DESIGN §4.2 rows 1–31 and 39–69; SPEC §3.3). Owner: stream A. Pure data.
 *
 * `id` is the frozen family slug (snake_case of the M2 name, SPEC §3.10 renames applied); `doc` is the
 * ITEM_DESIGN §4.2 row. Tier ranges are DISPLAY units before `slotMult` and Magic potency (× 1.3); every tier
 * T5…T1 of the table is authored, the roller only unlocks T5 (ilvl 1) and T4 (ilvl 12) in M2.
 *
 * Conventions (shared with bases.ts):
 *  - pool stats use kind 'flat'; "% more" of a scalar uses 'increased'; flat amounts use 'flat'.
 *  - Families that LOWER a stat (44 Shriven: damage taken; 67 of the Restless: dodge recharge time) store
 *    negative ranges (T5 of the Restless = −6…−4), so the rolled value is the applied value (display = effect).
 *  - `step` is the rounding step of rolled values: 1 for integer ranges, 0.1 for one-decimal ranges, 0.01 for the
 *    crit multiplier; Shriven uses 0.1 so its 1–2 % range rolls in tenths.
 *  - Local targets apply to the item's own base only: weaponPct (2), weaponFlat (3), armorFlatLocal (40),
 *    armorPctLocal (41); family 22 (attackSpeed) is local on weapons and global elsewhere (sim/items/stats.ts).
 *  - Family 54 (allEleRes) applies its value to resFire, resCold and resLightning.
 *  - Family 64 (deepFlask) is potionCharges +1; its T1 bonus (potionEffect +5 %) is unreachable in M2 (ilvl ≥ 48).
 *
 * Pools: 'inc1' for the 51 families whose stats have an M1 consumer (M2_PLAN §2.2); 'inc2' for 4–9 (added
 * damage), 21 (damageVsElites), 45 (thorns), 59 (resourceCostReduction), 64 (potionCharges), 66 (dodge charge,
 * also ilvl ≥ 24, so unreachable in M2).
 */
import type { AffixFamilyDef, AffixTierDef, LootPoolId, SlotCode, ValueUnit } from '../../sim/items/types';
import type { ModifierKind } from '../../sim/types';

type Range = readonly [number, number];
/** Tiers in T5 → T1 order from the table's "T5 · T4 · T3 · T2 · T1" column; null = tier absent. */
const tiers = (...r: readonly (Range | null)[]): AffixTierDef[] => {
  const unlock = [1, 12, 24, 36, 48];
  const out: AffixTierDef[] = [];
  r.forEach((v, i) => { if (v) out.push({ tier: (5 - i) as AffixTierDef['tier'], minIlvl: unlock[i], min: v[0], max: v[1] }); });
  return out;
};
/** Negative tiers for families that lower a stat (magnitudes from the table). */
const negTiers = (...r: readonly Range[]): AffixTierDef[] => tiers(...r.map(([a, b]) => [-b, -a] as Range));

interface Draft {
  id: string; doc: number; name: string; kind: 'prefix' | 'suffix'; target: AffixFamilyDef['target'];
  modKind: ModifierKind; unit: ValueUnit; step?: number; slots: readonly SlotCode[];
  slotMult?: AffixFamilyDef['slotMult']; slotWeight?: AffixFamilyDef['slotWeight']; classOnly?: AffixFamilyDef['classOnly'];
  weight: number; group?: AffixFamilyDef['group']; tiers: readonly AffixTierDef[]; pool: LootPoolId;
}
const fam = (d: Draft): AffixFamilyDef => {
  const out: AffixFamilyDef = {
    id: d.id, doc: d.doc, name: d.name, kind: d.kind, target: d.target, modKind: d.modKind, unit: d.unit, step: d.step ?? 1,
    slots: d.slots, weight: d.weight, group: d.group ?? null, tiers: d.tiers, pool: d.pool,
  };
  if (d.slotMult) out.slotMult = d.slotMult;
  if (d.slotWeight) out.slotWeight = d.slotWeight;
  if (d.classOnly) out.classOnly = d.classOnly;
  return out;
};

const W = ['W1', 'W2'] as const;
const ELE_TIERS = tiers([8, 12], [13, 20], [21, 30], [31, 42], [43, 56]);
const ADDED_TIERS = tiers([1, 3], [3, 7], [7, 14], [14, 24], [24, 38]);
const RES_SLOTS: readonly SlotCode[] = ['He', 'Ch', 'Gl', 'Bo', 'Be', 'Sh', 'Am', 'Ri'];
const RES_TIERS = tiers([6, 10], [11, 16], [17, 24], [25, 32], [33, 40]);
const W2X = { W2: 1.6 } as const;

export const AFFIXES: readonly AffixFamilyDef[] = [
  // ───────────────────────────── Offence prefixes ─────────────────────────────
  fam({ id: 'whetted', doc: 1, name: 'Whetted', kind: 'prefix', target: 'physicalDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Gl', 'Am', 'Ri'], weight: 1000, tiers: tiers([6, 10], [11, 17], [18, 26], [27, 37], [38, 50]), pool: 'inc1' }),
  fam({ id: 'grave_forged', doc: 2, name: 'Grave-forged', kind: 'prefix', target: 'weaponPct', modKind: 'increased', unit: 'pct',
    slots: W, weight: 900, tiers: tiers([15, 25], [26, 40], [41, 60], [61, 85], [86, 115]), pool: 'inc1' }),
  fam({ id: 'sawtoothed', doc: 3, name: 'Sawtoothed', kind: 'prefix', target: 'weaponFlat', modKind: 'flat', unit: 'flat',
    slots: W, slotMult: W2X, weight: 900, tiers: tiers([1, 3], [3, 7], [6, 14], [10, 22], [15, 33]), pool: 'inc1' }),
  fam({ id: 'smouldering', doc: 4, name: 'Smouldering', kind: 'prefix', target: 'addedFire', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Gl', 'Ri'], slotMult: W2X, weight: 600, group: 'ADDED', tiers: ADDED_TIERS, pool: 'inc2' }),
  fam({ id: 'rimebound', doc: 5, name: 'Rimebound', kind: 'prefix', target: 'addedCold', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Gl', 'Ri'], slotMult: W2X, weight: 600, group: 'ADDED', tiers: ADDED_TIERS, pool: 'inc2' }),
  fam({ id: 'galvanic', doc: 6, name: 'Galvanic', kind: 'prefix', target: 'addedLightning', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Gl', 'Ri'], slotMult: W2X, weight: 600, group: 'ADDED', tiers: tiers([1, 5], [2, 11], [3, 22], [5, 38], [7, 58]), pool: 'inc2' }),
  fam({ id: 'umbral', doc: 7, name: 'Umbral', kind: 'prefix', target: 'addedVoid', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Gl', 'Ri'], slotMult: W2X, weight: 400, group: 'ADDED', tiers: ADDED_TIERS, pool: 'inc2' }),
  fam({ id: 'venomous', doc: 8, name: 'Venomous', kind: 'prefix', target: 'addedPoison', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Gl', 'Ri'], slotMult: W2X, weight: 400, group: 'ADDED', tiers: ADDED_TIERS, pool: 'inc2' }),
  fam({ id: 'vein_drawn', doc: 9, name: 'Vein-drawn', kind: 'prefix', target: 'addedBlood', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Gl', 'Ri'], slotMult: W2X, weight: 400, group: 'ADDED', tiers: ADDED_TIERS, pool: 'inc2' }),
  fam({ id: 'blazing', doc: 10, name: 'Blazing', kind: 'prefix', target: 'fireDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Fo', 'Am', 'Ri'], weight: 700, tiers: ELE_TIERS, pool: 'inc1' }),
  fam({ id: 'glacial', doc: 11, name: 'Glacial', kind: 'prefix', target: 'coldDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Fo', 'Am', 'Ri'], weight: 700, tiers: ELE_TIERS, pool: 'inc1' }),
  fam({ id: 'thundering', doc: 12, name: 'Thundering', kind: 'prefix', target: 'lightningDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Fo', 'Am', 'Ri'], weight: 700, tiers: ELE_TIERS, pool: 'inc1' }),
  fam({ id: 'abyssal', doc: 13, name: 'Abyssal', kind: 'prefix', target: 'voidDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Fo', 'Am', 'Ri'], weight: 500, tiers: ELE_TIERS, pool: 'inc1' }),
  fam({ id: 'virulent', doc: 14, name: 'Virulent', kind: 'prefix', target: 'poisonDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Fo', 'Am', 'Ri'], weight: 500, tiers: ELE_TIERS, pool: 'inc1' }),
  fam({ id: 'exsanguinating', doc: 15, name: 'Exsanguinating', kind: 'prefix', target: 'bloodDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Fo', 'Am', 'Ri'], weight: 500, tiers: ELE_TIERS, pool: 'inc1' }),
  fam({ id: 'mauling', doc: 16, name: 'Mauling', kind: 'prefix', target: 'meleeDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Gl', 'Am'], weight: 800, tiers: tiers([6, 10], [11, 16], [17, 24], [25, 33], [34, 44]), pool: 'inc1' }),
  fam({ id: 'sweeping', doc: 17, name: 'Sweeping', kind: 'prefix', target: 'aoeDamage', modKind: 'flat', unit: 'pct',
    slots: ['W2', 'He', 'Am'], weight: 600, tiers: tiers([6, 10], [11, 16], [17, 24], [25, 33], [34, 44]), pool: 'inc1' }),
  fam({ id: 'festering', doc: 18, name: 'Festering', kind: 'prefix', target: 'dotDamage', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Gl', 'Am'], weight: 600, tiers: tiers([8, 12], [13, 20], [21, 30], [31, 42], [43, 55]), pool: 'inc1' }),
  fam({ id: 'executioners', doc: 19, name: "Executioner's", kind: 'prefix', target: 'damageVsStaggered', modKind: 'flat', unit: 'pct',
    slots: [...W, 'He', 'Gl'], weight: 500, tiers: tiers([10, 15], [16, 24], [25, 35], [36, 48], [49, 62]), pool: 'inc1' }),
  fam({ id: 'dire', doc: 20, name: 'Dire', kind: 'prefix', target: 'damage', modKind: 'flat', unit: 'pct',
    slots: ['Am', 'Ri'], weight: 400, tiers: tiers([4, 6], [7, 9], [10, 13], [14, 17], [18, 22]), pool: 'inc1' }),
  fam({ id: 'crownbreakers', doc: 21, name: "Crownbreaker's", kind: 'prefix', target: 'damageVsElites', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Am'], weight: 300, tiers: tiers([6, 9], [10, 14], [15, 20], [21, 27], [28, 35]), pool: 'inc2' }),
  // ───────────────────────────── Offence suffixes ─────────────────────────────
  fam({ id: 'of_the_flurry', doc: 22, name: 'of the Flurry', kind: 'suffix', target: 'attackSpeed', modKind: 'increased', unit: 'pct',
    slots: [...W, 'Gl', 'Am', 'Ri'], weight: 800, tiers: tiers([3, 5], [6, 8], [9, 11], [12, 14], [15, 18]), pool: 'inc1' }),
  fam({ id: 'of_litanies', doc: 23, name: 'of Litanies', kind: 'suffix', target: 'castSpeed', modKind: 'increased', unit: 'pct',
    slots: [...W, 'Fo', 'Gl', 'Am', 'Ri'], weight: 700, tiers: tiers([4, 6], [7, 10], [11, 14], [15, 18], [19, 23]), pool: 'inc1' }),
  fam({ id: 'of_the_keen_eye', doc: 24, name: 'of the Keen Eye', kind: 'suffix', target: 'critChance', modKind: 'flat', unit: 'pct', step: 0.1,
    slots: [...W, 'He', 'Gl', 'Am', 'Ri'], weight: 800, tiers: tiers([1, 1.5], [1.6, 2.5], [2.6, 3.5], [3.6, 4.5], [4.6, 6.0]), pool: 'inc1' }),
  fam({ id: 'of_slaughter', doc: 25, name: 'of Slaughter', kind: 'suffix', target: 'critMulti', modKind: 'flat', unit: 'multi', step: 0.01,
    slots: [...W, 'Gl', 'Am', 'Ri'], weight: 700, tiers: tiers([0.05, 0.08], [0.09, 0.14], [0.15, 0.22], [0.23, 0.3], [0.31, 0.4]), pool: 'inc1' }),
  fam({ id: 'of_sundering', doc: 26, name: 'of Sundering', kind: 'suffix', target: 'penPhysical', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Am'], weight: 400, tiers: tiers([2, 3], [4, 5], [6, 8], [9, 11], [12, 15]), pool: 'inc1' }),
  fam({ id: 'of_unmaking', doc: 27, name: 'of Unmaking', kind: 'suffix', target: 'penElemental', modKind: 'flat', unit: 'pct',
    slots: [...W, 'Fo', 'Am', 'Ri'], weight: 400, tiers: tiers([2, 3], [4, 5], [6, 8], [9, 11], [12, 15]), pool: 'inc1' }),
  fam({ id: 'of_the_breaker', doc: 28, name: 'of the Breaker', kind: 'suffix', target: 'staggerPower', modKind: 'increased', unit: 'pct',
    slots: [...W, 'Gl', 'Bo'], weight: 600, tiers: tiers([5, 8], [9, 13], [14, 19], [20, 26], [27, 35]), pool: 'inc1' }),
  fam({ id: 'of_force', doc: 29, name: 'of Force', kind: 'suffix', target: 'knockback', modKind: 'increased', unit: 'pct',
    slots: ['W2', 'Sh', 'Gl'], weight: 400, tiers: tiers([10, 15], [16, 24], [25, 35], [36, 48], [49, 60]), pool: 'inc1' }),
  fam({ id: 'of_the_wide_arc', doc: 30, name: 'of the Wide Arc', kind: 'suffix', target: 'areaOfEffect', modKind: 'flat', unit: 'pct',
    slots: ['W2', 'He', 'Am'], weight: 500, tiers: tiers([3, 5], [6, 8], [9, 11], [12, 15], [16, 20]), pool: 'inc1' }),
  fam({ id: 'of_turning_hours', doc: 31, name: 'of Turning Hours', kind: 'suffix', target: 'cooldownRecovery', modKind: 'flat', unit: 'pct',
    slots: ['He', 'Gl', 'Fo', 'Am', 'Ri'], weight: 500, tiers: tiers([3, 4], [5, 6], [7, 9], [10, 12], [13, 15]), pool: 'inc1' }),
  // ───────────────────────────── Defence ─────────────────────────────
  fam({ id: 'hale', doc: 39, name: 'Hale', kind: 'prefix', target: 'maxLife', modKind: 'flat', unit: 'flat',
    slots: RES_SLOTS, slotMult: { Ch: 1.4, Sh: 1.4 }, weight: 1000, tiers: tiers([6, 12], [13, 28], [29, 55], [56, 90], [91, 130]), pool: 'inc1' }),
  fam({ id: 'iron_bound', doc: 40, name: 'Iron-bound', kind: 'prefix', target: 'armorFlatLocal', modKind: 'flat', unit: 'flat',
    slots: ['He', 'Ch', 'Gl', 'Bo', 'Be', 'Sh'], slotMult: { Ch: 1.5 }, weight: 900, tiers: tiers([6, 15], [16, 40], [41, 90], [91, 150], [151, 220]), pool: 'inc1' }),
  fam({ id: 'reinforced', doc: 41, name: 'Reinforced', kind: 'prefix', target: 'armorPctLocal', modKind: 'increased', unit: 'pct',
    slots: ['He', 'Ch', 'Gl', 'Bo', 'Sh'], weight: 700, tiers: tiers([15, 25], [26, 40], [41, 60], [61, 80], [81, 100]), pool: 'inc1' }),
  fam({ id: 'unbowed', doc: 42, name: 'Unbowed', kind: 'prefix', target: 'maxPoise', modKind: 'flat', unit: 'flat',
    slots: ['He', 'Ch', 'Bo', 'Be', 'Sh'], weight: 500, tiers: tiers([4, 8], [9, 14], [15, 22], [23, 32], [33, 45]), pool: 'inc1' }),
  fam({ id: 'steadfast', doc: 43, name: 'Steadfast', kind: 'prefix', target: 'blockReduction', modKind: 'flat', unit: 'pct',
    slots: ['Sh'], weight: 500, tiers: tiers([4, 6], [7, 9], [10, 12], [13, 16], [17, 20]), pool: 'inc1' }),
  fam({ id: 'shriven', doc: 44, name: 'Shriven', kind: 'prefix', target: 'damageTaken', modKind: 'increased', unit: 'pct', step: 0.1,
    slots: ['Ch', 'Sh', 'Am'], weight: 150, tiers: negTiers([1, 2], [2, 3], [3, 4], [4, 5], [5, 6]), pool: 'inc1' }),
  fam({ id: 'thorned', doc: 45, name: 'Thorned', kind: 'prefix', target: 'thorns', modKind: 'flat', unit: 'flat',
    slots: ['He', 'Ch', 'Sh'], weight: 300, tiers: tiers([2, 5], [6, 14], [15, 30], [31, 55], [56, 85]), pool: 'inc2' }),
  fam({ id: 'of_the_undying', doc: 46, name: 'of the Undying', kind: 'suffix', target: 'maxLife', modKind: 'increased', unit: 'pct',
    slots: ['Ch', 'Be', 'Sh', 'Am'], weight: 600, tiers: tiers([3, 4], [5, 6], [7, 8], [9, 10], [11, 13]), pool: 'inc1' }),
  fam({ id: 'of_renewal', doc: 47, name: 'of Renewal', kind: 'suffix', target: 'lifeRegen', modKind: 'flat', unit: 'perSec', step: 0.1,
    slots: ['He', 'Ch', 'Be', 'Am', 'Ri'], weight: 700, tiers: tiers([0.5, 1], [1.1, 2.5], [2.6, 5], [5.1, 8], [8.1, 12]), pool: 'inc1' }),
  fam({ id: 'of_the_bulwark', doc: 48, name: 'of the Bulwark', kind: 'suffix', target: 'blockChance', modKind: 'flat', unit: 'pct',
    slots: ['Sh'], weight: 600, tiers: tiers([3, 4], [5, 6], [7, 8], [9, 10], [11, 13]), pool: 'inc1' }),
  fam({ id: 'of_cinderward', doc: 49, name: 'of Cinderward', kind: 'suffix', target: 'resFire', modKind: 'flat', unit: 'pct',
    slots: RES_SLOTS, weight: 800, tiers: RES_TIERS, pool: 'inc1' }),
  fam({ id: 'of_winter', doc: 50, name: 'of Winter', kind: 'suffix', target: 'resCold', modKind: 'flat', unit: 'pct',
    slots: RES_SLOTS, weight: 800, tiers: RES_TIERS, pool: 'inc1' }),
  fam({ id: 'of_the_grounded', doc: 51, name: 'of the Grounded', kind: 'suffix', target: 'resLightning', modKind: 'flat', unit: 'pct',
    slots: RES_SLOTS, weight: 800, tiers: RES_TIERS, pool: 'inc1' }),
  fam({ id: 'of_the_veil', doc: 52, name: 'of the Veil', kind: 'suffix', target: 'resVoid', modKind: 'flat', unit: 'pct',
    slots: RES_SLOTS, weight: 500, tiers: RES_TIERS, pool: 'inc1' }),
  fam({ id: 'of_purity', doc: 53, name: 'of Purity', kind: 'suffix', target: 'resPoison', modKind: 'flat', unit: 'pct',
    slots: RES_SLOTS, weight: 500, tiers: RES_TIERS, pool: 'inc1' }),
  fam({ id: 'of_the_covenant', doc: 54, name: 'of the Covenant', kind: 'suffix', target: 'allEleRes', modKind: 'flat', unit: 'pct',
    slots: ['Ch', 'Sh', 'Am', 'Ri'], weight: 300, tiers: tiers([3, 5], [6, 8], [9, 12], [13, 16], [17, 20]), pool: 'inc1' }),
  // ───────────────────────────── Resource, sustain, utility ─────────────────────────────
  fam({ id: 'wrathful', doc: 55, name: 'Wrathful', kind: 'prefix', target: 'rageOnHit', modKind: 'flat', unit: 'flat',
    slots: ['W2', 'He', 'Gl'], classOnly: 'revenant', weight: 400, group: 'CLASS', tiers: tiers([1, 1], [1, 1], [2, 2], [2, 3], [3, 4]), pool: 'inc1' }),
  fam({ id: 'of_fervour', doc: 56, name: 'of Fervour', kind: 'suffix', target: 'resourceGen', modKind: 'flat', unit: 'pct',
    slots: [...W, 'He', 'Gl', 'Fo', 'Am', 'Ri'], weight: 500, tiers: tiers([4, 6], [7, 9], [10, 13], [14, 17], [18, 22]), pool: 'inc1' }),
  fam({ id: 'of_the_deep_well', doc: 57, name: 'of the Deep Well', kind: 'suffix', target: 'maxResource', modKind: 'flat', unit: 'flat',
    slots: ['He', 'Fo', 'Am', 'Ri'], weight: 500, tiers: tiers([4, 6], [7, 10], [11, 15], [16, 21], [22, 28]), pool: 'inc1' }),
  fam({ id: 'of_flow', doc: 58, name: 'of Flow', kind: 'suffix', target: 'resourceRegen', modKind: 'flat', unit: 'perSec', step: 0.1,
    slots: ['He', 'Fo', 'Am', 'Ri'], weight: 500, tiers: tiers([0.3, 0.5], [0.6, 0.9], [1.0, 1.4], [1.5, 2.0], [2.1, 2.8]), pool: 'inc1' }),
  fam({ id: 'of_austerity', doc: 59, name: 'of Austerity', kind: 'suffix', target: 'resourceCostReduction', modKind: 'flat', unit: 'pct',
    slots: ['He', 'Am', 'Ri'], weight: 300, tiers: tiers([2, 3], [4, 5], [6, 7], [8, 9], [10, 12]), pool: 'inc2' }),
  fam({ id: 'vampiric', doc: 60, name: 'Vampiric', kind: 'prefix', target: 'lifeSteal', modKind: 'flat', unit: 'pct', step: 0.1,
    slots: [...W, 'Am', 'Ri'], weight: 500, group: 'SUSTAIN', tiers: tiers([0.4, 0.6], [0.7, 1.0], [1.1, 1.5], [1.6, 2.1], [2.2, 2.8]), pool: 'inc1' }),
  fam({ id: 'of_feasting', doc: 61, name: 'of Feasting', kind: 'suffix', target: 'lifeOnHit', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Gl', 'Ri'], weight: 500, group: 'SUSTAIN', tiers: tiers([1, 1], [1, 2], [2, 3], [3, 5], [5, 7]), pool: 'inc1' }),
  fam({ id: 'of_the_reaper', doc: 62, name: 'of the Reaper', kind: 'suffix', target: 'lifeOnKill', modKind: 'flat', unit: 'flat',
    slots: [...W, 'Be', 'Am', 'Ri'], weight: 600, tiers: tiers([2, 4], [5, 9], [10, 16], [17, 25], [26, 36]), pool: 'inc1' }),
  fam({ id: 'distilled', doc: 63, name: 'Distilled', kind: 'prefix', target: 'potionEffect', modKind: 'flat', unit: 'pct',
    slots: ['Be', 'Am'], weight: 500, tiers: tiers([6, 9], [10, 14], [15, 20], [21, 27], [28, 35]), pool: 'inc1' }),
  fam({ id: 'of_the_deep_flask', doc: 64, name: 'of the Deep Flask', kind: 'suffix', target: 'deepFlask', modKind: 'flat', unit: 'flat',
    slots: ['Be'], weight: 100, tiers: tiers([1, 1], [1, 1], [1, 1], [1, 1], [1, 1]), pool: 'inc2' }),
  fam({ id: 'fleet', doc: 65, name: 'Fleet', kind: 'prefix', target: 'moveSpeed', modKind: 'increased', unit: 'pct',
    slots: ['Bo', 'Am'], slotWeight: { Am: 100 }, weight: 800, group: 'MOBILITY', tiers: tiers([3, 4], [5, 6], [7, 8], [9, 10], [11, 13]), pool: 'inc1' }),
  fam({ id: 'of_the_second_step', doc: 66, name: 'of the Second Step', kind: 'suffix', target: 'dodgeCharges', modKind: 'flat', unit: 'flat',
    slots: ['Bo'], weight: 60, group: 'MOBILITY', tiers: tiers(null, null, [1, 1], [1, 1], [1, 1]), pool: 'inc2' }),
  fam({ id: 'of_the_restless', doc: 67, name: 'of the Restless', kind: 'suffix', target: 'dodgeRecharge', modKind: 'increased', unit: 'pct',
    slots: ['Bo', 'Gl', 'Be'], weight: 500, tiers: negTiers([4, 6], [7, 9], [10, 12], [13, 15], [16, 18]), pool: 'inc1' }),
  fam({ id: 'of_gleaning', doc: 68, name: 'of Gleaning', kind: 'suffix', target: 'treasureFind', modKind: 'flat', unit: 'pct',
    slots: ['He', 'Gl', 'Bo', 'Am', 'Ri'], weight: 500, group: 'TF', tiers: tiers([5, 8], [9, 13], [14, 19], [20, 26], [27, 35]), pool: 'inc1' }),
  fam({ id: 'gilded', doc: 69, name: 'Gilded', kind: 'prefix', target: 'treasureFind', modKind: 'flat', unit: 'pct',
    slots: ['Am', 'Ri'], weight: 300, group: 'TF', tiers: tiers([4, 6], [7, 10], [11, 15], [16, 21], [22, 28]), pool: 'inc1' }),
];
