// STUB — implemented by the enemies workstream.
import type { Vec2 } from '../../core/math';
import type { Entity, WorldLike } from '../types';
export interface EnemySpawnOptions { elite?: boolean; /** multiplier on life & damage for endless waves */ scale?: number }
export function createEnemy(_w: WorldLike, _defId: string, _pos: Vec2, _opts?: EnemySpawnOptions): Entity { throw new Error('TODO'); }
