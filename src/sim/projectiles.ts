/**
 * Projectiles: entities of kind 'projectile' that fly, home, collide and deal damage.
 *
 *  - Movement is sub-stepped (≤ min(hitRadius, 0.25) per sub-step) so fast bolts never skip
 *    past thin walls or small targets.
 *  - Walls and solid props stop the projectile (exploding if explodeRadius > 0).
 *  - Each hostile is hit at most once (hitIds). `pierce` extra targets may be passed through.
 *    Targets inside i-frames are passed through without consuming pierce (dodging through a bolt).
 *    A bolt passing the spot where the player's current Grave Step began is reported to the Riposte
 *    rule once (perfect dodge) without marking the player as hit.
 *  - Explosive projectiles burst on first contact, on walls and on expiry: circle damage to every
 *    hostile in explodeRadius plus an 'impact' fx.
 *  - Damage is dealt by the owner (kill credit / scaling) along the travel direction.
 */
import type { Vec2 } from '../core/math';
import { turnToward } from '../core/math';
import { dealDamage, notifyGhostEvade, queryCircle } from './combat';
import { dodgeGhost } from './player/riposte';
import type { DamageSpec, Entity, EntityId, FxEvent, ProjectileVisual, WorldLike } from './types';
import { makeEntity } from './world';

export interface ProjectileOptions {
  pos: Vec2; dir: Vec2; speed: number; maxRange: number; spec: DamageSpec; visual: ProjectileVisual;
  hitRadius?: number; pierce?: number; explodeRadius?: number; homing?: number; targetId?: EntityId | null; z?: number;
}

export const DEFAULT_PROJECTILE_Z = 0.9;
export const DEFAULT_HIT_RADIUS = 0.25;

type ImpactStyle = Extract<FxEvent, { type: 'impact' }>['style'];
const IMPACT_STYLE: Readonly<Record<ProjectileVisual, ImpactStyle>> = {
  firebolt: 'fire', bone_shard: 'bone', blood_orb: 'blood', spectral_blade: 'dust',
};

export function spawnProjectile(w: WorldLike, owner: Entity, opts: ProjectileOptions): Entity {
  const l = Math.hypot(opts.dir.x, opts.dir.y);
  const ux = l > 1e-9 ? opts.dir.x / l : Math.cos(owner.facing);
  const uy = l > 1e-9 ? opts.dir.y / l : Math.sin(owner.facing);
  const speed = Math.max(0, opts.speed);
  const hitRadius = opts.hitRadius ?? DEFAULT_HIT_RADIUS;
  const e = makeEntity(w, {
    kind: 'projectile',
    team: owner.team,
    name: opts.visual,
    pos: opts.pos,
    vel: { x: ux * speed, y: uy * speed },
    z: opts.z ?? DEFAULT_PROJECTILE_Z,
    facing: Math.atan2(uy, ux),
    radius: hitRadius,
    mass: 0.1,
    solid: false,
    vis: {
      rig: 'projectile', projectile: opts.visual, anim: 'idle', animStart: w.time, animDur: 1,
      hitFlash: 0, tint: null, scale: 1, elite: false, equipment: {},
    },
    projectile: {
      ownerId: owner.id,
      team: owner.team,
      spec: opts.spec,
      speed,
      maxRange: Math.max(0, opts.maxRange),
      traveled: 0,
      pierce: Math.max(0, Math.floor(opts.pierce ?? 0)),
      hitIds: [],
      hitRadius,
      explodeRadius: Math.max(0, opts.explodeRadius ?? 0),
      homing: Math.max(0, opts.homing ?? 0),
      targetId: opts.targetId ?? null,
    },
  });
  return w.spawn(e);
}

function despawn(e: Entity): void {
  e.remove = true;
  e.alive = false;
  e.vel.x = 0;
  e.vel.y = 0;
}

/** Projectile centre inside a solid tile, or touching a solid prop. */
function hitsObstacle(w: WorldLike, x: number, y: number, hitRadius: number): boolean {
  if (w.isSolidAt(x, y)) return true;
  const props = w.map.props;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p.solid) continue;
    const dx = x - p.pos.x, dy = y - p.pos.y, r = p.radius + hitRadius * 0.5;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

/** Burst at the projectile's position: damage every hostile in explodeRadius once, plus fx. */
function explode(w: WorldLike, e: Entity, owner: Entity | null, ux: number, uy: number): void {
  const p = e.projectile!;
  const at = { x: e.pos.x, y: e.pos.y };
  const targets = queryCircle(w, at, p.explodeRadius, p.team);
  for (const t of targets) {
    if (t === owner) continue;
    const dx = t.pos.x - at.x, dy = t.pos.y - at.y;
    const d = Math.hypot(dx, dy);
    dealDamage(w, owner, t, p.spec, d > 1e-6 ? { x: dx / d, y: dy / d } : { x: ux, y: uy });
  }
  w.emitFx({ type: 'impact', pos: at, radius: p.explodeRadius, style: e.vis.projectile === 'firebolt' ? 'fire' : 'explosion' });
  if (e.vis.projectile === 'firebolt') w.emitFx({ type: 'sfx', id: 'fire_impact', pos: at });
}

/** Wall/prop impact: explode if explosive, otherwise a small visual-specific impact. */
function impactObstacle(w: WorldLike, e: Entity, owner: Entity | null, ux: number, uy: number): void {
  const p = e.projectile!;
  if (p.explodeRadius > 0) {
    explode(w, e, owner, ux, uy);
  } else {
    const pos = { x: e.pos.x, y: e.pos.y };
    const visual = e.vis.projectile ?? 'spectral_blade';
    w.emitFx({ type: 'impact', pos, radius: 0.4, style: IMPACT_STYLE[visual], dir: Math.atan2(uy, ux) });
    if (visual === 'firebolt') w.emitFx({ type: 'sfx', id: 'fire_impact', pos });
  }
  despawn(e);
}

const ghost: Vec2 = { x: 0, y: 0 };
/** entity.data flag on a projectile that already passed the player's dodge ghost (reported once). */
const GHOST_DONE_KEY = 'projectile.ghostDone';

/**
 * A hostile shot passing over the spot where the player's Grave Step began, while its i-frames run,
 * was dodged through them (Riposte, player/riposte.ts): report it to the evade hook once and keep
 * flying. The ghost is tracked apart from `hitIds`: a bolt that passed the ghost can still hit the
 * real body once the i-frames end (rolling straight along a bolt's path is not immunity).
 */
function passDodgeGhost(w: WorldLike, e: Entity, owner: Entity | null, ux: number, uy: number): void {
  const p = e.projectile!;
  if (e.data[GHOST_DONE_KEY] === 1) return;
  const pl = w.player();
  if (!pl || !pl.alive || pl.remove || pl.team === p.team || p.hitIds.includes(pl.id)) return;
  const g = dodgeGhost(w, pl, ghost);
  if (!g) return;
  const rr = p.hitRadius + pl.radius;
  const dx = e.pos.x - g.x, dy = e.pos.y - g.y;
  if (dx * dx + dy * dy > rr * rr) return;
  e.data[GHOST_DONE_KEY] = 1;
  notifyGhostEvade(w, owner, pl, p.spec, { x: ux, y: uy });
}

/** Resolve contacts at the current position. Returns true when the projectile was consumed. */
function hitTargets(w: WorldLike, e: Entity, owner: Entity | null, ux: number, uy: number): boolean {
  const p = e.projectile!;
  passDodgeGhost(w, e, owner, ux, uy);
  const candidates = w.queryRadius(e.pos, p.hitRadius, p.team);
  for (let i = 0; i < candidates.length; i++) {
    const t = candidates[i];
    if (t === owner || !t.health || p.hitIds.includes(t.id)) continue;
    p.hitIds.push(t.id);
    if (w.time < t.invulnerableUntil) {
      // Dodged through: show the evade and keep flying.
      dealDamage(w, owner, t, p.spec, { x: ux, y: uy });
      continue;
    }
    if (p.explodeRadius > 0) {
      explode(w, e, owner, ux, uy);
      despawn(e);
      return true;
    }
    const r = dealDamage(w, owner, t, p.spec, { x: ux, y: uy });
    if (!r) continue;
    if (p.pierce > 0) { p.pierce--; continue; }
    despawn(e);
    return true;
  }
  return false;
}

function stepProjectile(w: WorldLike, e: Entity, dt: number): void {
  const p = e.projectile!;
  const owner = w.get(p.ownerId) ?? null;

  if (p.homing > 0 && p.targetId !== null) {
    const t = w.get(p.targetId);
    if (t && t.alive) e.facing = turnToward(e.facing, Math.atan2(t.pos.y - e.pos.y, t.pos.x - e.pos.x), p.homing * dt);
  }
  const ux = Math.cos(e.facing), uy = Math.sin(e.facing);
  e.vel.x = ux * p.speed;
  e.vel.y = uy * p.speed;

  const dist = Math.max(0, Math.min(p.speed * dt, p.maxRange - p.traveled));
  const subLen = Math.max(0.05, Math.min(p.hitRadius, 0.25));
  const steps = Math.max(1, Math.ceil(dist / subLen));
  const sx = (ux * dist) / steps, sy = (uy * dist) / steps, sl = dist / steps;
  for (let s = 0; s < steps; s++) {
    e.pos.x += sx;
    e.pos.y += sy;
    p.traveled += sl;
    if (hitsObstacle(w, e.pos.x, e.pos.y, p.hitRadius)) { impactObstacle(w, e, owner, ux, uy); return; }
    if (hitTargets(w, e, owner, ux, uy)) return;
  }
  if (p.traveled >= p.maxRange - 1e-6) {
    if (p.explodeRadius > 0) explode(w, e, owner, ux, uy);
    despawn(e);
  }
}

/** Move projectiles, collide with walls & hostiles (dealDamage), pierce, explode, expire. */
export function updateProjectiles(w: WorldLike, dt: number): void {
  const ents = w.entities;
  const n = ents.length; // projectiles spawned during this pass start moving next step
  for (let i = 0; i < n; i++) {
    const e = ents[i];
    if (e.kind !== 'projectile' || e.remove || !e.projectile) continue;
    stepProjectile(w, e, dt);
  }
}
