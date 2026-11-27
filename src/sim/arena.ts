// STUB — implemented by the enemies workstream.
import type { MapData, PowerTierId, WorldLike } from './types';
/** Hand-authored combat-laboratory courtyard (~26×26 tiles): walls, pillars, braziers, graves, lights. */
export function createArenaMap(): MapData { throw new Error('TODO'); }
export interface LabOptions { tier: PowerTierId; startWave?: number; seed?: number }
/** Initialise director state, spawn the player at map.playerSpawn and a training dummy. */
export function startLab(_w: WorldLike, _opts: LabOptions): void { throw new Error('TODO'); }
/** Wave flow: intro countdown → fighting → intermission → … → victory; defeat when player dies. */
export function updateDirector(_w: WorldLike, _dt: number): void { throw new Error('TODO'); }
/** Debug/sandbox: spawn a specific enemy near the player. */
export function spawnNearPlayer(_w: WorldLike, _defId: string, _elite?: boolean): void { throw new Error('TODO'); }
