/**
 * Strike / Toughness and the hero sheet (SPEC §2.9, §7.4). Owner: stream C (hero-sheet maths).
 * Pure, deterministic, NO RNG (tests/estimate.test.ts asserts it); ≤ 0.1 ms per compare.
 *
 * Both numbers are read from the SAME stat sheet the fighting hero gets (`heroStatSheet`, sim/hero/sheet.ts:
 * hero base sheet + `lvl` growth + every equipped item's `itemModifiers`), so the hero card and compare can
 * never disagree with combat.
 *
 *  - **Strike**: mean damage per second of the full Grave Cleave combo (coefficients × 1.00 / 1.05 / 1.80 over
 *    0.48 + 0.46 + 0.72 s at attack speed 1) × attack speed (Wrath's +10 % at the reference 50 Rage included) ×
 *    (weapon average + added average) × the real attacker pools of damage.ts (damage + <type>Damage +
 *    meleeDamage, + aoeDamage on the Sundering Slam, + Wrath's +10 %; `more` products multiplied) × the crit
 *    expectation (each hit split into its crit and non-crit outcome), against a reference Grave Knight of
 *    `areaLevel`: armour 30 × the area armour factor (hit-size armour per outcome, penPhysical applied), not
 *    staggered (damageVsStaggered off), not guarding, resistances 0, not elite.
 *    Added damage (`added*`, SPEC §3.6) counts at its mean 0.75 × v (`lerp(v/2, v, t)`); no Inc 1 item rolls it.
 *  - **Toughness**: effective life = life ÷ (1 − mitigation), the MEAN over a reference area-knight Overhead
 *    Cleave (physical, 56 × the area damage factor: block expectation, hit-size armour, damageTaken) and a
 *    reference ember bolt (fire, 12 × the area damage factor: block expectation, resFire capped at 75 %,
 *    damageTaken). Mitigation is capped at 95 % so a degenerate sheet stays finite.
 *  - `heroSheet` is what ProfileView's hero card shows; meta (C) calls it instead of importing sim/hero/derive.
 */
import { ASH_CULTIST, GRAVE_KNIGHT } from '../../content/enemies';
import { GRAVE_CLEAVE } from '../abilities/revenant/tuning';
import { WRATH_MAX, WRATH_PER_10_RAGE, armorReduction, resistMultiplier } from '../damage';
import { areaFactors } from '../enemies/elites';
import { heroStatSheet } from '../hero/sheet';
import { moreMultiplier } from '../stats';
import type { DamageType, StatId, StatSheet } from '../types';
import type { EquipSlot, ItemInstance } from './types';

/** Read-only equipped map (a missing key = an empty slot). */
export type EquippedItems = Readonly<Partial<Record<EquipSlot, ItemInstance>>>;

export interface HeroSheetView { level: number; life: number; armour: number; strike: number; toughness: number }

/** Reference Rage for the Wrath bonus in Strike (SPEC §7.4: "Wrath at 50 Rage"). */
export const STRIKE_REF_RAGE = 50;
/** Highest mitigation Toughness credits (keeps effective life finite). */
export const TOUGHNESS_MITIGATION_CAP = 0.95;
/** Added damage counts at its mean: lerp(v/2, v, t) over t ∈ [0, 1] (SPEC §3.3). */
export const ADDED_MEAN = 0.75;

const ADDED: readonly { stat: StatId; type: DamageType }[] = [
  { stat: 'addedFire', type: 'fire' }, { stat: 'addedCold', type: 'cold' }, { stat: 'addedLightning', type: 'lightning' },
  { stat: 'addedVoid', type: 'void' }, { stat: 'addedPoison', type: 'poison' }, { stat: 'addedBlood', type: 'blood' },
];
const TYPE_POOL: Readonly<Record<DamageType, StatId>> = {
  physical: 'physicalDamage', fire: 'fireDamage', cold: 'coldDamage', lightning: 'lightningDamage',
  void: 'voidDamage', poison: 'poisonDamage', blood: 'bloodDamage',
};

const wrathAt = (rage: number): number => Math.min(WRATH_MAX, Math.floor(rage / 10 + 1e-9) * WRATH_PER_10_RAGE);
const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

/** The attacker multiplier of damage.ts (`attackerMultiplier`) for one type of a melee hit, not vs staggered. */
function attackerMult(s: StatSheet, type: DamageType, aoe: boolean, wrath: number): number {
  const pool = TYPE_POOL[type];
  let inc = s.get('damage') + s.get(pool) + wrath + s.get('meleeDamage');
  let more = moreMultiplier(s, 'damage') * moreMultiplier(s, pool) * moreMultiplier(s, 'meleeDamage');
  if (aoe) { inc += s.get('aoeDamage'); more *= moreMultiplier(s, 'aoeDamage'); }
  return Math.max(0, 1 + inc) * Math.max(0, more);
}

/** Attack speed with the Wrath `increased` bonus folded in (as player/rage.ts syncWrath applies it). */
function attackSpeedWithWrath(s: StatSheet, wrath: number): number {
  const b = s.breakdown('attackSpeed');
  let more = 1;
  for (const m of b.more) more *= 1 + m;
  return Math.max(0.2, (b.base + b.flat) * Math.max(0, 1 + b.increased + wrath) * more);
}

/** Strike of a stat sheet against the reference knight of `areaLevel` (see module doc). */
export function strikeOf(s: StatSheet, areaLevel: number): number {
  const wrath = wrathAt(STRIKE_REF_RAGE);
  const as = attackSpeedWithWrath(s, wrath);
  const lo = s.get('weaponMin');
  const weaponAvg = (lo + Math.max(lo, s.get('weaponMax'))) / 2;
  const armour = GRAVE_KNIGHT.armor * areaFactors(areaLevel).armour;
  const pen = s.get('penPhysical');
  const c = clamp01(s.get('critChance'));
  const cm = Math.max(1, s.get('critMulti'));
  const phys = (x: number): number => (x > 0 ? x * (1 - Math.max(0, armorReduction(armour, x) - pen)) : 0);
  let damage = 0;
  let time = 0;
  for (const step of GRAVE_CLEAVE.steps) {
    time += step.duration / as;
    const aoe = step.shape === 'circle';
    const hPhys = step.coefficient * weaponAvg * attackerMult(s, 'physical', aoe, wrath);
    damage += (1 - c) * phys(hPhys) + c * phys(hPhys * cm);
    for (const a of ADDED) {
      const v = s.get(a.stat);
      if (!(v > 0)) continue;
      // Resistances 0 on the reference knight: elemental hits are unmitigated.
      damage += step.coefficient * ADDED_MEAN * v * attackerMult(s, a.type, aoe, wrath) * (1 - c + c * cm);
    }
  }
  return time > 0 ? damage / time : 0;
}

/** Toughness of a stat sheet against the reference hits of `areaLevel` (see module doc). */
export function toughnessOf(s: StatSheet, areaLevel: number): number {
  const life = s.get('maxLife');
  if (!(life > 0)) return 0;
  const f = areaFactors(areaLevel).damage;
  const taken = s.get('damageTaken');
  const bc = clamp01(s.get('blockChance'));
  const br = clamp01(s.get('blockReduction'));
  const armour = s.get('armor');
  const cleave = GRAVE_KNIGHT.tuning.cleaveDamage * f;
  const bolt = ASH_CULTIST.tuning.boltDamage * f;
  const afterArmour = (x: number): number => x * (1 - armorReduction(armour, x));
  const physTaken = ((1 - bc) * afterArmour(cleave) + bc * afterArmour(cleave * (1 - br))) * taken;
  const fireTaken = bolt * (1 - bc * br) * resistMultiplier(s.get('resFire'), 0) * taken;
  const effective = (hit: number, takenAmt: number): number => {
    if (!(hit > 0)) return life;
    const mitigation = Math.min(TOUGHNESS_MITIGATION_CAP, Math.max(-10, 1 - takenAmt / hit));
    return life / (1 - mitigation);
  };
  return (effective(cleave, physTaken) + effective(bolt, fireTaken)) / 2;
}

/** The hero card numbers for a level and loadout at an area level. */
export function heroSheet(level: number, equipped: EquippedItems, areaLevel: number): HeroSheetView {
  const s = heroStatSheet(level, equipped);
  return {
    level,
    life: s.get('maxLife'),
    armour: s.get('armor'),
    strike: strikeOf(s, areaLevel),
    toughness: toughnessOf(s, areaLevel),
  };
}

/** Strike and Toughness of a loadout (compare = estimate(after) vs estimate(before)). */
export function estimate(level: number, equipped: EquippedItems, areaLevel: number): { strike: number; toughness: number } {
  const s = heroStatSheet(level, equipped);
  return { strike: strikeOf(s, areaLevel), toughness: toughnessOf(s, areaLevel) };
}

/** Relative change of `after` over `before` (fraction; an increase from 0 counts as +100 %). */
export function relDelta(after: number, before: number): number {
  if (before > 0) return (after - before) / before;
  return after > before ? 1 : 0;
}
