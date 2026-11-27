/**
 * Combat laboratory: the hand-authored courtyard map and the wave director. Implementation lives in
 * src/sim/arena/ (map.ts, waves.ts, director.ts); this module is the stable public entry point.
 */
export { createArenaMap, arenaLayout } from './arena/map';
export type { ArenaLayout } from './arena/map';
export { LAB_WAVES, waveSize } from './arena/waves';
export type { WaveDef, WaveEntry } from './arena/waves';
export {
  INTERMISSION_SECONDS, INTRO_SECONDS, MIN_SPAWN_DISTANCE, SPAWN_SPREAD_SECONDS, spawnNearPlayer, startLab, updateDirector,
} from './arena/director';
export type { LabOptions } from './arena/director';
export { inCombatLull, labRunning } from './arena/state';
