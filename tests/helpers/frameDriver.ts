/**
 * Drives one rendered frame of N fixed steps through the REAL shell code path (FixedStepper + FrameIntent,
 * exactly as Game.ts playFrame / stepOnce): the intent is sampled once before the first step and its edges are
 * cleared before every later catch-up step (src/app/intentEdges.ts). For tests/app-loop-edges.test.ts (F):
 * one E press or label tap must fire once per sampled intent, not on every catch-up step.
 */
import { FrameIntent } from '../../src/app/intentEdges';
import { FixedStepper } from '../../src/app/loop';
import { SIM_DT } from '../../src/sim/step';
import type { InputIntent } from '../../src/sim/types';

/** Longest real frame the shell simulates (Game.ts MAX_FRAME). */
export const MAX_FRAME = 0.25;

/**
 * Run one frame of `steps` fixed steps. `sample` is the input sampler (called at most once); `onStep` receives
 * the intent each step would simulate (copy it if you keep it: the object is reused across steps).
 * Returns the number of times `sample` ran (always 1 when steps ≥ 1).
 */
export function driveFrame(steps: number, sample: () => InputIntent, onStep: (intent: InputIntent, step: number) => void): number {
  const stepper = new FixedStepper(SIM_DT, MAX_FRAME);
  const frame = new FrameIntent();
  const clock = { hitstop: 0 };
  let samples = 0;
  let i = 0;
  frame.beginFrame();
  stepper.advance(steps * SIM_DT + 1e-9, clock, true, () => {
    onStep(frame.next(() => { samples++; return sample(); }), i++);
  });
  if (stepper.stepsThisFrame !== steps) throw new Error(`driveFrame: expected ${steps} steps, ran ${stepper.stepsThisFrame}`);
  return samples;
}

/** Snapshot of the edge-triggered fields of an intent (for assertions). */
export function edgesOf(i: InputIntent): { attack: boolean; dodge: boolean; potion: boolean; select: boolean; abilities: boolean[]; pickupId: number | null; pickupNearest: boolean } {
  return {
    attack: i.attackPressed, dodge: i.dodgePressed, potion: i.potionPressed, select: i.selectAt !== null,
    abilities: [...i.abilityPressed], pickupId: i.pickupId, pickupNearest: i.pickupNearest,
  };
}
