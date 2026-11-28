/**
 * Frame timing for the game shell (pure, DOM-free; unit-tested in tests/app-loop.test.ts).
 *
 *  - FixedStepper: turns variable real frame time into whole fixed simulation steps and an
 *    interpolation alpha for rendering. Real time is clamped per frame (a long stall never replays
 *    seconds of simulation). While the world's hit-stop is running, real time drains the hit-stop
 *    instead of the accumulator, and the renderer is shown the newest simulated state (alpha 1), so
 *    the freeze holds exactly on the impact frame and play resumes from it without a backward jump.
 *  - FramePacer: implements Settings.frameRateCap. It measures the display's callback interval and
 *    skips frames only when the display is faster than the cap (a 120 Hz display under a 60 fps cap
 *    renders every other callback). At or below the cap every callback is rendered.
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

/** Raw callback intervals kept to estimate the display rate (median of the last RATE_RING). */
const RATE_RING = 15;
/** Callbacks measured before the pacer trusts its rate estimate (until then every callback renders). */
const RATE_WARMUP = 4;
/** A display whose callback interval is at least this fraction of the cap's interval is "at the cap". */
const AT_CAP = 0.75;
/** Callback intervals outside (0, IGNORE_ABOVE_MS) are pauses, not the display rate. */
const IGNORE_ABOVE_MS = 100;

/**
 * Frame-rate cap. iPhone playtest 2026-11-28 (report v2): the display called back 59.8 times a
 * second but the game rendered 56.5: the old fixed rule ("skip a callback less than 0.8 / cap after
 * the last rendered one") also fired on a 60 Hz display whenever Safari delivered one callback late
 * and the next on time, and every skip became a 33 ms frame — 278 of 4 765 frames, the stutter the
 * tester saw. Now a callback is only ever skipped when the measured display rate is above the cap,
 * and then with half a callback interval of jitter tolerance.
 */
export class FramePacer {
  private last = Number.NEGATIVE_INFINITY;
  private prevCall = Number.NEGATIVE_INFINITY;
  private readonly ring = new Float64Array(RATE_RING);
  private readonly scratch = new Float64Array(RATE_RING);
  private head = 0;
  private n = 0;
  /** Callbacks skipped since construction or reset() (diagnostics). */
  skipped = 0;

  /** True when a frame arriving at `nowMs` should be simulated and rendered under `capFps`. */
  shouldRender(nowMs: number, capFps: number): boolean {
    const dt = nowMs - this.prevCall;
    if (dt > 0 && dt < IGNORE_ABOVE_MS) {
      this.ring[this.head] = dt;
      this.head = (this.head + 1) % RATE_RING;
      if (this.n < RATE_RING) this.n++;
    }
    this.prevCall = nowMs;
    if (capFps < 120 && this.n >= RATE_WARMUP) {
      const capMs = 1000 / Math.max(1, capFps);
      const call = this.callbackInterval();
      if (call < capMs * AT_CAP && nowMs - this.last < capMs - call * 0.5) {
        this.skipped++;
        return false;
      }
    }
    this.last = nowMs;
    return true;
  }

  /** Median of the recent callback intervals (ms); NaN before any were measured. Never allocates. */
  callbackInterval(): number {
    const n = this.n;
    if (n === 0) return Number.NaN;
    const a = this.scratch;
    for (let i = 0; i < n; i++) {
      const v = this.ring[i];
      let j = i - 1;
      while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; }
      a[j + 1] = v;
    }
    return n % 2 ? a[n >> 1] : (a[(n >> 1) - 1] + a[n >> 1]) / 2;
  }

  reset(): void {
    this.last = Number.NEGATIVE_INFINITY;
    this.prevCall = Number.NEGATIVE_INFINITY;
    this.head = 0;
    this.n = 0;
  }
}
