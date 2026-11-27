// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { Vec2 } from '../core/math';
import type { DamageSpec, Entity, EntityId, ProjectileVisual, WorldLike } from './types';
export interface ProjectileOptions {
  pos: Vec2; dir: Vec2; speed: number; maxRange: number; spec: DamageSpec; visual: ProjectileVisual;
  hitRadius?: number; pierce?: number; explodeRadius?: number; homing?: number; targetId?: EntityId | null; z?: number;
}
export function spawnProjectile(_w: WorldLike, _owner: Entity, _opts: ProjectileOptions): Entity { throw new Error('TODO'); }
/** Move projectiles, collide with walls & hostiles (dealDamage), pierce, explode, expire. */
export function updateProjectiles(_w: WorldLike, _dt: number): void { throw new Error('TODO'); }
