/**
 * Run bookkeeping for the combat laboratory: world creation for a power tier, end-of-run detection
 * and the results summary (pure helpers; the shell owns timing and the UI).
 */
import { createArenaMap, startLab } from '../sim/arena';
import type { DirectorState, PowerTierId, WorldLike } from '../sim/types';
import { World } from '../sim/world';
import type { RunSummary } from '../ui/types';
import type { RunRecordInput } from '../persist/records';

/** A fresh 32-bit seed. Presentation-side randomness: the simulation itself only uses world.rng. */
export function randomSeed(): number {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.getRandomValues === 'function') return c.getRandomValues(new Uint32Array(1))[0] >>> 0;
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

/** New laboratory world: arena map, player at its spawn, training dummy, wave 1 intro. */
export function createLabWorld(tier: PowerTierId, seed: number = randomSeed()): World {
  const world = new World(createArenaMap(), seed);
  startLab(world, { tier, seed });
  return world;
}

/** Arena world with no player and no director: the animated backdrop behind the title screen. */
export function createBackdropWorld(): World {
  return new World(createArenaMap(), 1);
}

export const isRunOver = (d: Pick<DirectorState, 'phase'>): boolean => d.phase === 'victory' || d.phase === 'defeat';

/** Record input for persist/records from a finished run. */
export function runRecord(world: WorldLike, tier: PowerTierId): RunRecordInput {
  const d = world.director;
  const victory = d.phase === 'victory';
  return {
    tier,
    wave: victory ? d.totalWaves : Math.max(1, d.wave),
    victory,
    timeSec: d.elapsed,
    kills: world.player()?.player?.stats.kills ?? 0,
  };
}

/** Results-screen summary of a finished run. */
export function runSummary(world: WorldLike, tier: PowerTierId, newRecord: boolean): RunSummary {
  const d = world.director;
  const victory = d.phase === 'victory';
  const s = world.player()?.player?.stats;
  return {
    outcome: victory ? 'victory' : 'defeat',
    wave: victory ? d.totalWaves : Math.max(1, d.wave),
    totalWaves: d.totalWaves,
    timeSec: d.elapsed,
    kills: s?.kills ?? 0,
    damageDealt: s?.damageDealt ?? 0,
    damageTaken: s?.damageTaken ?? 0,
    highestHit: s?.highestHit ?? 0,
    potionsUsed: s?.potionsUsed ?? 0,
    dodges: s?.dodges ?? 0,
    tier,
    newRecord,
  };
}
