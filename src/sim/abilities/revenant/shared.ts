/**
 * Shared Revenant ability helpers: weapon rolls, hit specs, area scaling, multi-target strikes
 * (with per-swing Rage grouping) and presentation events.
 *
 * Every Revenant hit goes through `strikeOne`: the weapon is rolled per target on world.rng
 * (weaponMin..weaponMax) and multiplied by the skill coefficient, then dealt with dealDamage.
 */
import type { Vec2 } from '../../../core/math';
import { dealDamage } from '../../combat';
import { beginRageSwing, endRageSwing } from '../../player/runtime';
import type { DamageResult, DamageSpec, Entity, FxEvent, StatusId, Tag, WorldLike } from '../../types';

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
  spec.base.physical = rollWeapon(w, caster) * coefficient;
  return dealDamage(w, caster, target, spec, dir);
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
