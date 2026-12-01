/**
 * The ON-CURVE HERO (SPEC §5.3 "Curve harness", §6.12 "Share of on-curve life"; GAME_BALANCE §6–7). Owner: stream C.
 * One definition for C's `curve.sim` and B's `tests/boss-data.test.ts` (M2_PLAN §4.3 B: "the % of on-curve life bounds,
 * using C's curve.sim hero"). Pure, deterministic and fast (no world, no sim steps: ≈ 1 ms per area), so a `*.test.ts`
 * may import it.
 *
 * Definition (SPEC §5.3): against area `a` the on-curve hero is level L = a + 1 (`curveLevel`, ≤ 20) wearing real-roller
 * gear at item level L — for every slot the best of CURVE_BEST_OF (12) candidates rolled by the real `rollItem` (the
 * build's ACTIVE_POOL, so the hero follows the content), best by the estimator; slots in doll order, a two-hander leaves
 * the off-hand empty. Candidate rarity [harness assumption, C]: Magic, and one candidate in CURVE_RARE_EVERY (4) Rare
 * where Rares can drop (area ≥ RARE_MIN_AREA, SPEC §4.3). Items whose required level exceeds L are never worn. No named
 * items (Inc 3 powers are not in the estimator).
 *
 * "Best by the estimator" [C decision, Inc 3; a docNote for SPEC §5.3]: the DEFAULT score ('physical') is the relative
 * gain in Strike (estimate.ts) plus the relative gain in effective life against the area knight's Overhead Cleave (the
 * physical half of Toughness). The literal score ('estimator': Strike + Toughness, the hero card / compare numbers) is
 * kept for the report: Toughness is the MEAN of the physical and the fire effective life, so fire resistance up to its
 * 75 % cap multiplies it far more than armour or life do, and that hero stacks fire res (44–100 % from area 5 on),
 * leaving it under-armoured against the physical heavies the harness exists to bound (knight cleave up to 53 % and elite
 * cleave up to 86 % of life at areas 7–16, both SPEC bands broken; curve.sim prints both).
 *
 * `curveSheet(area)` is the hero B's boss-data reads: the MEDIAN life / armour / fire res / damageTaken over
 * CURVE_SEEDS gear seeds (one roll's luck never moves the table); `curveHero(area, seed)` is one concrete hero with its
 * gear (curve.sim's bots fight with it).
 *
 * Shares of life (`hitTaken` / `lifeShare`) are computed with the combat formulas of sim/damage.ts: physical hits lose
 * hit-size armour (`armorReduction`), elemental hits and their DoTs the capped resistance (`resistMultiplier`), every hit
 * × the hero's `damageTaken`; no block, dodge or guard (the worst case a telegraphed hit can cost). `CURVE_VIGIL` lists
 * the Vigil's area per Descent (SPEC §5.5: min(16, area(d, 3) + 1)).
 *
 * Numbers at the Inc 3 W0 tag (pool 'inc2'): the curve.sim report (`npm run sim`), quoted in stream C's Inc 3 hand-back.
 */
import { Rng } from '../../src/core/rng';
import { DESCENT_COUNT, ossuaryArea } from '../../src/content/dungeons/ossuary/descents';
import { RARE_MIN_AREA } from '../../src/content/loot/rules';
import { armorReduction, resistMultiplier } from '../../src/sim/damage';
import { areaFactors } from '../../src/sim/enemies/elites';
import { heroStatSheet } from '../../src/sim/hero/sheet';
import { isTwoHandedItem } from '../../src/sim/items/equip';
import { estimate, strikeOf, toughnessOf } from '../../src/sim/items/estimate';
import { rollItem, starterWeapon } from '../../src/sim/items/roll';
import type { BaseSlot, EquipSlot, ItemInstance } from '../../src/sim/items/types';
import type { DamageType } from '../../src/sim/types';

/** Candidates per slot (SPEC §5.3 "best of 12"). */
export const CURVE_BEST_OF = 12;
/** One candidate in this many is Rare where Rares can drop (harness assumption; module doc). */
export const CURVE_RARE_EVERY = 4;
/** Hero level cap (content/classes/revenant.ts HERO_LEVEL_CAP). */
const LEVEL_CAP = 20;

/** Slots in the order the curve hero fills them (doll order; rings roll the ring base slot). */
const SLOT_ORDER: readonly [EquipSlot, BaseSlot][] = [
  ['weapon', 'weapon'], ['offhand', 'offhand'], ['helm', 'helm'], ['chest', 'chest'], ['gloves', 'gloves'], ['boots', 'boots'],
  ['belt', 'belt'], ['amulet', 'amulet'], ['ring1', 'ring'], ['ring2', 'ring'],
];

type Equipped = Partial<Record<EquipSlot, ItemInstance>>;

/** The on-curve hero's level against area `a` (SPEC §5.3: L = a + 1, ≤ 20). */
export function curveLevel(area: number): number {
  return Math.max(1, Math.min(LEVEL_CAP, Math.floor(area) + 1));
}

/**
 * How the curve hero ranks candidates: 'estimator' = Strike and Toughness (the hero card / compare numbers) summed as
 * relative gains; 'physical' = Strike and the effective life against the area knight's Overhead Cleave (Toughness'
 * physical half alone). See the module doc for why both exist.
 */
export type CurveScore = 'estimator' | 'physical';

/** Effective life against the area knight's Overhead Cleave (the physical half of Toughness, estimate.ts). */
function physicalEhp(level: number, area: number, worn: Equipped): number {
  const s = heroStatSheet(level, worn);
  const raw = 56 * areaFactors(area).damage;
  const taken = raw * (1 - armorReduction(s.get('armor'), raw)) * (s.get('damageTaken') || 1);
  return taken > 0 ? s.get('maxLife') * (raw / taken) : s.get('maxLife');
}

/** The relative gain of `after` over `before` under `score` (the curve hero's "best by the estimator"). */
function gain(level: number, area: number, before: Equipped, after: Equipped, score: CurveScore): number {
  const b = estimate(level, before, area);
  const a = estimate(level, after, area);
  const strike = b.strike > 0 ? a.strike / b.strike : 1;
  if (score === 'physical') {
    const pb = physicalEhp(level, area, before);
    return strike + (pb > 0 ? physicalEhp(level, area, after) / pb : 1) - 2;
  }
  return strike + (b.toughness > 0 ? a.toughness / b.toughness : 1) - 2;
}

/** The on-curve gear of a level-`level` hero against area `area` (module doc). Deterministic per (level, area, seed, score). */
export function curveGear(level: number, area: number, seed = 1, score: CurveScore = 'physical'): Equipped {
  const rng = new Rng(((seed >>> 0) * 0x9e37) ^ (level * 131 + area * 7));
  let worn: Equipped = { weapon: starterWeapon(`curve:${seed}:start`) };
  const rareOk = area >= RARE_MIN_AREA;
  for (const [slot, base] of SLOT_ORDER) {
    if (slot === 'offhand' && worn.weapon && isTwoHandedItem(worn.weapon)) continue;
    const r = rng.fork(slot);
    let best: Equipped | null = null;
    let bestGain = slot === 'weapon' ? -Infinity : 0;
    for (let k = 0; k < CURVE_BEST_OF; k++) {
      const rarity = rareOk && k % CURVE_RARE_EVERY === CURVE_RARE_EVERY - 1 ? 'rare' : 'magic';
      const item = rollItem(r.fork(`c${k}`), {
        uid: `curve:${seed}:${level}:${slot}:${k}`, rarity, itemLevel: level, source: 'kill', areaId: 'ossuary', areaLevel: area, heroLevel: level,
        playSec: 0, slots: [base],
      });
      if (item.requiredLevel > level) continue;
      const next: Equipped = { ...worn, [slot]: item };
      if (slot === 'weapon' && isTwoHandedItem(item)) delete next.offhand;
      const g = gain(level, area, worn, next, score);
      if (g > bestGain) { bestGain = g; best = next; }
    }
    if (best) worn = best;
  }
  return worn;
}

/** The on-curve hero's sheet numbers (what B's boss-data and C's curve.sim read). */
export interface CurveHero {
  area: number; level: number; equipped: Readonly<Equipped>;
  life: number; armour: number; resFire: number; damageTaken: number;
  /** The hero card's numbers against the reference knight of `area` (sim/items/estimate.ts). */
  strike: number; toughness: number;
}

const memo = new Map<string, CurveHero>();

/** One on-curve hero (its gear seed `seed`) against area `area` (module doc); memoised per (area, seed, score). */
export function curveHero(area: number, seed = 1, score: CurveScore = 'physical'): CurveHero {
  const a = Math.max(1, Math.floor(area));
  const key = `${a}|${seed}|${score}`;
  const have = memo.get(key);
  if (have) return have;
  const level = curveLevel(a);
  const equipped = curveGear(level, a, seed, score);
  const s = heroStatSheet(level, equipped);
  const h: CurveHero = {
    area: a, level, equipped,
    life: s.get('maxLife'), armour: s.get('armor'), resFire: s.get('resFire'), damageTaken: s.get('damageTaken'),
    strike: strikeOf(s, a), toughness: toughnessOf(s, a),
  };
  memo.set(key, h);
  return h;
}

/** Gear seeds of `curveSheet` (the median over them). */
export const CURVE_SEEDS: readonly number[] = Object.freeze([1, 2, 3, 4, 5, 6, 7]);

/** The numbers of an on-curve hero `hitTaken` / `lifeShare` read (a CurveHero or a `curveSheet`). */
export type CurveStats = Pick<CurveHero, 'area' | 'level' | 'life' | 'armour' | 'resFire' | 'damageTaken'>;

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sheetMemo = new Map<string, CurveStats>();

/**
 * THE on-curve hero of an area for tables (B's boss-data, SPEC §6.12 "Share of on-curve life"): the median life, armour,
 * fire resistance and damageTaken of `curveHero(area, seed, score)` over CURVE_SEEDS. Frozen; memoised.
 */
export function curveSheet(area: number, score: CurveScore = 'physical'): Readonly<CurveStats> {
  const a = Math.max(1, Math.floor(area));
  const key = `${a}|${score}`;
  const have = sheetMemo.get(key);
  if (have) return have;
  const hs = CURVE_SEEDS.map((s) => curveHero(a, s, score));
  const out = Object.freeze({
    area: a, level: curveLevel(a), life: median(hs.map((h) => h.life)), armour: median(hs.map((h) => h.armour)),
    resFire: median(hs.map((h) => h.resFire)), damageTaken: median(hs.map((h) => h.damageTaken)),
  });
  sheetMemo.set(key, out);
  return out;
}

/** Damage the hero takes from one hit of `raw` (already area-scaled) of `type` (module doc: no block, dodge or guard). */
export function hitTaken(h: Readonly<CurveStats>, raw: number, type: DamageType = 'physical'): number {
  if (!(raw > 0)) return 0;
  const taken = h.damageTaken > 0 ? h.damageTaken : 1;
  if (type === 'physical') return raw * (1 - armorReduction(h.armour, raw)) * taken;
  const res = type === 'fire' ? h.resFire : 0;
  return raw * resistMultiplier(res, 0) * taken;
}

/** `hitTaken` as a share of the hero's life (0.55 = 55 %). */
export function lifeShare(h: Readonly<CurveStats>, raw: number, type: DamageType = 'physical'): number {
  return h.life > 0 ? hitTaken(h, raw, type) / h.life : Infinity;
}

/** The area damage factor of SPEC §5.5 (`1 + 0.18 (a − 1)`), as enemies apply it. */
export function areaDamage(area: number): number {
  return areaFactors(area).damage;
}

/** The Vigil's area per Descent (SPEC §5.5: min(16, area(d, 3) + 1)): [5, 8, 11, 14, 16]. */
export const CURVE_VIGIL: readonly { descent: number; area: number }[] = Object.freeze(
  Array.from({ length: DESCENT_COUNT }, (_, i) => Object.freeze({ descent: i + 1, area: Math.min(16, ossuaryArea(i + 1, 3) + 1) })),
);
