/**
 * Shared enemy-AI toolkit: definition lookup, disabled checks, facing with limited turn rate,
 * throttled wall-aware steering, line-of-fire tests, fairness-clamped attack timings and
 * locomotion animation. Behaviours are written against these helpers so every enemy turns,
 * steers and telegraphs by the same rules.
 *
 * Per-entity scratch lives in `entity.ai.mem` (numbers only). Nothing here allocates per step
 * except the (throttled) `steerToward` result.
 */
import type { Vec2 } from '../../core/math';
import { turnToward } from '../../core/math';
import { setAnim } from '../actions';
import { notifyGhostEvade } from '../combat';
import { ENEMIES } from '../../content/enemies';
import { dodgeGhost } from '../player/riposte';
import { hasLineOfSight, steerToward } from '../physics';
import { routeWaypoint } from './route';
import { isStunned } from '../status';
import type { DamageSpec, Entity, EnemyDef, WorldLike } from '../types';

/** Fairness floors from the combat spec: every wind-up ≥ 0.45 s, heavy wind-ups ≥ 0.8 s. */
export const MIN_WINDUP = 0.45;
export const MIN_HEAVY_WINDUP = 0.8;
/** Seconds between steering re-evaluations (wall feelers are the costliest AI query). */
export const STEER_INTERVAL = 0.12;
/** Re-steer immediately when the goal moved further than this since the last evaluation. */
const RESTEER_GOAL_SHIFT_SQ = 0.5 * 0.5;
/** Within this distance of the goal the straight direction is used every step (no stale steering). */
const DIRECT_RANGE = 1.0;
/** Speed below which an entity counts as standing for animation purposes. */
const MOVING_SPEED = 0.15;
const TIME_EPS = 1e-6;

/** entity.data key: id of the Bone Caller that raised this enemy. */
export const SUMMONER_KEY = 'enemies.summoner';
/** entity.data key: elite modifier id ('ironclad' | 'frenzied'). */
export const ELITE_MODIFIER_KEY = 'enemies.eliteModifier';

/** Definition of an AI-driven entity (undefined if the entity has no AI or an unknown def). */
export function defOf(e: Entity): EnemyDef | undefined {
  return e.ai ? ENEMIES[e.ai.defId] : undefined;
}

/** Typed view of a definition's behaviour tuning (see the tuning aliases in content/enemies.ts). */
export function tuningOf<T extends Record<string, number>>(def: EnemyDef): T {
  return def.tuning as T;
}

/** Staggered or stunned: no decisions, no movement, no attacks. */
export function isDisabled(w: WorldLike, e: Entity): boolean {
  return (!!e.poise && e.poise.staggeredUntil > w.time) || isStunned(e);
}

/** The player if it can currently be engaged, else null. */
export function engageableTarget(w: WorldLike): Entity | null {
  const p = w.player();
  return p && p.alive && !p.remove ? p : null;
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function angleTo(from: Vec2, to: Vec2): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

/** Absolute angle (rad) between the entity's facing and the direction to `p`. */
export function facingError(e: Entity, p: Vec2): number {
  let d = (angleTo(e.pos, p) - e.facing) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/** Rotate facing toward `angle` by at most `turnRate × dt`. */
export function faceAngle(e: Entity, angle: number, turnRate: number, dt: number): void {
  e.facing = turnToward(e.facing, angle, turnRate * dt);
}

export function facePoint(e: Entity, p: Vec2, turnRate: number, dt: number): void {
  faceAngle(e, angleTo(e.pos, p), turnRate, dt);
}

export function stop(e: Entity): void {
  e.vel.x = 0;
  e.vel.y = 0;
}

export function moveSpeedOf(e: Entity): number {
  return e.stats ? e.stats.get('moveSpeed') : 0;
}

const goalScratch: Vec2 = { x: 0, y: 0 };
const routeScratch: Vec2 = { x: 0, y: 0 };

/**
 * Walk toward (gx, gy) using wall/pillar-avoiding steering (physics.steerToward), re-evaluated every
 * STEER_INTERVAL or when the goal shifts. Sets `e.vel`; slows within 0.6 u of the goal and stops
 * inside `arrive`. When `turnRate > 0` the entity also turns toward its movement direction.
 * Returns the remaining distance to the goal.
 */
export function moveToward(
  w: WorldLike, e: Entity, gx: number, gy: number, speedMult: number, turnRate: number, dt: number, arrive = 0.15,
): number {
  const m = e.ai!.mem;
  const dx = gx - e.pos.x, dy = gy - e.pos.y;
  const d = Math.hypot(dx, dy);
  if (d <= arrive) { stop(e); return d; }

  let sx: number, sy: number;
  if (d < DIRECT_RANGE) {
    sx = dx / d; sy = dy / d;
  } else {
    const gdx = (m.goalX ?? Infinity) - gx, gdy = (m.goalY ?? Infinity) - gy;
    if (!((m.steerAt ?? -Infinity) > w.time) || gdx * gdx + gdy * gdy > RESTEER_GOAL_SHIFT_SQ) {
      goalScratch.x = gx; goalScratch.y = gy;
      // A wall between us and the goal: head for the farthest visible tile on the shortest tile path
      // (route.ts) instead of sliding along the wall.
      const via = routeWaypoint(w, e.pos, goalScratch, routeScratch);
      const dir = steerToward(w, e, via ?? goalScratch);
      m.steerX = dir.x; m.steerY = dir.y;
      m.goalX = gx; m.goalY = gy;
      // Spread re-evaluations of a crowd over different steps.
      m.steerAt = w.time + STEER_INTERVAL * (0.85 + 0.3 * ((e.id * 0.618) % 1));
    }
    sx = m.steerX; sy = m.steerY;
  }
  const speed = moveSpeedOf(e) * speedMult * Math.min(1, d / 0.6);
  e.vel.x = sx * speed;
  e.vel.y = sy * speed;
  if (turnRate > 0 && (sx !== 0 || sy !== 0)) faceAngle(e, Math.atan2(sy, sx), turnRate, dt);
  return d;
}

/**
 * True when nothing blocks a straight shot from `a` to `b`: no wall tile on the way and no solid
 * prop (pillar, brazier, gravestone…) intersecting the segment widened by `margin`.
 */
export function clearShot(w: WorldLike, a: Vec2, b: Vec2, margin = 0.15): boolean {
  if (!hasLineOfSight(w, a, b)) return false;
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  const props = w.map.props;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p.solid) continue;
    let t = l2 > 0 ? ((p.pos.x - a.x) * abx + (p.pos.y - a.y) * aby) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const cx = a.x + abx * t - p.pos.x, cy = a.y + aby * t - p.pos.y;
    const r = p.radius + margin;
    if (cx * cx + cy * cy < r * r) return false;
  }
  return true;
}

/** Speed multiplier for an attack phase from the entity's attack/cast speed. */
export function actionSpeed(e: Entity, stat: 'attackSpeed' | 'castSpeed'): number {
  return Math.max(0.2, e.stats ? e.stats.get(stat) : 1);
}

/** Wind-up seconds for `base`, sped up by the entity's speed stat but never below the fairness floor. */
export function windupTime(e: Entity, base: number, heavy: boolean, stat: 'attackSpeed' | 'castSpeed' = 'attackSpeed'): number {
  return Math.max(heavy ? MIN_HEAVY_WINDUP : MIN_WINDUP, base / actionSpeed(e, stat));
}

/** Non-wind-up phase seconds (strike, recovery) scaled by the speed stat. */
export function phaseTime(e: Entity, base: number, stat: 'attackSpeed' | 'castSpeed' = 'attackSpeed'): number {
  return base / actionSpeed(e, stat);
}

/** Ready-check for an AI cooldown stored as an absolute world time. */
export function ready(w: WorldLike, e: Entity, key: string): boolean {
  const at = e.ai!.cooldowns[key];
  return at === undefined || at <= w.time + TIME_EPS;
}

export function setCooldown(w: WorldLike, e: Entity, key: string, seconds: number): void {
  e.ai!.cooldowns[key] = w.time + seconds;
}

/** Change the behaviour state (resets the state timer). */
export function setState(e: Entity, state: string): void {
  const ai = e.ai!;
  if (ai.state === state) return;
  ai.state = state;
  ai.stateT = 0;
}

/** True while the light 0.2 s flinch animation from a hit is playing. */
export function isFlinching(w: WorldLike, e: Entity): boolean {
  return e.vis.anim === 'hit' && w.time < e.vis.animStart + e.vis.animDur;
}

/** idle/run from velocity when no action or one-shot reaction animation is playing. */
export function locomotionAnim(w: WorldLike, e: Entity): void {
  if (e.action || !e.alive) return;
  const a = e.vis.anim;
  if ((a === 'hit' || a === 'stagger' || a === 'rise') && w.time < e.vis.animStart + e.vis.animDur) return;
  const moving = e.vel.x * e.vel.x + e.vel.y * e.vel.y > MOVING_SPEED * MOVING_SPEED;
  setAnim(w, e, moving ? 'run' : 'idle');
}

/** A wave's last stand: at most this many enemies left (arrivals still due included). */
export const LAST_STAND_MAX = 2;
const standCache = new WeakMap<WorldLike, { time: number; value: boolean }>();

/**
 * Wave "last stand" (M1 polish 2): at most LAST_STAND_MAX enemies are left in the fight (enemies
 * still due to arrive count, read from the director) and every one of them is a caster or a
 * summoner. Casters and summoners then stop backing off / fleeing and press the attack, so no wave
 * ends in a long chase. Evaluated once per step per world.
 */
export function inLastStand(w: WorldLike): boolean {
  let c = standCache.get(w);
  if (c && c.time === w.time) return c.value;
  let n = 0, ok = true;
  const ents = w.entities;
  for (let i = 0; i < ents.length && ok; i++) {
    const e = ents[i];
    if (e.kind !== 'enemy' || !e.alive || e.remove) continue;
    n++;
    const b = defOf(e)?.behaviour;
    if (n > LAST_STAND_MAX || (b !== 'caster' && b !== 'summoner')) ok = false;
  }
  const d = w.director;
  const pending = d.phase === 'fighting' ? Math.max(0, d.enemiesRemainingInWave - d.enemiesAlive) : 0;
  const value = ok && n > 0 && n + pending <= LAST_STAND_MAX;
  if (!c) { c = { time: w.time, value }; standCache.set(w, c); } else { c.time = w.time; c.value = value; }
  return value;
}

const ghost: Vec2 = { x: 0, y: 0 };

/**
 * Perfect-dodge check for a melee / area strike (Riposte, player/riposte.ts): if the player is not
 * among `hits` but is rolling through Grave Step i-frames from a spot inside the strike's shape
 * (`inside(p, bodyRadius)`), the strike was negated by those i-frames — report it to the evade hook
 * (combat.notifyGhostEvade: no 'Evaded' text, nothing applied) so the Riposte rule sees it. Call after
 * the strike dealt its real hits. Returns true when the ghost was inside the shape (the caller must
 * not count the player as hit: the real body stays hittable after the i-frames).
 */
export function strikeDodgeGhost(
  w: WorldLike, self: Entity, hits: readonly Entity[], spec: DamageSpec, inside: (p: Vec2, r: number) => boolean, dir?: Vec2 | null,
): boolean {
  const p = w.player();
  if (!p || !p.alive || p.remove || p.team === self.team || hits.includes(p)) return false;
  const g = dodgeGhost(w, p, ghost);
  if (!g || !inside(g, p.radius)) return false;
  notifyGhostEvade(w, self, p, spec, dir ?? null);
  return true;
}

const specCache = new Map<string, DamageSpec>();

/**
 * A DamageSpec built once per key (enemy attack specs depend only on immutable tuning). Specs are
 * shared and must be treated as read-only by every consumer.
 */
export function cachedSpec(key: string, build: () => DamageSpec): DamageSpec {
  let s = specCache.get(key);
  if (!s) { s = build(); specCache.set(key, s); }
  return s;
}

/** Physical melee hit from an enemy: never crits, scaled by the attacker's damage pools (elites). */
export function meleeSpec(amount: number, stagger: number, knockback: number, abilityId: string, extra: Partial<DamageSpec> = {}): DamageSpec {
  return { base: { physical: amount }, tags: ['attack', 'melee'], canCrit: false, stagger, knockback, abilityId, procDepth: 0, ...extra };
}

/** Number of living enemies raised by the summoner with id `summonerId`. */
export function countSummons(w: WorldLike, summonerId: number): number {
  let n = 0;
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (e.alive && !e.remove && e.data[SUMMONER_KEY] === summonerId) n++;
  }
  return n;
}
