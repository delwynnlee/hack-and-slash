// STUB — implemented by the player workstream.
import type { Vec2 } from '../core/math';
import type { Entity, InputIntent, WorldLike } from './types';
/**
 * Choose the player's target. Priority: explicit selection (sticky until explicitTargetUntil) →
 * current target if still valid & near → best score by distance, angle to move direction (or facing),
 * threat (winding-up enemies) within `range`. Returns null if nothing hostile is in range.
 */
export function selectTarget(_w: WorldLike, _player: Entity, _intent: InputIntent, _range: number): Entity | null { throw new Error('TODO'); }
/** Nearest hostile to a world point within `radius` (for tap-to-select). */
export function pickAt(_w: WorldLike, _point: Vec2, _radius: number): Entity | null { throw new Error('TODO'); }
