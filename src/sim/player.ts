// STUB — implemented by the player workstream. Keep these exported signatures.
import type { Vec2 } from '../core/math';
import type { Entity, InputIntent, PowerTierId, WorldLike } from './types';
export interface PowerTierDef { id: PowerTierId; name: string; level: number; blurb: string }
export const POWER_TIERS: PowerTierDef[] = [];
export function createPlayer(_w: WorldLike, _pos: Vec2, _tier: PowerTierId): Entity { throw new Error('TODO'); }
/** Read intent, manage targeting, buffering, combo, abilities, dodge, potion, cooldowns. */
export function updatePlayer(_w: WorldLike, _intent: InputIntent, _dt: number): void { throw new Error('TODO'); }
