/**
 * Dependency-free lab bookkeeping shared by the director and modules that must not import it
 * (targeting is imported by the player controller, which the director imports): which worlds are
 * running the combat laboratory.
 *
 * A plain World (unit tests, the title backdrop) starts with director.phase 'intro' and never
 * leaves it, so "intro" alone cannot mean "between waves"; `labRunning` tells the two apart.
 */
import type { WorldLike } from '../types';

const running = new WeakSet<WorldLike>();
const riseSeconds = new WeakMap<WorldLike, number>();

/** Tier delivery: seconds a husk takes to rise in this world's current wave (set by the director). */
export function setDeliveryRiseSeconds(w: WorldLike, seconds: number): void {
  riseSeconds.set(w, seconds);
}

/** Rise duration the director chose for this world (undefined outside the lab: factory default). */
export function deliveryRiseSeconds(w: WorldLike): number | undefined {
  return riseSeconds.get(w);
}

/** Mark `w` as running the lab (called by startLab). */
export function markLabRunning(w: WorldLike): void {
  running.add(w);
}

/** True once startLab ran on this world. */
export function labRunning(w: WorldLike): boolean {
  return running.has(w);
}

/**
 * True while a running lab is NOT in a fight: intro countdown, intermission, victory or defeat.
 * Always false for worlds that never ran startLab.
 */
export function inCombatLull(w: WorldLike): boolean {
  return running.has(w) && w.director.phase !== 'fighting';
}
