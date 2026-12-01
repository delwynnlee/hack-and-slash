/**
 * Shared helpers of the named-item powers (SPEC §3.8 "powers/kit.ts"). OWNER: the A-lead (M2_PLAN §4.5); A1–A3 import
 * it and never edit it (a new helper is a request to the A-lead).
 *
 * Inc 3 W0 delta (lead): FINAL signatures. Bodies: `PerTargetCooldown`, `dealPowerDamage`, `fortify`, `addBarrier`,
 * `isBehind` and `weaponAverage` are implemented as SPEC §3.8 states them (small, deterministic, no RNG of their own —
 * `dealPowerDamage` goes through combat's `dealDamage`, which rolls crit / block on world.rng as every hit does);
 * `tempMore` is a W0 STUB (no effect: the A-lead implements its expiry). Nothing here is called by the lab.
 */
import { angleDiff } from '../../../core/math';
import { dealDamage } from '../../combat';
import { applyStatus } from '../../status';
import type { DamageResult, DamageSpec, DamageType, Entity, EntityId, Tag, Vec2, WorldLike } from '../../types';
import type { Handle } from '../../hitHooks';

/** Prune dead targets from a PerTargetCooldown once it holds more than this many. */
const PRUNE_AT = 32;
const EPS = 1e-6;

/**
 * Per-target cooldowns of one power (Toll's 6 s Stun per enemy, Ninefold's 1 s consume): readyAt by target id. Dead or
 * removed targets are pruned lazily (SPEC "pruned on 'killed'": a kill never needs an event here, so a kill by a proc
 * hit, which a depth-guarded proc would miss, still frees its entry).
 */
export class PerTargetCooldown {
  private readonly at = new Map<EntityId, { readyAt: number; target: Entity }>();

  /** True when `target` was never armed or its cooldown has run out at `now`. */
  ready(target: Entity, now: number): boolean {
    const e = this.at.get(target.id);
    return !e || now >= e.readyAt - EPS;
  }

  /** Start `target`'s cooldown: ready again at `now + seconds`. */
  arm(target: Entity, now: number, seconds: number): void {
    this.at.set(target.id, { readyAt: now + Math.max(0, seconds), target });
    if (this.at.size > PRUNE_AT) this.prune();
  }

  /** Drop the entries of dead or removed targets. */
  prune(): void {
    for (const [id, e] of this.at) if (!e.target.alive || e.target.remove) this.at.delete(id);
  }

  clear(): void { this.at.clear(); }

  get size(): number { return this.at.size; }
}

/** Optional parts of a power hit's DamageSpec (defaults: no crit, no stagger, no knockback, scaled). */
export type PowerHitOpts = Partial<Pick<DamageSpec, 'canCrit' | 'critBonus' | 'stagger' | 'knockback' | 'statuses' | 'unscaled' | 'fromStatus' | 'abilityId' | 'ignoreGuard' | 'hitstopMs'>>;

/**
 * A power-spawned hit (SPEC §3.8 "Recursion"): ALWAYS carries the 'proc' tag and `procDepth = depth` (the `depth` a proc
 * effect receives), so the proc depth guard and the hooks see it as a power hit; `tags` must never include the power's
 * own trigger tag. Goes through combat's `dealDamage` (events, i-frames, the hooks once wired). Returns its result
 * (null when nothing was applied).
 */
export function dealPowerDamage(
  w: WorldLike, owner: Entity, target: Entity, base: Partial<Record<DamageType, number>>, tags: readonly Tag[], depth: number,
  opts: PowerHitOpts = {}, dir: Vec2 | null = null,
): DamageResult | null {
  const t: Tag[] = tags.includes('proc') ? [...tags] : [...tags, 'proc'];
  const spec: DamageSpec = {
    base, tags: t, canCrit: opts.canCrit ?? false, stagger: opts.stagger ?? 0, knockback: opts.knockback ?? 0, procDepth: Math.max(1, depth),
  };
  if (opts.critBonus !== undefined) spec.critBonus = opts.critBonus;
  if (opts.statuses) spec.statuses = opts.statuses;
  if (opts.unscaled) spec.unscaled = true;
  if (opts.fromStatus) spec.fromStatus = opts.fromStatus;
  if (opts.abilityId) spec.abilityId = opts.abilityId;
  if (opts.ignoreGuard) spec.ignoreGuard = true;
  if (opts.hitstopMs !== undefined) spec.hitstopMs = opts.hitstopMs;
  return dealDamage(w, owner, target, spec, dir);
}

/**
 * A temporary `more` damage multiplier on `e` (+`value`, a fraction) for `seconds`, named `source`.
 * W0 STUB: no effect (returns a handle whose removal does nothing). The A-lead implements it (expiry without a per-step
 * tick, e.g. checked by the outgoing hook that reads it).
 */
export function tempMore(w: WorldLike, e: Entity, value: number, seconds: number, source: string): Handle {
  void w; void e; void value; void seconds; void source;
  return { remove(): void { /* W0 stub */ } };
}

/** Fortify `e` for `seconds` (the 'fortify' status: −magnitude damage taken; default 0.2, status.ts). */
export function fortify(w: WorldLike, e: Entity, seconds: number, magnitude = 0): void {
  applyStatus(w, e, e, 'fortify', seconds, magnitude);
}

/** Add `amount` Barrier to `e` (normal decay, combat.ts BARRIER_DECAY_PER_SECOND). Returns the barrier added (≥ 0). */
export function addBarrier(w: WorldLike, e: Entity, amount: number): number {
  void w;
  if (!e.health || !(amount > 0)) return 0;
  e.health.barrier += amount;
  return amount;
}

/** Front half-angle of "behind" (King's Betrayal: outside the target's front 120°, i.e. ±60°). */
export const BEHIND_FRONT_HALF_ANGLE = Math.PI / 3;

/** True when `attacker` stands outside `target`'s front ±`frontHalfAngle` (from the target's facing). */
export function isBehind(attacker: Entity, target: Entity, frontHalfAngle = BEHIND_FRONT_HALF_ANGLE): boolean {
  const dx = attacker.pos.x - target.pos.x, dy = attacker.pos.y - target.pos.y;
  if (Math.hypot(dx, dy) < 1e-9) return false;
  return Math.abs(angleDiff(target.facing, Math.atan2(dy, dx))) > frontHalfAngle;
}

/** The hero's weapon average ((weaponMin + weaponMax) / 2 from its stat sheet; 0 without one). */
export function weaponAverage(e: Entity): number {
  const s = e.stats;
  return s ? (s.get('weaponMin') + s.get('weaponMax')) / 2 : 0;
}
