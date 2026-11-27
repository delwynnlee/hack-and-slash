/**
 * Scripted displacement for player moves (dodge rolls, leaps, cleave lunges).
 *
 * A move is planned once with `sweepTo` (so the destination never lies inside a wall) and stored in
 * the action instance's scratch data (`mx`, `my` = total delta, `mf` = fraction applied). It is then
 * applied incrementally each step as deltas. Applying deltas — instead of writing absolute
 * positions — keeps separation and knockback from previous steps intact, and every increment is
 * re-checked against the map so separation can never shove the body into a wall mid-move.
 */
import type { Vec2 } from '../../core/math';
import { circleBlocked, sweepTo } from '../physics';
import type { Entity, WorldLike } from '../types';

const target: Vec2 = { x: 0, y: 0 };

/** Move `e` by (dx, dy), stopping at walls and solid props. Allocation-free unless blocked. */
export function scriptedMove(w: WorldLike, e: Entity, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  const nx = e.pos.x + dx, ny = e.pos.y + dy;
  const r = Math.max(0.05, e.radius);
  if (!circleBlocked(w, nx, ny, r)) {
    e.pos.x = nx;
    e.pos.y = ny;
    return;
  }
  target.x = nx;
  target.y = ny;
  const p = sweepTo(w, e.pos, target, r);
  e.pos.x = p.x;
  e.pos.y = p.y;
}

/** Plan a move from the entity toward `to`, clamped at walls; returns the reachable destination. */
export function planMove(w: WorldLike, e: Entity, to: Vec2, data: Record<string, number>): Vec2 {
  const dest = sweepTo(w, e.pos, to, Math.max(0.05, e.radius));
  data.mx = dest.x - e.pos.x;
  data.my = dest.y - e.pos.y;
  data.mf = 0;
  return dest;
}

/** Advance the planned move in `data` to fraction `f` (0..1). No-op without a plan. */
export function advancePlannedMove(w: WorldLike, e: Entity, data: Record<string, number>, f: number): void {
  const mx = data.mx;
  if (mx === undefined) return;
  const done = data.mf ?? 0;
  const next = f < 0 ? 0 : f > 1 ? 1 : f;
  if (next <= done) return;
  scriptedMove(w, e, mx * (next - done), data.my * (next - done));
  data.mf = next;
}
