/**
 * Adaptive resolution governor (pure; unit-tested in tests/render-governor.test.ts).
 *
 * Fed one interval per gameplay frame. When more than 10 % of the frames in the last ~2 s missed the
 * frame budget (i.e. the rolling p90 interval is over budget), it steps the render resolution down a
 * level (×1.0 → ×0.85 → ×0.7 of the settings' pixel ratio; the renderer floors the result at DPR 1).
 * After ~6 s of headroom (≤ 3 % misses) it steps back up. Levels never change faster than that, and a
 * level that had to be abandoned again soon after a step up doubles the wait before the next step up
 * (6 → 12 → 24 → 48 s), so a device on the edge settles instead of oscillating.
 *
 * Under vsync the interval of a frame that fits the budget is the display period whatever the GPU
 * load, so "headroom" can only be observed as an absence of misses; the backoff covers the case
 * where the higher level is genuinely too expensive.
 *
 * A step down must pay for itself. The governor keeps the share of missed frames at every level, and
 * once a lower level has been measured for `evalAfter` seconds it compares the two: if the lower
 * resolution did not cut the miss rate by at least a quarter, the misses are not caused by pixel cost
 * (on the 2026-11-28 iPhone sessions they stayed at ~5-6 % at ×0.70, the same as at ×1.0), so the
 * governor steps back up and never goes below that level again until reset(). A blurrier picture
 * that does not run smoother is not a trade worth making.
 */

export interface GovernorOptions {
  /** Resolution multipliers, best first. */
  levels: readonly number[];
  /** A frame interval above this (seconds) is a miss. */
  budget: number;
  /** Seconds of sustained misses before stepping down. */
  downAfter: number;
  /** Seconds of headroom before stepping up (before backoff). */
  upAfter: number;
  /** Longest wait before stepping up after repeated failures. */
  upAfterMax: number;
  /** Seconds measured at a lower level before judging whether the step down helped. */
  evalAfter: number;
}

/** 60 fps target: 16.7 ms with 20 % tolerance (one missed vsync at 60 or 120 Hz exceeds it). */
export const DEFAULT_GOVERNOR: GovernorOptions = {
  levels: [1, 0.85, 0.7],
  budget: (1 / 60) * 1.2,
  downAfter: 2,
  upAfter: 6,
  upAfterMax: 48,
  evalAfter: 8,
};

/** A step down is kept only if it cut the miss rate to at most this fraction of the level above. */
export const STEP_GAIN_REQUIRED = 0.75;
/** Seconds of samples the level above needs before a step can be judged against it. */
const EVAL_MIN_ABOVE = 1.5;

/** Fraction of frames over budget that means "p90 over budget". */
const MISS_SHARE = 0.1;
/** Fraction of frames over budget still counted as headroom. */
const HEADROOM_SHARE = 0.03;
/** Intervals longer than this are pauses (backgrounded tab, debugger, load), not frame cost. */
const IGNORE_ABOVE = 0.5;
/** A step down this soon after a step up counts as a failed step up (backoff). */
const FAILED_UP_WITHIN = 12;
/** Time stable at one level after which the backoff resets. */
const BACKOFF_RESET = 60;
const RING = 512;

export class ResolutionGovernor {
  private readonly o: GovernorOptions;
  private enabledValue = true;
  private levelValue = 0;
  // Ring buffer of the window's intervals.
  private readonly iv = new Float64Array(RING);
  private head = 0;
  private n = 0;
  private sum = 0;
  private over = 0;
  private sinceChange = 0;
  private headroom = 0;
  private upWait: number;
  private lastChangeWasUp = false;
  /** Played seconds and missed frames measured at each level since reset(). */
  private readonly levelTime: Float64Array;
  private readonly levelMiss: Float64Array;
  private readonly levelFrames: Float64Array;
  /** Deepest level allowed; lowered by an ineffective step (cleared by reset()). */
  private floorLevel: number;
  /** True when the latest change was an undo of a step down that did not help. */
  undone = false;

  constructor(opts: Partial<GovernorOptions> = {}) {
    this.o = { ...DEFAULT_GOVERNOR, ...opts };
    this.upWait = this.o.upAfter;
    const n = this.o.levels.length;
    this.levelTime = new Float64Array(n);
    this.levelMiss = new Float64Array(n);
    this.levelFrames = new Float64Array(n);
    this.floorLevel = n - 1;
  }

  /** Deepest level the governor may still step down to (levels.length - 1 unless a step failed). */
  get lowestAllowed(): number { return this.floorLevel; }

  /** Share of frames over budget measured at `level` since reset() (NaN when unmeasured). */
  missRate(level: number): number {
    const f = this.levelFrames[level];
    return f > 0 ? this.levelMiss[level] / f : NaN;
  }

  /** Current resolution multiplier (1 when disabled). */
  get scale(): number { return this.enabledValue ? this.o.levels[this.levelValue] : 1; }
  get level(): number { return this.enabledValue ? this.levelValue : 0; }
  get enabled(): boolean { return this.enabledValue; }
  /** Seconds the governor will wait with headroom before the next step up. */
  get stepUpWait(): number { return this.upWait; }

  setEnabled(on: boolean): void {
    if (on === this.enabledValue) return;
    this.enabledValue = on;
    this.reset();
  }

  /** Forget measurements and return to full resolution (new run, settings change). */
  reset(): void {
    this.levelValue = 0;
    this.clearWindow();
    this.sinceChange = 0;
    this.headroom = 0;
    this.upWait = this.o.upAfter;
    this.lastChangeWasUp = false;
    this.levelTime.fill(0);
    this.levelMiss.fill(0);
    this.levelFrames.fill(0);
    this.floorLevel = this.o.levels.length - 1;
    this.undone = false;
  }

  /** Feed one gameplay frame interval (seconds). Returns true when the scale changed. */
  sample(interval: number): boolean {
    if (!this.enabledValue || !(interval > 0) || interval > IGNORE_ABOVE) return false;
    this.push(interval);
    this.sinceChange += interval;
    const lv = this.levelValue;
    this.levelTime[lv] += interval;
    this.levelFrames[lv]++;
    if (interval > this.o.budget) this.levelMiss[lv]++;

    // Judge a step down once the lower level has been measured long enough.
    if (lv > 0 && this.levelTime[lv] >= this.o.evalAfter && this.levelTime[lv - 1] >= EVAL_MIN_ABOVE) {
      const above = this.missRate(lv - 1), here = this.missRate(lv);
      if (above > 0 && here >= above * STEP_GAIN_REQUIRED) {
        this.floorLevel = lv - 1;
        this.change(lv - 1, true);
        this.undone = true;
        return true;
      }
    }

    const missShare = this.n > 0 ? this.over / this.n : 0;
    const windowFull = this.sum >= this.o.downAfter * 0.95;

    if (windowFull && missShare > MISS_SHARE && this.levelValue < this.floorLevel) {
      if (this.lastChangeWasUp && this.sinceChange < FAILED_UP_WITHIN) this.upWait = Math.min(this.o.upAfterMax, this.upWait * 2);
      this.change(this.levelValue + 1, false);
      return true;
    }
    this.headroom = missShare <= HEADROOM_SHARE ? this.headroom + interval : 0;
    if (this.sinceChange > BACKOFF_RESET) this.upWait = this.o.upAfter;
    if (this.levelValue > 0 && windowFull && this.headroom >= this.upWait && this.sinceChange >= this.upWait) {
      this.change(this.levelValue - 1, true);
      return true;
    }
    return false;
  }

  private change(level: number, up: boolean): void {
    this.undone = false;
    this.levelValue = level;
    this.lastChangeWasUp = up;
    this.sinceChange = 0;
    this.headroom = 0;
    this.clearWindow();
  }

  private clearWindow(): void {
    this.head = 0;
    this.n = 0;
    this.sum = 0;
    this.over = 0;
  }

  private push(v: number): void {
    const budget = this.o.budget;
    if (this.n === RING) this.drop();
    const i = (this.head + this.n) % RING;
    this.iv[i] = v;
    this.n++;
    this.sum += v;
    if (v > budget) this.over++;
    // Keep ~downAfter seconds of samples.
    while (this.n > 1 && this.sum - this.iv[this.head] >= this.o.downAfter) this.drop();
  }

  private drop(): void {
    const v = this.iv[this.head];
    this.head = (this.head + 1) % RING;
    this.n--;
    this.sum -= v;
    if (v > this.o.budget) this.over--;
  }
}

/** True when automated tests asked for a fixed resolution (?noGovernor or localStorage hc.debug.noGovernor = '1'). */
export function governorDisabledByEnvironment(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if (new URLSearchParams(window.location.search).has('noGovernor')) return true;
    return window.localStorage?.getItem('hc.debug.noGovernor') === '1';
  } catch {
    return false;
  }
}
