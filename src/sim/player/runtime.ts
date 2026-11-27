/**
 * Module-private runtime state of a Revenant, stored in `entity.data['revenant.runtime']`.
 *
 * Holds what PlayerState (the shared contract) does not: per-swing Rage grouping, the applied Wrath
 * level, which abilities are currently held (channels), the potion heal-over-time and the potion
 * input buffer. Both the player controller and the ability modules read it, so it lives in this
 * dependency-free module (no imports of abilities or controller code).
 */
import type { Entity } from '../types';

export const RUNTIME_KEY = 'revenant.runtime';

/** Result of trying to execute a press now: executed, worth buffering, or pointless. */
export type PressOutcome = 'done' | 'blocked' | 'rejected';

export interface RevenantRuntime {
  /** Last issued swing id (positive, increasing). */
  swingSeq: number;
  /** Swing id that hits currently being dealt belong to (0 = none: each hit is its own swing). */
  activeSwing: number;
  /** Swing id the per-swing Rage counters below refer to. */
  countedSwing: number;
  /** Hits landed by `countedSwing` so far. */
  swingHits: number;
  /** Rage granted by `countedSwing` so far (before resourceGen). */
  swingRage: number;
  /** Counter for hits dealt outside any swing (negative ids). */
  anonSwing: number;
  /** Wrath attack-speed bonus currently applied as a stat modifier. */
  wrathApplied: number;
  /** Held state of channel abilities this step, by ability id. */
  held: Record<string, boolean>;
  /** Remaining Ichor Flask heal-over-time ticks, heal per tick and seconds to the next tick. */
  hotTicks: number;
  hotPerTick: number;
  hotTimer: number;
  /** world.time of a potion press waiting in the input buffer (-Infinity = none). */
  potionQueuedAt: number;
}

/** The entity's runtime state, created on first use. */
export function runtimeOf(e: Entity): RevenantRuntime {
  let rt = e.data[RUNTIME_KEY] as RevenantRuntime | undefined;
  if (!rt) {
    rt = {
      swingSeq: 0, activeSwing: 0, countedSwing: 0, swingHits: 0, swingRage: 0, anonSwing: 0,
      wrathApplied: 0, held: {}, hotTicks: 0, hotPerTick: 0, hotTimer: 0, potionQueuedAt: -Infinity,
    };
    e.data[RUNTIME_KEY] = rt;
  }
  return rt;
}

/** Issue a new swing id: every hit dealt under it shares one per-swing Rage budget. */
export function nextSwingId(e: Entity): number {
  const rt = runtimeOf(e);
  rt.swingSeq += 1;
  return rt.swingSeq;
}

/** Mark the hits that follow as belonging to `swingId`; returns the previous id for endRageSwing. */
export function beginRageSwing(e: Entity, swingId: number): number {
  const rt = runtimeOf(e);
  const prev = rt.activeSwing;
  rt.activeSwing = swingId;
  return prev;
}

/** Restore the swing id saved by beginRageSwing. */
export function endRageSwing(e: Entity, prev: number): void {
  runtimeOf(e).activeSwing = prev;
}

/** Swing group of the hit being processed: the active swing, else a fresh one-hit group. */
export function currentSwingGroup(rt: RevenantRuntime): number {
  if (rt.activeSwing !== 0) return rt.activeSwing;
  rt.anonSwing -= 1;
  return rt.anonSwing;
}

/** True while the player holds the button of `abilityId` (channels such as Reaping Gale). */
export function isAbilityHeld(e: Entity, abilityId: string): boolean {
  const rt = e.data[RUNTIME_KEY] as RevenantRuntime | undefined;
  return !!rt && rt.held[abilityId] === true;
}

/** Record the held state of an ability for this step. */
export function setAbilityHeld(e: Entity, abilityId: string, held: boolean): void {
  runtimeOf(e).held[abilityId] = held;
}
