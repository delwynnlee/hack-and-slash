/**
 * Edge-triggered intent fields across catch-up steps (pure; M1 Game.stepOnce, moved here in M2 W0 so
 * tests/helpers/frameDriver.ts drives the exact shell code). Owner after W0: stream F.
 *
 * One rendered frame may run several fixed steps (FixedStepper catch-up). Input is sampled once, lazily, right
 * before the frame's first step; later steps of the same frame see the held state with every edge cleared,
 * so one press (attack, ability, dodge, flask, target tap, M2 loot pickup) fires exactly once per sampled
 * intent. Frames that run no step leave presses buffered inside the InputManager.
 */
import type { InputIntent } from '../sim/types';

/** Clear the edge-triggered fields of an intent that has already been simulated once. */
export function clearEdges(intent: InputIntent): void {
  intent.attackPressed = false;
  intent.dodgePressed = false;
  intent.potionPressed = false;
  intent.selectAt = null;
  for (let i = 0; i < 3; i++) {
    intent.abilityPressed[i] = false;
    intent.abilityAim[i] = null;
  }
  // M2 (SPEC §2.3): one pickup press (keyboard G) or label tap fires once per sampled intent, not on every catch-up step.
  intent.pickupId = null;
  intent.pickupNearest = false;
}

/** The intent of one rendered frame: sampled on the first step, edges cleared on the later ones. */
export class FrameIntent {
  private intent: InputIntent | null = null;

  /** Call once at the start of every rendered frame, before stepping. */
  beginFrame(): void {
    this.intent = null;
  }

  /** The intent for the next fixed step of this frame (`sample` runs at most once per frame). */
  next(sample: () => InputIntent): InputIntent {
    if (this.intent === null) this.intent = sample();
    else clearEdges(this.intent);
    return this.intent;
  }
}
