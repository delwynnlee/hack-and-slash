// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { Entity, StatusId, StatusInstance, WorldLike } from './types';
export function applyStatus(_w: WorldLike, _target: Entity, _source: Entity | null, _id: StatusId, _duration: number, _magnitude: number, _stacks?: number): StatusInstance | null { throw new Error('TODO'); }
export function hasStatus(_e: Entity, _id: StatusId): boolean { throw new Error('TODO'); }
export function getStatus(_e: Entity, _id: StatusId): StatusInstance | undefined { throw new Error('TODO'); }
export function removeStatus(_w: WorldLike, _e: Entity, _id: StatusId): void { throw new Error('TODO'); }
/** Multiplier on movement speed from slow/chill/stun (0 when stunned). */
export function moveSpeedFactor(_e: Entity): number { throw new Error('TODO'); }
/** Multiplier on damage the entity takes from statuses (vulnerable, fortify). */
export function damageTakenFactor(_e: Entity): number { throw new Error('TODO'); }
export function updateStatuses(_w: WorldLike, _dt: number): void { throw new Error('TODO'); }
