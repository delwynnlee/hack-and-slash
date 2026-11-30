/**
 * Damage calculation (pure apart from crit/block rolls on world.rng). Implements the authoritative
 * "Core formulas" of docs/M1_COMBAT_SPEC.md:
 *
 *  1. i-frames: world.time < target.invulnerableUntil → evaded, nothing applied.
 *  2. Attacker scaling per type (skipped when spec.unscaled or there is no attacker sheet):
 *       amount × (1 + Σ increased pools) × Π(1 + more of those pools) × enrage/weaken
 *     pools = damage + <type>Damage + meleeDamage (melee) + aoeDamage (aoe) + dotDamage (dot)
 *             + damageVsStaggered (target staggered) + damageVsElites (target rank elite / boss, M2)
 *             + Wrath (Rage users).
 *  3. Crit (never for 'dot'): chance = critChance + critBonus, multiplier = critMulti.
 *  4. Frontal guard (attacker inside guard.halfAngle of target facing; not ignoreGuard / dot), else
 *     a random block roll (blockChance / blockReduction). The attacker's guardPierce (M2, Chain Flail #10)
 *     scales the guard's reduction by (1 − guardPierce), never the block roll.
 *  5. Armour (physical hits): A / (A + 10 × rawPhysical), capped 0.85, reduced by penPhysical.
 *     DoT ticks bypass armour (armour is hit-size dependent and would erase small ticks).
 *  6. Resistances: 1 − (min(res, 0.75) − pen), res ≥ −1; penElemental applies to fire/cold/lightning.
 *  7. Taken multipliers: damageTaken stat × vulnerable / fortify / shock.
 *  8. Each type rounded to 0.1; total never negative.
 */
import type { Vec2 } from '../core/math';
import { angleDiff } from '../core/math';
import { moreMultiplier } from './stats';
import { damageDealtFactor, damageTakenFactor } from './status';
import { DAMAGE_TYPES } from './types';
import type { DamageResult, DamageSpec, DamageType, Entity, StatId, StatSheet, WorldLike } from './types';

/** Armour can never prevent more than this fraction of a physical hit. */
export const ARMOR_CAP = 0.85;
/** Resistances above this are ignored by the damage formula (still shown uncapped in breakdowns). */
export const RESIST_CAP = 0.75;
/** Wrath: +2 % damage (and attack speed) per 10 Rage, max +20 %. */
export const WRATH_PER_10_RAGE = 0.02;
export const WRATH_MAX = 0.2;

const TYPE_DAMAGE_STAT: Readonly<Record<DamageType, StatId>> = {
  physical: 'physicalDamage', fire: 'fireDamage', cold: 'coldDamage', lightning: 'lightningDamage',
  void: 'voidDamage', poison: 'poisonDamage', blood: 'bloodDamage',
};
const RESIST_STAT: Readonly<Partial<Record<DamageType, StatId>>> = {
  fire: 'resFire', cold: 'resCold', lightning: 'resLightning', void: 'resVoid', poison: 'resPoison',
};
const ELEMENTAL: Readonly<Partial<Record<DamageType, true>>> = { fire: true, cold: true, lightning: true };

/** Hit-size-dependent armour: reduction = armor / (armor + 10 × rawPhysicalHit), capped at 0.85. */
export function armorReduction(armor: number, rawHit: number): number {
  if (!(armor > 0)) return 0;
  if (!(rawHit > 0)) return ARMOR_CAP;
  return Math.min(ARMOR_CAP, armor / (armor + 10 * rawHit));
}

/** Damage multiplier for a resistance (capped 0.75 before penetration) after penetration. */
export function resistMultiplier(resist: number, pen: number): number {
  const res = Math.min(RESIST_CAP, Math.max(-1, Number.isNaN(resist) ? 0 : resist));
  return Math.max(0, 1 - (res - (pen || 0)));
}

/** Wrath bonus (fraction) from the entity's current Rage: +2 % per full 10 Rage, max +20 %. */
export function wrathBonus(e: Entity): number {
  const r = e.resource;
  if (!r || r.kind !== 'rage' || !(r.current > 0)) return 0;
  return Math.min(WRATH_MAX, Math.floor(r.current / 10 + 1e-9) * WRATH_PER_10_RAGE);
}

/** True while the entity's poise is broken. */
export function isStaggered(w: WorldLike, e: Entity): boolean {
  return !!e.poise && e.poise.staggeredUntil > w.time;
}

/** Extra details of a hit that do not fit in DamageResult (filled by computeHitDetailed). */
export interface HitDetail {
  /** Reduced by the target's frontal guard (as opposed to a random block roll). */
  guarded: boolean;
  /** Amount prevented by the guard or block roll. */
  blockedAmount: number;
  /** Total after attacker scaling and crit, before any defender mitigation. */
  preMitigation: number;
}

/** Shared scratch for callers that do not need the detail. */
const scratchDetail: HitDetail = { guarded: false, blockedAmount: 0, preMitigation: 0 };
/** Reused per-type scratch (indexed like DAMAGE_TYPES) to avoid allocations while computing. */
const scaled = new Float64Array(DAMAGE_TYPES.length);

function evadedResult(): DamageResult {
  return { total: 0, byType: {}, crit: false, blocked: false, mitigated: 0, killed: false, staggered: false, overkill: 0, evaded: true };
}

/** Direction (unit) from target toward the attack origin, or null if unknown. */
function attackOriginDir(source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null, out: Vec2): boolean {
  const fromProjectile = dir !== null && spec.tags.includes('projectile');
  if (source && !fromProjectile && source !== target) {
    const dx = source.pos.x - target.pos.x, dy = source.pos.y - target.pos.y;
    const l = Math.hypot(dx, dy);
    if (l > 1e-6) { out.x = dx / l; out.y = dy / l; return true; }
  }
  if (dir) {
    const l = Math.hypot(dir.x, dir.y);
    if (l > 1e-9) { out.x = -dir.x / l; out.y = -dir.y / l; return true; }
  }
  return false;
}

const originScratch: Vec2 = { x: 0, y: 0 };

/** True if the hit comes from inside the target's active frontal guard. */
export function isGuarded(source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null): boolean {
  const g = target.guard;
  if (!g || !g.active || spec.ignoreGuard || spec.tags.includes('dot')) return false;
  if (!attackOriginDir(source, target, spec, dir, originScratch)) return false;
  const a = Math.atan2(originScratch.y, originScratch.x);
  return Math.abs(angleDiff(target.facing, a)) <= g.halfAngle;
}

/** True when `target` is an elite or a boss (`Entity.rank`, SPEC §5.5): the damageVsElites pool applies (SPEC §3.6). */
export function isEliteRank(target: Entity): boolean {
  return target.rank === 'elite' || target.rank === 'boss';
}

/** Sum of the attacker's increased pools and the product of their more multipliers for one type. */
function attackerMultiplier(
  stats: StatSheet, type: DamageType, melee: boolean, aoe: boolean, dot: boolean, vsStaggered: boolean, vsElite: boolean, wrath: number,
): number {
  const typeStat = TYPE_DAMAGE_STAT[type];
  let inc = stats.get('damage') + stats.get(typeStat) + wrath;
  let more = moreMultiplier(stats, 'damage') * moreMultiplier(stats, typeStat);
  if (melee) { inc += stats.get('meleeDamage'); more *= moreMultiplier(stats, 'meleeDamage'); }
  if (aoe) { inc += stats.get('aoeDamage'); more *= moreMultiplier(stats, 'aoeDamage'); }
  if (dot) { inc += stats.get('dotDamage'); more *= moreMultiplier(stats, 'dotDamage'); }
  if (vsStaggered) { inc += stats.get('damageVsStaggered'); more *= moreMultiplier(stats, 'damageVsStaggered'); }
  // M2 (SPEC §3.6, family 21 Crownbreaker's): a pool against elites and bosses. Without the stat this adds 0 and
  // multiplies by 1 (exact), so an M1 elite takes bit-identical damage (lab golden).
  if (vsElite) { inc += stats.get('damageVsElites'); more *= moreMultiplier(stats, 'damageVsElites'); }
  return Math.max(0, 1 + inc) * Math.max(0, more);
}

/**
 * computeHit plus the extra `detail` (guard vs block, blocked amount, pre-mitigation total).
 * Pure apart from rolling crit/block on world.rng. Does NOT mutate the target.
 */
export function computeHitDetailed(
  world: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null, detail: HitDetail,
): DamageResult {
  return computeHitImpl(world, source, target, spec, dir, detail, false);
}

/**
 * Damage the hit would deal if the target were not invulnerable, WITHOUT any random roll: no crit,
 * no block roll (a frontal guard still applies). Never touches world.rng, so calling it cannot change
 * a seeded run. Used by the Riposte rule ("an enemy hit that would deal ≥ 1 damage was negated").
 */
export function previewHitTotal(world: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null): number {
  return computeHitImpl(world, source, target, spec, dir, previewDetail, true).total;
}

const previewDetail: HitDetail = { guarded: false, blockedAmount: 0, preMitigation: 0 };

function computeHitImpl(
  world: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null, detail: HitDetail, preview: boolean,
): DamageResult {
  detail.guarded = false;
  detail.blockedAmount = 0;
  detail.preMitigation = 0;
  if (!preview && world.time < target.invulnerableUntil) return evadedResult();

  const tags = spec.tags;
  const dot = tags.includes('dot');
  const atk = !spec.unscaled && source && source.stats ? source.stats : null;

  // ── attacker scaling ──
  const melee = tags.includes('melee'), aoe = tags.includes('aoe');
  const vsStaggered = isStaggered(world, target);
  const vsElite = isEliteRank(target);
  const wrath = atk && source ? wrathBonus(source) : 0;
  const dealt = !spec.unscaled && source ? damageDealtFactor(source) : 1;
  let pre = 0;
  for (let i = 0; i < DAMAGE_TYPES.length; i++) {
    const type = DAMAGE_TYPES[i];
    const raw = spec.base[type];
    if (!(raw !== undefined && raw > 0)) { scaled[i] = 0; continue; }
    let amt = raw * dealt;
    if (atk) amt *= attackerMultiplier(atk, type, melee, aoe, dot, vsStaggered, vsElite, wrath);
    scaled[i] = amt;
    pre += amt;
  }

  // ── crit ──
  let crit = false;
  if (spec.canCrit && !dot && pre > 0 && !preview) {
    const chance = (atk ? atk.get('critChance') : 0) + (spec.critBonus ?? 0);
    if (chance >= 1) crit = true;
    else if (chance > 0) crit = world.rng.next() < chance;
    if (crit) {
      const multi = atk ? atk.get('critMulti') : (source?.stats?.get('critMulti') ?? 1.5);
      pre = 0;
      for (let i = 0; i < scaled.length; i++) { scaled[i] *= multi; pre += scaled[i]; }
    }
  }
  detail.preMitigation = pre;

  // ── guard / block ──
  const def = target.stats ?? null;
  let blockMult = 1;
  if (pre > 0) {
    if (isGuarded(source, target, spec, dir)) {
      detail.guarded = true;
      // M2 guardPierce (SPEC §3.6): the guard's reduction × (1 − guardPierce). 0 without the stat (exact: × 1).
      const pierce = atk ? atk.get('guardPierce') : 0;
      const reduction = Math.min(1, Math.max(0, target.guard!.reduction));
      blockMult = 1 - (pierce > 0 ? reduction * (1 - Math.min(1, pierce)) : reduction);
    } else if (!dot && def && !preview) {
      const chance = def.get('blockChance');
      if (chance > 0 && world.rng.next() < chance) blockMult = 1 - def.get('blockReduction');
    }
  }
  const blocked = blockMult < 1 || detail.guarded;

  // ── defender mitigation ──
  const takenMult = (def ? def.get('damageTaken') : 1) * damageTakenFactor(target);
  const penPhys = atk ? atk.get('penPhysical') : 0;
  const penElem = atk ? atk.get('penElemental') : 0;
  const byType: Partial<Record<DamageType, number>> = {};
  let total = 0;
  let afterBlock = 0;
  for (let i = 0; i < DAMAGE_TYPES.length; i++) {
    const amt = scaled[i];
    if (amt <= 0) continue;
    const type = DAMAGE_TYPES[i];
    let v = amt * blockMult;
    afterBlock += v;
    if (type === 'physical') {
      if (!dot && def) v *= 1 - Math.max(0, armorReduction(def.get('armor'), amt) - penPhys);
    } else {
      const resStat = RESIST_STAT[type];
      if (resStat && def) v *= resistMultiplier(def.get(resStat), ELEMENTAL[type] ? penElem : 0);
    }
    v = Math.round(Math.max(0, v * takenMult) * 10) / 10;
    byType[type] = v;
    total += v;
  }
  total = Math.max(0, Math.round(total * 10) / 10);
  detail.blockedAmount = Math.max(0, pre - afterBlock);

  return {
    total, byType, crit, blocked,
    mitigated: Math.max(0, Math.round((pre - total) * 10) / 10),
    killed: false, staggered: false, overkill: 0, evaded: false,
  };
}

/** Pure calculation (rolls crit with world.rng). Does NOT mutate target health. */
export function computeHit(world: WorldLike, source: Entity | null, target: Entity, spec: DamageSpec, dir: Vec2 | null): DamageResult {
  return computeHitDetailed(world, source, target, spec, dir, scratchDetail);
}
