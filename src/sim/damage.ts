// STUB — implemented by the combat-core workstream. Keep these exported signatures.
import type { Vec2 } from '../core/math';
import type { DamageResult, DamageSpec, Entity, WorldLike } from './types';
/** Hit-size-dependent armour: reduction = armor / (armor + 10 × rawPhysicalHit), capped at 0.85. */
export function armorReduction(_armor: number, _rawHit: number): number { throw new Error('TODO'); }
/** Damage multiplier for a resistance (capped 0.75 before penetration) after penetration. */
export function resistMultiplier(_resist: number, _pen: number): number { throw new Error('TODO'); }
/** Pure calculation (rolls crit with world.rng). Does NOT mutate target health. */
export function computeHit(_world: WorldLike, _source: Entity | null, _target: Entity, _spec: DamageSpec, _dir: Vec2 | null): DamageResult { throw new Error('TODO'); }
