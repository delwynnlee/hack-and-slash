/**
 * Caster (Ash Cultist) state machine.
 *
 *   approach   — farther than 9 u: walk toward the player.
 *   reposition — no clear line of fire (walls, pillars): walk to the nearest spot 6–7.5 u from the
 *                player that has one.
 *   strafe     — 6–9 u with a clear line: circle sideways (direction flips every few seconds or on
 *                wall contact), easing back toward ~7.5 u, always facing the player.
 *   back off   — closer than 4 u: retreat. After 1.5 s of failing to escape it may cast anyway.
 *   last stand — ≤ 2 enemies left in the wave and all casters / summoners (kit.inLastStand): no
 *                backing off; the cultist keeps 3.5–5 u and casts only within 5 u, so it closes in.
 *   stuck      — no line of fire and no cast for 2 s: an Ash Ring if ready (needs no line of fire),
 *                else a wider firing-spot search (closer rings, reachable spots first), else skirt
 *                the obstacle sideways. Never parks out of sight.
 *   bolt       — cast token + clear shot (walls and pillars): 0.7 s cast with a short line telegraph
 *                and 'fire_cast' sfx, tracking the player; then an Ember Bolt (9 u/s, 12 fire,
 *                burn 2 s) is fired at the player's position at release.
 *   ash ring   — about every 8 s: a heavy circle telegraph (r 1.8) appears under the player; 1.2 s
 *                later it erupts there for 18 fire. A stagger during the cast cancels the eruption.
 */
import type { Vec2 } from '../../../core/math';
import type { CasterTuning } from '../../../content/enemies';
import { bodyInCircle, dealDamage, queryCircle } from '../../combat';
import { WALL_CONTACT_KEY, circleBlocked } from '../../physics';
import { spawnProjectile } from '../../projectiles';
import type { DamageSpec, Entity, EnemyDef, WorldLike } from '../../types';
import { startEnemyAttack } from '../attack';
import {
  MIN_HEAVY_WINDUP, cachedSpec, clearShot, distance, facePoint, facingError, inLastStand, moveToward, phaseTime, ready,
  setCooldown, setState, stop, strikeDodgeGhost, tuningOf, windupTime,
} from '../kit';
import { heavyAvailable, tryAcquireHeavy, tryAcquireToken } from '../tokens';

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
const SPOT_WIDE_KEY = 'spotWide';
/** world.time of the last cast start (bolt or ring). */
const LAST_CAST_KEY = 'lastCastAt';
/** world.time the line of fire was lost (cleared while there is one). */
const NO_SHOT_KEY = 'noShotSince';
/** Extra (closer) sampling rings of the wide firing-spot search. */
const WIDE_RADII = [4.5, 3.2];
/** Cost added to a firing spot that cannot be walked to in a straight line. */
const UNREACHABLE_PENALTY = 100;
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
  e.ai!.mem[LAST_CAST_KEY] = w.time;
  setState(e, 'bolt');
  return true;
}

function startRing(w: WorldLike, e: Entity, def: EnemyDef, t: CasterTuning, target: Entity): boolean {
  // Heavy: also needs the single heavy slot (tokens.ts).
  if (!heavyAvailable(w, e) || !tryAcquireToken(w, e, 'cast') || !tryAcquireHeavy(w, e)) return false;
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
      const hits = queryCircle(w, center, t.ringRadius, self.team);
      for (const h of hits) {
        const dx = h.pos.x - center.x, dy = h.pos.y - center.y;
        const l = Math.hypot(dx, dy);
        dealDamage(w, self, h, spec, l > 1e-6 ? { x: dx / l, y: dy / l } : null);
      }
      strikeDodgeGhost(w, self, hits, spec, (p, r) => bodyInCircle(center, t.ringRadius, p, r));
      w.emitFx({ type: 'impact', pos: { x: center.x, y: center.y }, radius: t.ringRadius, style: 'fire' });
    },
  });
  if (!inst) return false;
  const jitter = w.rng.range(-t.ringIntervalJitter, t.ringIntervalJitter);
  setCooldown(w, e, 'ring', t.ringInterval + jitter);
  e.ai!.mem[LAST_CAST_KEY] = w.time;
  setState(e, 'ring');
  return true;
}

/** First-tick setup: first ring after 3–5 s, first bolt after 0.6–1.4 s, random strafe side. */
export function initCaster(w: WorldLike, e: Entity): void {
  const m = e.ai!.mem;
  m[STRAFE_KEY] = w.rng.chance(0.5) ? 1 : -1;
  m[STRAFE_FLIP_KEY] = w.time + w.rng.range(1.8, 3.5);
  m[LAST_CAST_KEY] = w.time;
  setCooldown(w, e, 'ring', w.rng.range(3, 5));
  setCooldown(w, e, 'bolt', w.rng.range(0.6, 1.4));
}

/**
 * Nearest point around the player with a clear line of fire (re-evaluated every SPOT_INTERVAL),
 * sampled on rings at `radii`. `wide` (stuck or last stand) adds closer rings and prefers spots the
 * cultist can walk to in a straight line. Writes it to ai.mem; false when there is none.
 */
function findFiringSpot(w: WorldLike, e: Entity, target: Entity, radii: readonly number[], wide: boolean): boolean {
  const m = e.ai!.mem;
  if (w.time < (m[SPOT_AT_KEY] ?? 0) && (m[SPOT_WIDE_KEY] === 1) === wide) return m[SPOT_OK_KEY] === 1;
  m[SPOT_AT_KEY] = w.time + SPOT_INTERVAL;
  m[SPOT_WIDE_KEY] = wide ? 1 : 0;
  let best = Infinity, bx = 0, by = 0;
  for (const r of radii) {
    for (let k = 0; k < SPOT_SAMPLES; k++) {
      const a = (k / SPOT_SAMPLES) * Math.PI * 2;
      spot.x = target.pos.x + Math.cos(a) * r;
      spot.y = target.pos.y + Math.sin(a) * r;
      let cost = Math.hypot(spot.x - e.pos.x, spot.y - e.pos.y);
      if (cost >= best || circleBlocked(w, spot.x, spot.y, e.radius + 0.1) || !clearShot(w, spot, target.pos, 0.3)) continue;
      if (wide && !clearShot(w, e.pos, spot, e.radius)) cost += UNREACHABLE_PENALTY;
      if (cost >= best) continue;
      best = cost; bx = spot.x; by = spot.y;
    }
  }
  m[SPOT_OK_KEY] = best < Infinity ? 1 : 0;
  m[SPOT_X_KEY] = bx;
  m[SPOT_Y_KEY] = by;
  return best < Infinity;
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

/** Flip the strafe side on a timer or right after touching a wall / pillar. */
function updateStrafeSide(w: WorldLike, e: Entity, dt: number): number {
  const m = e.ai!.mem;
  const lastWall = (e.data[WALL_CONTACT_KEY] as number | undefined) ?? -Infinity;
  if (w.time >= (m[STRAFE_FLIP_KEY] ?? 0) || w.time - lastWall < dt * 1.5) {
    m[STRAFE_KEY] = -(m[STRAFE_KEY] || 1);
    m[STRAFE_FLIP_KEY] = w.time + w.rng.range(1.8, 3.5);
  }
  return m[STRAFE_KEY] || 1;
}

/** One AI step for a caster that is free to act. */
export function tickCaster(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  const t = tuningOf<CasterTuning>(def);
  const m = e.ai!.mem;
  if (!target) { stop(e); setState(e, 'idle'); return; }

  const stand = inLastStand(w);
  const prefMin = stand ? t.lastStandMin : t.preferredMin;
  const prefMax = stand ? t.lastStandMax : t.preferredMax;
  const castRange = stand ? t.lastStandMax : t.castRange;
  const backOff = stand ? 0 : t.backOffRange;

  const d = distance(e.pos, target.pos);
  const shot = hasShot(w, e, target);
  if (shot) m[NO_SHOT_KEY] = -1;
  else if (!((m[NO_SHOT_KEY] ?? -1) >= 0)) m[NO_SHOT_KEY] = w.time;
  const stuck = !shot && w.time - m[NO_SHOT_KEY] >= t.stuckAfter && w.time - (m[LAST_CAST_KEY] ?? -Infinity) >= t.stuckAfter;
  const tooClose = d < backOff;
  m[BACKOFF_KEY] = tooClose ? (m[BACKOFF_KEY] ?? 0) + dt : 0;
  const cornered = m[BACKOFF_KEY] >= CORNERED_AFTER;

  // ── cast ──
  if (shot && d <= castRange && (!tooClose || cornered) && facingError(e, target.pos) <= CAST_ARC) {
    let cast = false;
    if (ready(w, e, 'ring') && !tooClose) cast = startRing(w, e, def, t, target);
    if (!cast && ready(w, e, 'bolt')) cast = startBolt(w, e, def, t, target);
    if (cast) { stop(e); return; }
  }
  // ── stuck: an Ash Ring erupts under the player and needs no line of fire ──
  if (stuck && d <= t.castRange && ready(w, e, 'ring') && startRing(w, e, def, t, target)) { stop(e); return; }

  // ── move ──
  const ux = (target.pos.x - e.pos.x) / Math.max(1e-6, d), uy = (target.pos.y - e.pos.y) / Math.max(1e-6, d);
  if (tooClose && !stuck) {
    setState(e, 'backoff');
    moveToward(w, e, e.pos.x - ux * 3, e.pos.y - uy * 3, 1, 0, dt, 0.1);
  } else if (!shot) {
    // No line of fire: go to the nearest spot around the player that has one.
    setState(e, stuck ? 'stuck' : 'reposition');
    const wide = stuck || stand;
    const mid = (prefMin + prefMax) / 2;
    const radii = wide ? [mid, prefMin, ...WIDE_RADII] : [mid, prefMin];
    if (findFiringSpot(w, e, target, radii, wide)) moveToward(w, e, m[SPOT_X_KEY], m[SPOT_Y_KEY], 1, 0, dt, 0.2);
    else if (stuck) {
      // Nowhere to fire from: skirt the obstacle sideways (flipping at walls) while edging closer.
      const side = updateStrafeSide(w, e, dt);
      moveToward(w, e, e.pos.x - uy * side * 2 + ux * 0.6, e.pos.y + ux * side * 2 + uy * 0.6, 1, 0, dt, 0.1);
    } else moveToward(w, e, target.pos.x, target.pos.y, 1, 0, dt, Math.max(backOff, prefMin * 0.75) + 0.5);
  } else if (d > prefMax) {
    setState(e, 'approach');
    moveToward(w, e, target.pos.x, target.pos.y, 1, 0, dt, prefMin);
  } else {
    setState(e, stand ? 'press' : 'strafe');
    const side = updateStrafeSide(w, e, dt);
    const ideal = (prefMin + prefMax) / 2;
    const radial = (d - ideal) * 0.5;
    const gx = e.pos.x - uy * side * 2 + ux * radial;
    const gy = e.pos.y + ux * side * 2 + uy * radial;
    moveToward(w, e, gx, gy, t.strafeSpeedMult, 0, dt, 0.1);
  }
  facePoint(e, target.pos, t.turnRate, dt);
}
