/**
 * `generateFloor` with its report v3 trace (SPEC §6.5 step 10: the authored fallback floor is "logged in the report";
 * §6.6: generation ms "measured in report v3"). The expedition session generates every floor through this, so the
 * report's **Layouts** line names each floor's layout hash, whether the generator fell back to the authored floor, its
 * attempts and its wall ms (QA Q32: the fallback used to leave no trace).
 */
import { generateFloor, generatorStats } from '../../sim/dungeon/generate';
import type { DungeonLayout } from '../../sim/dungeon/types';
import type { FloorLayoutLog } from '../telemetry/m2';

/** Entries kept per session (3 floors, plus a Continue's regeneration; bounded like the report's other lists). */
export const FLOOR_LAYOUT_LOG_MAX = 16;

const wallMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Generate the floor and append its trace to `log` (read `generatorStats()` right after the call). */
export function generateFloorLogged(log: FloorLayoutLog[], runSeed: number, descent: number, floor: number, now: () => number = wallMs): DungeonLayout {
  const t0 = now();
  const layout = generateFloor(runSeed, descent, floor);
  const ms = now() - t0;
  const g = generatorStats();
  if (log.length < FLOOR_LAYOUT_LOG_MAX) {
    log.push({ floor, hash: layout.hash, fallback: g.lastFallback, attempts: g.lastAttempts, genMs: Number.isFinite(ms) ? ms : null });
  }
  return layout;
}
