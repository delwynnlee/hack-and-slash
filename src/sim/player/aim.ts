/**
 * Aim resolution: turns the raw aim of a press into the AbilityContext an ability activates with.
 *
 * Abilities (`intent.abilityAim[i]`): a world-space vector of length 0..1 (fraction of the range) is
 * an explicit aim; `null` (or a zero vector) means auto-target — toward the current target, else
 * along the facing. Location abilities clamp the aim point to their range.
 *
 * Primary attack: the swing faces the current target when it is within GRAVE_CLEAVE.faceRange
 * (and, with free mouse / stick aim, within GRAVE_CLEAVE.aimAssistCone of that aim); otherwise it
 * follows the free aim, else the movement direction, else the facing.
 */
import { angleDiff } from '../../core/math';
import type { Vec2 } from '../../core/math';
import { GRAVE_CLEAVE } from '../abilities/revenant';
import type { AbilityContext, AbilityDef, Entity } from '../types';
import { MOVE_DEADZONE } from './constants';

function usableTarget(e: Entity, target: Entity | null): target is Entity {
  return !!target && target !== e && target.alive && !target.remove;
}

/** Context for a slot ability from the press's raw aim (null = auto-target). */
export function abilityContext(e: Entity, def: AbilityDef, rawAim: Vec2 | null, target: Entity | null): AbilityContext {
  const px = e.pos.x, py = e.pos.y;
  const range = def.range;
  const targetId = usableTarget(e, target) ? target.id : null;
  if (def.aim === 'none') {
    return { aimDir: { x: Math.cos(e.facing), y: Math.sin(e.facing) }, aimPoint: { x: px, y: py }, targetId, explicitAim: false };
  }
  const l = rawAim ? Math.hypot(rawAim.x, rawAim.y) : 0;
  if (rawAim && l > 1e-4) {
    const ux = rawAim.x / l, uy = rawAim.y / l;
    const frac = def.aim === 'location' ? Math.min(1, l) : 1;
    return { aimDir: { x: ux, y: uy }, aimPoint: { x: px + ux * frac * range, y: py + uy * frac * range }, targetId, explicitAim: true };
  }
  if (usableTarget(e, target)) {
    const dx = target.pos.x - px, dy = target.pos.y - py;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      const ux = dx / d, uy = dy / d;
      const reach = Math.min(d, range);
      return { aimDir: { x: ux, y: uy }, aimPoint: { x: px + ux * reach, y: py + uy * reach }, targetId, explicitAim: false };
    }
  }
  const ux = Math.cos(e.facing), uy = Math.sin(e.facing);
  return { aimDir: { x: ux, y: uy }, aimPoint: { x: px + ux * range, y: py + uy * range }, targetId, explicitAim: false };
}

/** Context for a primary swing: target (within face range / aim cone) → free aim → movement → facing. */
export function attackContext(e: Entity, freeAim: Vec2 | null, move: Vec2, target: Entity | null, range: number): AbilityContext {
  const px = e.pos.x, py = e.pos.y;
  const aimLen = freeAim ? Math.hypot(freeAim.x, freeAim.y) : 0;
  const hasAim = !!freeAim && aimLen > 1e-4;
  let ux = Math.cos(e.facing), uy = Math.sin(e.facing);
  let targetId: number | null = null;

  if (usableTarget(e, target)) {
    const dx = target.pos.x - px, dy = target.pos.y - py;
    const d = Math.hypot(dx, dy);
    let use = d <= GRAVE_CLEAVE.faceRange;
    if (use && hasAim && d > 1e-6) {
      use = Math.abs(angleDiff(Math.atan2(freeAim!.y, freeAim!.x), Math.atan2(dy, dx))) <= GRAVE_CLEAVE.aimAssistCone;
    }
    if (use) {
      targetId = target.id;
      if (d > 1e-6) { ux = dx / d; uy = dy / d; }
    }
  }
  if (targetId === null) {
    const ml = Math.hypot(move.x, move.y);
    if (hasAim) { ux = freeAim!.x / aimLen; uy = freeAim!.y / aimLen; }
    else if (ml > MOVE_DEADZONE) { ux = move.x / ml; uy = move.y / ml; }
  }
  return { aimDir: { x: ux, y: uy }, aimPoint: { x: px + ux * range, y: py + uy * range }, targetId, explicitAim: hasAim };
}
