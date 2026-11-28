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

/** New laboratory world: arena map, player at its spawn, training dummy, intro to wave `startWave` (1). */
export function createLabWorld(tier: PowerTierId, seed: number = randomSeed(), startWave?: number): World {
  const world = new World(createArenaMap(), seed);
  startLab(world, startWave === undefined ? { tier, seed } : { tier, seed, startWave });
  return world;
}

/**
 * Debug / automated-test hook: `?startWave=N` (2–10) makes laboratory runs open on wave N (the smoke
 * test films the wave-4 Grave Knight fight this way). Such runs are not written to the records.
 */
export function startWaveFromQuery(search: string): number | undefined {
  const m = /[?&]startWave=(\d+)(?:&|$)/.exec(search);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 2 && n <= 10 ? n : undefined;
}

/** Arena world with no player and no director: the animated backdrop behind the title screen. */
export function createBackdropWorld(): World {
  return new World(createArenaMap(), 1);
}

/**
 * Laboratory run over? Lab-only (M2): dungeon and courtyard worlds end through their session
 * (`DungeonHudState.exit`, SPEC §2.5), never through this tracker. A director without `mode` counts as the lab.
 */
export const isRunOver = (d: Pick<DirectorState, 'phase'> & { mode?: DirectorState['mode'] }): boolean =>
  (d.mode === undefined || d.mode === 'lab') && (d.phase === 'victory' || d.phase === 'defeat');

/**
 * Run-end sequencing for the shell. The run is recorded on the very first frame it is over ('record'),
 * so pausing, quitting, restarting or the app being killed during the victory / defeat banner never
 * drops it; the results screen follows `delayMs` later ('results').
 */
export class RunEndTracker {
  private endedAt = -1;
  constructor(private readonly delayMs: number) {}

  reset(): void { this.endedAt = -1; }

  /** True once the run has ended (and was reported as 'record'). */
  get ended(): boolean { return this.endedAt >= 0; }

  update(d: Pick<DirectorState, 'phase'> & { mode?: DirectorState['mode'] }, now: number): 'record' | 'results' | null {
    if (!isRunOver(d)) return null;
    if (this.endedAt < 0) {
      this.endedAt = now;
      return 'record';
    }
    return now - this.endedAt >= this.delayMs ? 'results' : null;
  }
}

/** Record input for persist/records from a finished LABORATORY run (lab-only: records are lab records). */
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
