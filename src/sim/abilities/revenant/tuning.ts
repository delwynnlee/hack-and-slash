/**
 * Revenant ability tuning — every number of Grave Cleave, Ruinous Leap, Reaping Gale and
 * Earthsplitter, transcribed from docs/M1_COMBAT_SPEC.md. Ability descriptions are generated from
 * these constants so tooltips never drift from the simulation.
 *
 * Conventions: times in seconds at speed 1.0; `hitAt` and other normalised times are fractions of
 * the action duration; angles in radians; distances in world units (1 u ≈ 1 m).
 */
import type { AnimName } from '../../types';

const DEG = Math.PI / 180;

export const ABILITY_IDS = {
  graveCleave: 'grave_cleave',
  ruinousLeap: 'ruinous_leap',
  reapingGale: 'reaping_gale',
  earthsplitter: 'earthsplitter',
} as const;

export interface CleaveStepTuning {
  name: string;
  anim: AnimName;
  duration: number;
  hitAt: number;
  shape: 'cone' | 'circle';
  radius: number;
  /** Cone half-angle (cone steps). */
  halfAngle: number;
  /** Circle centre distance ahead of the caster (circle steps). */
  offset: number;
  coefficient: number;
  stagger: number;
  knockback: number;
  hitstopMs: number;
  shake: number;
  swingStyle: 'sweep' | 'overhead';
}

export const GRAVE_CLEAVE = {
  steps: [
    {
      name: 'Rising Sweep', anim: 'attack1', duration: 0.48, hitAt: 0.45, shape: 'cone', radius: 2.3, halfAngle: 75 * DEG, offset: 0,
      coefficient: 1.0, stagger: 15, knockback: 3, hitstopMs: 0, shake: 0, swingStyle: 'sweep',
    },
    {
      name: 'Return Sweep', anim: 'attack2', duration: 0.46, hitAt: 0.42, shape: 'cone', radius: 2.3, halfAngle: 75 * DEG, offset: 0,
      coefficient: 1.05, stagger: 15, knockback: 3, hitstopMs: 0, shake: 0, swingStyle: 'sweep',
    },
    {
      name: 'Sundering Slam', anim: 'attack3', duration: 0.72, hitAt: 0.55, shape: 'circle', radius: 2.0, halfAngle: Math.PI, offset: 1.2,
      coefficient: 1.8, stagger: 45, knockback: 7, hitstopMs: 70, shake: 0.35, swingStyle: 'overhead',
    },
  ] as const satisfies readonly CleaveStepTuning[],
  /** The combo returns to the first step this long after a swing ends. */
  comboReset: 0.6,
  moveMult: 0.25,
  /** Turn rate (rad/s) toward the target during the wind-up. */
  turnRate: 14,
  /** A press during a swing is queued from this normalised time on (earlier presses are dropped). */
  bufferFrom: 0.5,
  /** Dodge may cancel the swing from hitAt + this (normalised). */
  dodgeCancelDelay: 0.05,
  /** Abilities may cancel the swing's recovery from hitAt + this (normalised). */
  abilityCancelDelay: 0.15,
  /** The swing-trail / whoosh starts this long (normalised) before the hit. */
  swingLead: 0.12,
  /** Swings auto-face a target only within this distance. */
  faceRange: 5,
  /** With free (mouse / stick) aim, the target is only used within this angle of the aim. */
  aimAssistCone: 60 * DEG,
  /** Melee magnetism: targets this far away (centre distance) are reached by a lunge. */
  magnetMin: 2.0,
  magnetMax: 3.5,
  magnetLunge: 1.5,
  /** The lunge stops at this centre distance from the target. */
  magnetStop: 1.3,
  /** The lunge completes at this fraction of the wind-up (before the hit marker). */
  lungeEnd: 0.8,
  /** Hit-stop (ms) of a sweep (steps 1–2) that lands a killing blow (feel; light hits otherwise 0). */
  killHitstopMs: 18,
  /** At most one kill hit-stop per this many seconds. */
  killHitstopInterval: 0.25,
} as const;

export const RUINOUS_LEAP = {
  range: 7,
  cooldown: 7,
  duration: 0.7,
  landAt: 0.65,
  arcHeight: 1.8,
  radius: 2.6,
  coefficient: 2.2,
  stagger: 60,
  knockback: 8,
  hitstopMs: 80,
  shake: 0.5,
  rageOnHit: 20,
  /** Tap with a target: land this far short of the target's centre. */
  tapStopShort: 0.8,
  /** Tap without a target: leap this far along the facing. */
  tapForward: 5,
  cancelAfter: 0.85,
  dodgeCancelAfter: 0.7,
} as const;

export const REAPING_GALE = {
  cooldown: 0.5,
  /** Rage required and spent on activation. */
  cost: 15,
  tickInterval: 0.25,
  radius: 2.4,
  coefficient: 0.55,
  bleedChance: 0.35,
  bleedDuration: 3,
  /** Bleed damage per second as a fraction of the triggering hit. */
  bleedFraction: 0.2,
  drainPerSecond: 18,
  moveMult: 0.75,
  /** Tap: one spin of this duration (÷ attack speed) dealing `tapCoefficient`. */
  tapDuration: 0.45,
  tapCoefficient: 1.2,
  /** Normalised time of the tap hit; holding past it turns the spin into a channel. */
  tapHitAt: 0.5,
  tapCancelAfter: 0.6,
  tickStagger: 8,
  tickKnockback: 1.5,
  tapStagger: 20,
  tapKnockback: 4,
  /** Channel ticks share one per-swing Rage budget per window of this many seconds. */
  rageWindow: 1,
  /** Spin-down after release or running out of Rage. */
  windDown: 0.12,
} as const;

export const EARTHSPLITTER = {
  range: 8,
  cooldown: 9,
  cost: 35,
  duration: 0.6,
  eruptAt: 0.5,
  length: 8,
  halfWidth: 0.9,
  segments: 4,
  /** Seconds for the fissure to travel its full length. */
  spread: 0.3,
  coefficient: 2.6,
  stagger: 80,
  sideKnockback: 5,
  hitstopMs: 60,
  shake: 0.55,
  vulnerableMagnitude: 0.2,
  vulnerableDuration: 4,
  cancelAfter: 0.9,
} as const;
