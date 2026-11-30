/**
 * Shared Revenant ability helpers: weapon rolls, hit specs, area scaling, multi-target strikes
 * (with per-swing Rage grouping) and presentation events.
 *
 * Every Revenant hit goes through `strikeOne`: the weapon is rolled per target on world.rng
 * (weaponMin..weaponMax) and multiplied by the skill coefficient, then dealt with dealDamage.
 *
 * M2 (SPEC §3.3, §3.6, stream A Inc 2):
 *  - Added damage (families 4–9: addedFire, addedCold, addedLightning, addedVoid, addedPoison, addedBlood): on an
 *    'attack' strike each type with v > 0 adds `lerp(v/2, v, t) × coefficient` of its type, where t is the weapon
 *    roll's own fraction inside [weaponMin, weaponMax] (0.5 for a degenerate range) — no extra RNG draw. Without
 *    the stats nothing is written into the spec (the lab is bit-identical).
 *  - `emitStrikeResolved` (ruling R14): one 'strikeResolved' event per strike resolution, also with 0 hits.
 */
import type { Vec2 } from '../../../core/math';
import { dealDamage } from '../../combat';
import { beginRageSwing, endRageSwing } from '../../player/runtime';
import type { DamageResult, DamageSpec, DamageType, Entity, FxEvent, StatId, StatusId, Tag, WorldLike } from '../../types';

/** Called for every landed (not evaded) hit of a strike, e.g. to roll an on-hit status. */
export type HitHook = (w: WorldLike, caster: Entity, target: Entity, result: DamageResult) => void;

export interface HitParams {
  abilityId: string;
  tags: Tag[];
  stagger: number;
  knockback: number;
  hitstopMs?: number;
  shake?: number;
  ignoreGuard?: boolean;
  statuses?: { id: StatusId; chance: number; duration: number; magnitude: number }[];
}

/** A fresh direct-hit DamageSpec (physical, can crit, procDepth 0); `base.physical` is set per target. */
export function makeHitSpec(p: HitParams): DamageSpec {
  return {
    base: { physical: 0 },
    tags: p.tags,
    canCrit: true,
    stagger: p.stagger,
    knockback: p.knockback,
    hitstopMs: p.hitstopMs ?? 0,
    shake: p.shake ?? 0,
    abilityId: p.abilityId,
    procDepth: 0,
    ignoreGuard: p.ignoreGuard,
    statuses: p.statuses,
  };
}

/** One weapon roll in [weaponMin, weaponMax] on world.rng. */
export function rollWeapon(w: WorldLike, e: Entity): number {
  const s = e.stats;
  if (!s) return 0;
  const lo = s.get('weaponMin');
  const hi = Math.max(lo, s.get('weaponMax'));
  return w.rng.range(lo, hi);
}

/** Radius multiplier from `areaOfEffect`: √(1 + area) (area semantics; GAME_BALANCE.md watch list #3). */
export function areaScale(e: Entity): number {
  const a = e.stats ? e.stats.get('areaOfEffect') : 0;
  return Math.sqrt(Math.max(0.1, 1 + a));
}

/** Can this entity take a hit from `caster`? */
function hittable(caster: Entity, t: Entity): boolean {
  return t !== caster && t.alive && !t.remove && !!t.health;
}

/**
 * Deal one rolled hit (weapon × coefficient) to `target` along `dir` (knockback direction).
 * Returns the result, or null if the target could not be hit.
 */
export function strikeOne(
  w: WorldLike, caster: Entity, target: Entity, spec: DamageSpec, coefficient: number, dir: Vec2 | null,
): DamageResult | null {
  if (!hittable(caster, target)) return null;
  const roll = rollWeapon(w, caster);
  spec.base.physical = roll * coefficient;
  if (spec.tags.includes('attack')) applyAddedDamage(caster, spec, roll, coefficient);
  return dealDamage(w, caster, target, spec, dir);
}

/** Added-damage stats and the damage type each adds (SPEC §3.3 families 4–9). */
export const ADDED_DAMAGE: readonly { stat: StatId; type: DamageType }[] = [
  { stat: 'addedFire', type: 'fire' }, { stat: 'addedCold', type: 'cold' }, { stat: 'addedLightning', type: 'lightning' },
  { stat: 'addedVoid', type: 'void' }, { stat: 'addedPoison', type: 'poison' }, { stat: 'addedBlood', type: 'blood' },
];

/** The fraction t of a weapon roll inside the caster's [weaponMin, weaponMax] (0.5 when the range is empty). */
export function weaponRollFraction(e: Entity, roll: number): number {
  const s = e.stats;
  if (!s) return 0.5;
  const lo = s.get('weaponMin');
  const hi = Math.max(lo, s.get('weaponMax'));
  if (!(hi - lo > 1e-9)) return 0.5;
  const t = (roll - lo) / (hi - lo);
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/**
 * Write the caster's added damage of this strike into `spec.base` (see module doc): `lerp(v/2, v, t) × coefficient`
 * per type with v > 0; a type set by an earlier target of the same reused spec is reset to 0. No RNG.
 */
export function applyAddedDamage(caster: Entity, spec: DamageSpec, roll: number, coefficient: number): void {
  const s = caster.stats;
  if (!s) return;
  let t = -1;
  for (let i = 0; i < ADDED_DAMAGE.length; i++) {
    const a = ADDED_DAMAGE[i];
    const v = s.get(a.stat);
    if (v > 0) {
      if (t < 0) t = weaponRollFraction(caster, roll);
      spec.base[a.type] = (v / 2 + (v - v / 2) * t) * coefficient;
    } else if (spec.base[a.type] !== undefined) {
      spec.base[a.type] = 0;
    }
  }
}

/**
 * One 'strikeResolved' event (ruling R14, SPEC §2.3): `pos` = where the strike resolved (the caster for sweeps and
 * Gale ticks, the slam circle centre, the leap landing, a fissure segment's centre); `hits` = targets damaged.
 * A listener-free world pays one map lookup (EventBus.emit returns at once), so the lab is unchanged.
 */
export function emitStrikeResolved(w: WorldLike, caster: Entity, abilityId: string, tags: Tag[], x: number, y: number, hits: number): void {
  w.events.emit('strikeResolved', { source: caster, abilityId, tags, pos: { x, y }, hits });
}

const radial: Vec2 = { x: 0, y: 0 };

/**
 * Hit every target once under one Rage swing. Knockback radiates from `from` (falls back to
 * `fallbackAngle` for targets exactly at `from`). Returns the number of hits that landed.
 */
export function strikeAll(
  w: WorldLike, caster: Entity, targets: readonly Entity[], spec: DamageSpec, coefficient: number,
  swingId: number, from: Vec2, fallbackAngle: number, hook?: HitHook,
): number {
  if (targets.length === 0) return 0;
  const prev = beginRageSwing(caster, swingId);
  let landed = 0;
  try {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const dx = t.pos.x - from.x, dy = t.pos.y - from.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) { radial.x = dx / d; radial.y = dy / d; } else { radial.x = Math.cos(fallbackAngle); radial.y = Math.sin(fallbackAngle); }
      const r = strikeOne(w, caster, t, spec, coefficient, radial);
      if (!r || r.evaded) continue;
      landed++;
      if (hook) hook(w, caster, t, r);
    }
  } finally {
    endRageSwing(caster, prev);
  }
  return landed;
}

/**
 * Sweep direction of a swing ribbon (FxEvent 'swing'.sweepDir). 1 = the blade travels toward
 * increasing world angle (clockwise on screen: right → left in front of a Revenant facing the
 * camera, i.e. from the character's left to its right); -1 = the opposite. Matches the rig: the
 * weapon azimuth of `attack1` (Rising Sweep) runs from the right (+) to the left (−) side, so
 * world angle decreases; `attack2` (Return Sweep) runs back; the 'spin' yaw increases.
 */
export type SweepDir = 1 | -1;
export const SWEEP_RISING: SweepDir = -1;
export const SWEEP_RETURN: SweepDir = 1;
export const SWEEP_SPIN: SweepDir = 1;

/** Emit a weapon-swing ribbon. `sweepDir` is set for lateral sweeps and spins (not overheads/thrusts). */
export function emitSwing(
  w: WorldLike, caster: Entity, style: Extract<FxEvent, { type: 'swing' }>['style'], facing: number, halfAngle: number, radius: number,
  sweepDir?: SweepDir,
): void {
  const fx: Extract<FxEvent, { type: 'swing' }> = {
    type: 'swing', ownerId: caster.id, pos: { x: caster.pos.x, y: caster.pos.y }, facing, halfAngle, radius, style,
  };
  if (sweepDir !== undefined) fx.sweepDir = sweepDir;
  w.emitFx(fx);
}

/** Emit a positioned sound effect at the caster. */
export function emitSfx(w: WorldLike, caster: Entity, id: Extract<FxEvent, { type: 'sfx' }>['id'], volume?: number): void {
  w.emitFx({ type: 'sfx', id, pos: { x: caster.pos.x, y: caster.pos.y }, volume });
}

/** Format a fraction as a whole percentage for descriptions ("0.55" → "55%"). */
export function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

/** Format a number without trailing zeros for descriptions. */
export function num(v: number): string {
  return String(Math.round(v * 100) / 100);
}
