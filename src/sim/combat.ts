// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { Vec2 } from '../core/math';
import type { DamageResult, DamageSpec, Entity, Team, WorldLike } from './types';
export { isHostile } from './world';
/** Full hit application: computeHit → barrier/life → poise/stagger → knockback → statuses → fx → events → death. Returns null if target can't be hit. */
export function dealDamage(_w: WorldLike, _source: Entity | null, _target: Entity, _spec: DamageSpec, _dir?: Vec2 | null): DamageResult | null { throw new Error('TODO'); }
export function killEntity(_w: WorldLike, _target: Entity, _killer: Entity | null, _spec: DamageSpec | null): void { throw new Error('TODO'); }
export function heal(_w: WorldLike, _target: Entity, _amount: number): number { throw new Error('TODO'); }
export function spendResource(_w: WorldLike, _e: Entity, _amount: number): boolean { throw new Error('TODO'); }
export function gainResource(_w: WorldLike, _e: Entity, _amount: number): void { throw new Error('TODO'); }
/** Living entities hostile to `team` within a cone (origin, facing rad, radius, halfAngle rad). Includes target radius. */
export function queryCone(_w: WorldLike, _origin: Vec2, _facing: number, _radius: number, _halfAngle: number, _team: Team): Entity[] { throw new Error('TODO'); }
export function queryCircle(_w: WorldLike, _center: Vec2, _radius: number, _team: Team): Entity[] { throw new Error('TODO'); }
/** Hostiles intersecting a capsule from `from` along unit `dir` for `length` with half-width `halfWidth`. */
export function queryLine(_w: WorldLike, _from: Vec2, _dir: Vec2, _length: number, _halfWidth: number, _team: Team): Entity[] { throw new Error('TODO'); }
/** Per-step regen/decay: life & resource regen, rage decay out of combat, poise recovery, hit-flash decay. */
export function updateVitals(_w: WorldLike, _dt: number): void { throw new Error('TODO'); }
