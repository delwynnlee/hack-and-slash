/**
 * Frame timing for the game shell (pure, DOM-free; unit-tested in tests/app-loop.test.ts).
 *
 *  - FixedStepper: turns variable real frame time into whole fixed simulation steps and an
 *    interpolation alpha for rendering. Real time is clamped per frame (a long stall never replays
 *    seconds of simulation). While the world's hit-stop is running, real time drains the hit-stop
 *    instead of the accumulator, and the renderer is shown the newest simulated state (alpha 1), so
 *    the freeze holds exactly on the impact frame and play resumes from it without a backward jump.
 *  - FramePacer: implements Settings.frameRateCap. On a 120 Hz display with a 60 fps cap, frames
 *    that arrive well before 1/60 s after the last rendered frame are skipped (sim and render).
 */

/** Something that carries a hit-stop timer in seconds (World does). */
export interface HitstopClock { hitstop: number }

const EPS = 1e-9;

export class FixedStepper {
  /** Leftover real time (s) not yet simulated. */
  private acc = 0;
  /** Simulation steps run by the latest advance(). */
  stepsThisFrame = 0;
  /** Upper bound on steps per frame (covers maxFrame plus the hit-stop resume step). */
  private readonly maxSteps: number;

  /**
   * @param dt fixed simulation step (s)
   * @param maxFrame longest real frame (s) that is simulated; longer frames are clamped
   */
  constructor(readonly dt: number, readonly maxFrame: number) {
    this.maxSteps = Math.ceil(maxFrame / dt) + 2;
  }

  /** Forget leftover time (new run, resume from pause). */
  reset(): void {
    this.acc = 0;
    this.stepsThisFrame = 0;
  }

  /**
   * Advance by one rendered frame of `realDt` seconds, calling `step` once per fixed step.
   * @param clock hit-stop owner; requests made by `step` are honoured within the same frame
   * @param hitStopEnabled when false every hit-stop is cleared instead of waited for
   * @returns interpolation alpha in [0, 1] for rendering prevPos → pos
   */
  advance(realDt: number, clock: HitstopClock, hitStopEnabled: boolean, step: () => void): number {
    let frame = Number.isFinite(realDt) && realDt > 0 ? Math.min(realDt, this.maxFrame) : 0;
    this.stepsThisFrame = 0;
    if (clock.hitstop > 0) {
      if (!hitStopEnabled) clock.hitstop = 0;
      else {
        const used = Math.min(clock.hitstop, frame);
        clock.hitstop -= used;
        frame -= used;
        if (clock.hitstop <= EPS) clock.hitstop = 0;
      }
    }
    this.acc += frame;

    while (clock.hitstop <= 0 && this.acc >= this.dt - EPS) {
      if (this.stepsThisFrame >= this.maxSteps) {
        this.acc = Math.min(this.acc, this.dt * 0.999);
        break;
      }
      step();
      this.stepsThisFrame++;
      this.acc = Math.max(0, this.acc - this.dt);
      if (clock.hitstop > 0) {
        if (!hitStopEnabled) { clock.hitstop = 0; continue; }
        // Freeze on the impact frame: hold the newest state (acc = dt ⇒ alpha 1) and let the rest of
        // this frame's real time drain the hit-stop.
        const leftover = this.acc;
        const used = Math.min(clock.hitstop, leftover);
        clock.hitstop -= used;
        if (clock.hitstop <= EPS) clock.hitstop = 0;
        this.acc = this.dt + (leftover - used);
      }
    }
    if (clock.hitstop > 0) return 1;
    const a = this.acc / this.dt;
    return a < 0 ? 0 : a > 1 ? 1 : a;
  }
}

/** Fraction of the cap's frame interval below which a frame is skipped (absorbs vsync jitter). */
const PACE_TOLERANCE = 0.8;

export class FramePacer {
  private last = Number.NEGATIVE_INFINITY;

  /** True when a frame arriving at `nowMs` should be simulated and rendered under `capFps`. */
  shouldRender(nowMs: number, capFps: number): boolean {
    const minInterval = capFps >= 120 ? 0 : (1000 / Math.max(1, capFps)) * PACE_TOLERANCE;
    if (nowMs - this.last < minInterval) return false;
    this.last = nowMs;
    return true;
  }

  reset(): void {
    this.last = Number.NEGATIVE_INFINITY;
  }
}
