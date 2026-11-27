/**
 * Which target the HUD target frame and the world target marker show (pure; unit-tested in
 * tests/ui-target.test.ts). Shared by src/ui (target frame) and src/render (ground ring, chevron).
 *
 * Nothing is shown when the player is missing or dead, when there is no target, or when the target
 * is dead, flagged for removal or the player itself. The training dummy is only shown when the player
 * explicitly selected it (tap / click, `explicitTargetUntil > time`) or is hitting it right now with
 * no other hostile within DUMMY_CLEAR_RADIUS — between waves an auto-target falling back to the
 * dummy must not read as "your foe is the Training Dummy".
 */
import type { Entity, WorldLike } from '../../sim/types';

/** The player counts as hitting the dummy for this long after its last damage (seconds). */
export const DUMMY_HIT_WINDOW = 2.5;
/** Any other living hostile this close to the player hides an auto-targeted dummy (world units). */
export const DUMMY_CLEAR_RADIUS = 8;

export type TargetWorld = Pick<WorldLike, 'time' | 'entities' | 'get' | 'player'>;

export function shownTarget(world: TargetWorld): Entity | undefined {
  const p = world.player();
  if (!p || !p.alive || p.remove || !p.player) return undefined;
  const t = world.get(p.player.targetId);
  if (!t || !t.alive || t.remove || t.kind === 'player' || t.id === p.id) return undefined;
  if (t.kind !== 'dummy') return t;
  if (p.player.explicitTargetUntil > world.time) return t;
  const h = t.health;
  if (!h || !(world.time - h.lastDamagedAt <= DUMMY_HIT_WINDOW) || h.lastDamagedAt > world.time) return undefined;
  const r2 = DUMMY_CLEAR_RADIUS * DUMMY_CLEAR_RADIUS;
  for (const e of world.entities) {
    if (e === t || e === p || !e.alive || e.remove || e.kind !== 'enemy' || e.team === p.team) continue;
    const dx = e.pos.x - p.pos.x, dy = e.pos.y - p.pos.y;
    if (dx * dx + dy * dy <= r2) return undefined;
  }
  return t;
}

/** True when the shown target was explicitly selected by the player. */
export function isExplicitTarget(world: TargetWorld): boolean {
  const p = world.player();
  return !!p && !!p.player && p.player.explicitTargetUntil > world.time;
}
