// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { Vec2 } from '../core/math';
import type { Entity, WorldLike } from './types';
/** Integrate vel (× action moveMult × status factor) + push (decays), resolve circle-vs-tile/prop collision and entity separation (by mass). Updates facing toward motion when idle. Moves projectiles? No — projectiles move in projectiles.ts. */
export function updatePhysics(_w: WorldLike, _dt: number): void { throw new Error('TODO'); }
/** Add an impulse (units/s) scaled by 1/mass; ignored during superArmor. */
export function applyKnockback(_e: Entity, _dir: Vec2, _strength: number): void { throw new Error('TODO'); }
/** Grid DDA line-of-sight between two points (walls only). */
export function hasLineOfSight(_w: WorldLike, _a: Vec2, _b: Vec2): boolean { throw new Error('TODO'); }
/** Furthest reachable point from `from` toward `to` without entering walls (for leaps/charges/dodges), keeping `radius` clearance. */
export function sweepTo(_w: WorldLike, _from: Vec2, _to: Vec2, _radius: number): Vec2 { throw new Error('TODO'); }
/** Simple steering velocity toward a goal with wall-avoidance feelers; returns unit-ish direction. */
export function steerToward(_w: WorldLike, _e: Entity, _goal: Vec2): Vec2 { throw new Error('TODO'); }
