/**
 * Caster (Ash Cultist) state machine.
 *
 *   approach   — farther than 9 u: walk toward the player.
 *   reposition — no clear line of fire (walls, pillars): walk to the nearest spot 6–7.5 u from the
 *                player that has one.
 *   strafe     — 6–9 u with a clear line: circle sideways (direction flips every few seconds or on
 *                wall contact), easing back toward ~7.5 u, always facing the player.
 *   back off   — closer than 4 u: retreat. After 1.5 s of failing to escape it may cast anyway.
 *   bolt       — cast token + clear shot (walls and pillars): 0.7 s cast with a short line telegraph
 *                and 'fire_cast' sfx, tracking the player; then an Ember Bolt (9 u/s, 12 fire,
 *                burn 2 s) is fired at the player's position at release.
 *   ash ring   — about every 8 s: a heavy circle telegraph (r 1.8) appears under the player; 1.2 s
 *                later it erupts there for 18 fire. A stagger during the cast cancels the eruption.
 */
import type { Vec2 } from '../../../core/math';
import type { CasterTuning } from '../../../content/enemies';
import { dealDamage, queryCircle } from '../../combat';
import { WALL_CONTACT_KEY, circleBlocked } from '../../physics';
import { spawnProjectile } from '../../projectiles';
import type { DamageSpec, Entity, EnemyDef, WorldLike } from '../../types';
import { startEnemyAttack } from '../attack';
import {
  MIN_HEAVY_WINDUP, cachedSpec, clearShot, distance, facePoint, facingError, moveToward, phaseTime, ready, setCooldown,
  setState, stop, tuningOf, windupTime,
} from '../kit';
import { tryAcquireToken } from '../tokens';

export const BOLT_ID = 'ash_cultist.ember_bolt';
export const RING_ID = 'ash_cultist.ash_ring';
const STRAFE_KEY = 'strafe';
const STRAFE_FLIP_KEY = 'strafeFlipAt';
const BACKOFF_KEY = 'backoffT';
const LOS_KEY = 'los';
const LOS_AT_KEY = 'losAt';
/** Seconds between line-of-fire re-checks. */
const LOS_INTERVAL = 0.2;
/** After this long failing to escape a close player, the cultist casts anyway. */
const CORNERED_AFTER = 1.5;
const CAST_ARC = 0.5;
/** Distance ahead of the cultist at which bolts are spawned. */
const MUZZLE = 0.55;
const SPOT_X_KEY = 'spotX';
const SPOT_Y_KEY = 'spotY';
const SPOT_OK_KEY = 'spotOk';
const SPOT_AT_KEY = 'spotAt';
/** Seconds between searches for a firing spot while the line of fire is blocked. */
const SPOT_INTERVAL = 0.5;
const SPOT_SAMPLES = 16;
const spot: Vec2 = { x: 0, y: 0 };

function boltSpec(def: EnemyDef, t: CasterTuning): DamageSpec {
  return cachedSpec(`${def.id}.bolt`, () => ({
    base: { fire: t.boltDamage }, tags: ['spell', 'ranged', 'projectile'], canCrit: false, stagger: t.boltStagger, knockback: 1,
    statuses: [{ id: 'burn', chance: 1, duration: t.boltBurnDuration, magnitude: t.boltBurnDps }], abilityId: BOLT_ID, procDepth: 0,
  }));
}

function ringSpec(def: EnemyDef, t: CasterTuning): DamageSpec {
  return cachedSpec(`${def.id}.ring`, () => ({
    base: { fire: t.ringDamage }, tags: ['spell', 'aoe'], canCrit: false, stagger: t.ringStagger, knockback: t.ringKnockback,
    abilityId: RING_ID, procDepth: 0, hitstopMs: 30,
  }));
}

function startBolt(w: WorldLike, e: Entity, def: EnemyDef, t: CasterTuning, target: Entity): boolean {
  if (!tryAcquireToken(w, e, 'cast')) return false;
  const windup = windupTime(e, t.boltWindup, false, 'castSpeed');
  const strike = phaseTime(e, t.boltStrike, 'castSpeed'), recovery = phaseTime(e, t.boltRecovery, 'castSpeed');
  const spec = boltSpec(def, t);
  const len = Math.min(t.boltTelegraphLength, distance(e.pos, target.pos));
  const inst = startEnemyAttack(w, e, {
    id: BOLT_ID, windup, strike, recovery, windupAnim: 'cast', strikeAnim: 'attack1',
    tags: spec.tags, targetId: target.id, windupSfx: 'fire_cast', strikeSfx: null,
    telegraphs: [{
      ownerId: e.id, shape: 'line', pos: { x: e.pos.x, y: e.pos.y }, dir: e.facing, radius: len, length: len,
      width: 0.6, duration: windup, team: e.team, danger: 'normal',
    }],
    onWindup: (w, self, inst, tgs, dt) => {
      // Track the target while casting; the telegraph turns with the caster.
      const tgt = w.get(inst.targetId);
      if (tgt && tgt.alive) facePoint(self, tgt.pos, t.turnRate, dt);
      for (const tg of tgs) { tg.dir = self.facing; tg.pos.x = self.pos.x; tg.pos.y = self.pos.y; }
    },
    onStrike: (w, self, inst) => {
      const tgt = w.get(inst.targetId);
      const fx = Math.cos(self.facing), fy = Math.sin(self.facing);
      const ox = self.pos.x + fx * MUZZLE, oy = self.pos.y + fy * MUZZLE;
      const dir = tgt && tgt.alive ? { x: tgt.pos.x - ox, y: tgt.pos.y - oy } : { x: fx, y: fy };
      spawnProjectile(w, self, {
        pos: { x: ox, y: oy }, dir, speed: t.boltSpeed, maxRange: t.boltRange, spec, visual: 'firebolt',
        hitRadius: 0.3, targetId: tgt ? tgt.id : null,
      });
    },
  });
  if (!inst) return false;
  setCooldown(w, e, 'bolt', windup + strike + recovery + t.boltCooldown * w.rng.range(0.85, 1.15));
  setState(e, 'bolt');
  return true;
}

function startRing(w: WorldLike, e: Entity, def: EnemyDef, t: CasterTuning, target: Entity): boolean {
  if (!tryAcquireToken(w, e, 'cast')) return false;
  // The eruption delay is part of the dodge contract: it is never shortened by cast speed.
  const windup = Math.max(MIN_HEAVY_WINDUP, t.ringDelay);
  const strike = 0.2, recovery = phaseTime(e, t.ringRecovery, 'castSpeed');
  const spec = ringSpec(def, t);
  const center = { x: target.pos.x, y: target.pos.y };
  const inst = startEnemyAttack(w, e, {
    id: RING_ID, windup, strike, recovery, windupAnim: 'summon', strikeAnim: 'cast',
    tags: spec.tags, targetId: target.id, windupSfx: 'fire_cast', strikeSfx: 'fire_impact',
    telegraphs: [{
      ownerId: e.id, shape: 'circle', pos: center, dir: 0, radius: t.ringRadius, duration: windup, team: e.team, danger: 'heavy',
    }],
    onStrike: (w, self) => {
      for (const h of queryCircle(w, center, t.ringRadius, self.team)) {
        const dx = h.pos.x - center.x, dy = h.pos.y - center.y;
        const l = Math.hypot(dx, dy);
        dealDamage(w, self, h, spec, l > 1e-6 ? { x: dx / l, y: dy / l } : null);
      }
      w.emitFx({ type: 'impact', pos: { x: center.x, y: center.y }, radius: t.ringRadius, style: 'fire' });
    },
  });
  if (!inst) return false;
  const jitter = w.rng.range(-t.ringIntervalJitter, t.ringIntervalJitter);
  setCooldown(w, e, 'ring', t.ringInterval + jitter);
  setState(e, 'ring');
  return true;
}

/** First-tick setup: first ring after 3–5 s, first bolt after 0.6–1.4 s, random strafe side. */
export function initCaster(w: WorldLike, e: Entity): void {
  const m = e.ai!.mem;
  m[STRAFE_KEY] = w.rng.chance(0.5) ? 1 : -1;
  m[STRAFE_FLIP_KEY] = w.time + w.rng.range(1.8, 3.5);
  setCooldown(w, e, 'ring', w.rng.range(3, 5));
  setCooldown(w, e, 'bolt', w.rng.range(0.6, 1.4));
}

/**
 * Nearest point at a comfortable range around the player with a clear line of fire (sampled on two
 * rings, re-evaluated every SPOT_INTERVAL). Writes it to ai.mem; false when there is none.
 */
function findFiringSpot(w: WorldLike, e: Entity, t: CasterTuning, target: Entity): boolean {
  const m = e.ai!.mem;
  if (w.time < (m[SPOT_AT_KEY] ?? 0)) return m[SPOT_OK_KEY] === 1;
  m[SPOT_AT_KEY] = w.time + SPOT_INTERVAL;
  let bestD = Infinity, bx = 0, by = 0;
  const radii = [(t.preferredMin + t.preferredMax) / 2, t.preferredMin];
  for (const r of radii) {
    for (let k = 0; k < SPOT_SAMPLES; k++) {
      const a = (k / SPOT_SAMPLES) * Math.PI * 2;
      spot.x = target.pos.x + Math.cos(a) * r;
      spot.y = target.pos.y + Math.sin(a) * r;
      const d = Math.hypot(spot.x - e.pos.x, spot.y - e.pos.y);
      if (d >= bestD || circleBlocked(w, spot.x, spot.y, e.radius + 0.1) || !clearShot(w, spot, target.pos, 0.3)) continue;
      bestD = d; bx = spot.x; by = spot.y;
    }
  }
  m[SPOT_OK_KEY] = bestD < Infinity ? 1 : 0;
  m[SPOT_X_KEY] = bx;
  m[SPOT_Y_KEY] = by;
  return bestD < Infinity;
}

/** Cached line-of-fire test (walls and solid props) refreshed every LOS_INTERVAL. */
function hasShot(w: WorldLike, e: Entity, target: Entity): boolean {
  const m = e.ai!.mem;
  if (w.time >= (m[LOS_AT_KEY] ?? 0)) {
    m[LOS_KEY] = clearShot(w, e.pos, target.pos, 0.3) ? 1 : 0;
    m[LOS_AT_KEY] = w.time + LOS_INTERVAL;
  }
  return m[LOS_KEY] === 1;
}

/** One AI step for a caster that is free to act. */
export function tickCaster(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  const t = tuningOf<CasterTuning>(def);
  const m = e.ai!.mem;
  if (!target) { stop(e); setState(e, 'idle'); return; }

  const d = distance(e.pos, target.pos);
  const shot = hasShot(w, e, target);
  const tooClose = d < t.backOffRange;
  m[BACKOFF_KEY] = tooClose ? (m[BACKOFF_KEY] ?? 0) + dt : 0;
  const cornered = m[BACKOFF_KEY] >= CORNERED_AFTER;

  // ── cast ──
  if (shot && d <= t.castRange && (!tooClose || cornered) && facingError(e, target.pos) <= CAST_ARC) {
    let cast = false;
    if (ready(w, e, 'ring') && !tooClose) cast = startRing(w, e, def, t, target);
    if (!cast && ready(w, e, 'bolt')) cast = startBolt(w, e, def, t, target);
    if (cast) { stop(e); return; }
  }

  // ── move ──
  const ux = (target.pos.x - e.pos.x) / Math.max(1e-6, d), uy = (target.pos.y - e.pos.y) / Math.max(1e-6, d);
  if (tooClose) {
    setState(e, 'backoff');
    moveToward(w, e, e.pos.x - ux * 3, e.pos.y - uy * 3, 1, 0, dt, 0.1);
  } else if (!shot) {
    // No line of fire: go to the nearest spot around the player that has one.
    setState(e, 'reposition');
    if (findFiringSpot(w, e, t, target)) moveToward(w, e, m[SPOT_X_KEY], m[SPOT_Y_KEY], 1, 0, dt, 0.2);
    else moveToward(w, e, target.pos.x, target.pos.y, 1, 0, dt, t.backOffRange + 0.5);
  } else if (d > t.preferredMax) {
    setState(e, 'approach');
    moveToward(w, e, target.pos.x, target.pos.y, 1, 0, dt, t.preferredMin);
  } else {
    setState(e, 'strafe');
    const lastWall = (e.data[WALL_CONTACT_KEY] as number | undefined) ?? -Infinity;
    if (w.time >= (m[STRAFE_FLIP_KEY] ?? 0) || w.time - lastWall < dt * 1.5) {
      m[STRAFE_KEY] = -(m[STRAFE_KEY] || 1);
      m[STRAFE_FLIP_KEY] = w.time + w.rng.range(1.8, 3.5);
    }
    const side = m[STRAFE_KEY] || 1;
    const ideal = (t.preferredMin + t.preferredMax) / 2;
    const radial = (d - ideal) * 0.5;
    const gx = e.pos.x - uy * side * 2 + ux * radial;
    const gy = e.pos.y + ux * side * 2 + uy * radial;
    moveToward(w, e, gx, gy, t.strafeSpeedMult, 0, dt, 0.1);
  }
  facePoint(e, target.pos, t.turnRate, dt);
}
