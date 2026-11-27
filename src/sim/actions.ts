// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { ActionInstance, ActionSpec, AnimName, Entity, WorldLike } from './types';
export interface StartActionOptions extends Partial<Pick<ActionInstance, 'aim' | 'aimPoint' | 'targetId' | 'onMarker' | 'onUpdate' | 'onEnd'>> {
  /** Override speed multiplier (otherwise from spec.speedStat on the entity's stats). */
  speed?: number;
  /** Start even if the current action isn't cancelable (e.g. stagger/death reactions). */
  force?: boolean;
}
/** True if `e` is alive, not stunned/staggered, and has no action or its action is past cancelAfter (dodgeCancelAfter when `forDodge`). */
export function canStartAction(_e: Entity, _forDodge?: boolean): boolean { throw new Error('TODO'); }
/** Starts (interrupting any cancelable current action, calling its onEnd(interrupted=true)). Sets vis anim. */
export function startAction(_w: WorldLike, _e: Entity, _spec: ActionSpec, _opts?: StartActionOptions): ActionInstance | null { throw new Error('TODO'); }
export function interruptAction(_w: WorldLike, _e: Entity): void { throw new Error('TODO'); }
/** Advance all entity actions: fire markers in order, apply iframes, end & clear finished actions. */
export function updateActions(_w: WorldLike, _dt: number): void { throw new Error('TODO'); }
/** Set the visual animation (resets animStart). */
export function setAnim(_w: WorldLike, _e: Entity, _anim: AnimName, _dur?: number): void { throw new Error('TODO'); }
