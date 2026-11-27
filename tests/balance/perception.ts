/**
 * Read-only perception helpers for the balance bots: what a player can see on screen (enemies,
 * telegraph decals, projectiles) turned into geometry queries. Nothing here mutates the world.
 */
import type { Vec2 } from '../../src/core/math';
import { angleDiff } from '../../src/core/math';
import type { Entity, Telegraph } from '../../src/sim/types';

/** Anything with perceivable entities (the World, or a bot's delayed view of it). */
export interface Seen { readonly entities: readonly Entity[] }
/** Anything with a clock. */
export interface Clock { readonly time: number }

/** Living hostile enemies (training dummies excluded). */
export function livingEnemies(w: Seen): Entity[] {
  const out: Entity[] = [];
  for (const e of w.entities) if (e.kind === 'enemy' && e.team === 'enemy' && e.alive && !e.remove) out.push(e);
  return out;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Is `p` (a body of radius `margin`) inside the telegraph's shape? */
export function insideTelegraph(t: Telegraph, p: Vec2, margin: number): boolean {
  const dx = p.x - t.pos.x, dy = p.y - t.pos.y;
  const d = Math.hypot(dx, dy);
  switch (t.shape) {
    case 'circle':
      return d <= t.radius + margin;
    case 'ring':
      return d <= t.radius + margin && d >= (t.innerRadius ?? 0) - margin;
    case 'cone': {
      if (d > t.radius + margin) return false;
      if (d <= margin) return true;
      const tol = Math.asin(Math.min(1, margin / d));
      return Math.abs(angleDiff(t.dir, Math.atan2(dy, dx))) <= (t.halfAngle ?? Math.PI) + tol;
    }
    case 'line': {
      const len = t.length ?? t.radius;
      const ux = Math.cos(t.dir), uy = Math.sin(t.dir);
      const along = dx * ux + dy * uy;
      if (along < -margin || along > len + margin) return false;
      const lateral = Math.abs(-dx * uy + dy * ux);
      return lateral <= (t.width ?? 1) / 2 + margin;
    }
  }
  return false;
}

/** Seconds until the telegraph's attack lands (negative once it has). */
export function timeToLand(w: Clock, t: Telegraph): number {
  return t.start + t.duration - w.time;
}

/** Unit direction that leaves the telegraph's shape fastest from `p`. */
export function escapeDirection(t: Telegraph, p: Vec2, fallbackAngle: number): Vec2 {
  const dx = p.x - t.pos.x, dy = p.y - t.pos.y;
  if (t.shape === 'line' || t.shape === 'cone') {
    // Sideways out of the lane / arc, toward the side we already stand on.
    const ux = Math.cos(t.dir), uy = Math.sin(t.dir);
    const side = -dx * uy + dy * ux;
    const s = side >= 0 ? 1 : -1;
    return { x: -uy * s, y: ux * s };
  }
  const d = Math.hypot(dx, dy);
  if (d > 1e-3) return { x: dx / d, y: dy / d };
  return { x: Math.cos(fallbackAngle), y: Math.sin(fallbackAngle) };
}

/** Distance to walk along `dir` before the body (radius `margin`) leaves the shape (coarse, ≤ 6 u). */
export function exitDistance(t: Telegraph, p: Vec2, dir: Vec2, margin: number): number {
  const q = { x: p.x, y: p.y };
  for (let s = 0; s <= 6; s += 0.1) {
    q.x = p.x + dir.x * s;
    q.y = p.y + dir.y * s;
    if (!insideTelegraph(t, q, margin)) return s;
  }
  return 6;
}

export interface IncomingShot { projectile: Entity; eta: number; miss: number; side: Vec2 }

/**
 * Hostile projectiles that will pass within `radius` of `p`: time of closest approach (eta), miss
 * distance, and the perpendicular side-step that increases the miss.
 */
export function incomingShots(w: Seen, p: Entity, radius: number): IncomingShot[] {
  const out: IncomingShot[] = [];
  for (const e of w.entities) {
    const pr = e.projectile;
    if (!pr || e.remove || pr.team === p.team) continue;
    const vx = e.vel.x, vy = e.vel.y;
    const v2 = vx * vx + vy * vy;
    if (v2 < 1e-6) continue;
    const rx = p.pos.x - e.pos.x, ry = p.pos.y - e.pos.y;
    const tca = (rx * vx + ry * vy) / v2;
    if (tca < 0) continue;
    const cx = e.pos.x + vx * tca - p.pos.x, cy = e.pos.y + vy * tca - p.pos.y;
    const miss = Math.hypot(cx, cy);
    if (miss > radius + pr.hitRadius) continue;
    const v = Math.sqrt(v2);
    // Step to the side of the path we are already on (perpendicular to the flight line).
    let sx = -vy / v, sy = vx / v;
    if (sx * -cx + sy * -cy < 0) { sx = -sx; sy = -sy; }
    out.push({ projectile: e, eta: tca, miss, side: { x: sx, y: sy } });
  }
  return out;
}

/** Number of enemies whose bodies overlap a circle. */
export function countInCircle(enemies: readonly Entity[], c: Vec2, r: number): number {
  let n = 0;
  for (const e of enemies) if (dist(c, e.pos) <= r + e.radius) n++;
  return n;
}

/** Number of enemies a straight capsule from `from` along unit `dir` would cross. */
export function countInLine(enemies: readonly Entity[], from: Vec2, dir: Vec2, length: number, halfWidth: number): number {
  let n = 0;
  for (const e of enemies) {
    const px = e.pos.x - from.x, py = e.pos.y - from.y;
    let t = px * dir.x + py * dir.y;
    t = t < 0 ? 0 : t > length ? length : t;
    const dx = px - dir.x * t, dy = py - dir.y * t;
    const reach = halfWidth + e.radius;
    if (dx * dx + dy * dy <= reach * reach) n++;
  }
  return n;
}

/** True if `attacker` stands inside `e`'s active frontal guard arc. */
export function inGuardArc(e: Entity, attacker: Vec2): boolean {
  const g = e.guard;
  if (!g || !g.active) return false;
  const a = Math.atan2(attacker.y - e.pos.y, attacker.x - e.pos.x);
  return Math.abs(angleDiff(e.facing, a)) <= g.halfAngle;
}
