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
}

/** 60 fps target: 16.7 ms with 20 % tolerance (one missed vsync at 60 or 120 Hz exceeds it). */
export const DEFAULT_GOVERNOR: GovernorOptions = {
  levels: [1, 0.85, 0.7],
  budget: (1 / 60) * 1.2,
  downAfter: 2,
  upAfter: 6,
  upAfterMax: 48,
};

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

  constructor(opts: Partial<GovernorOptions> = {}) {
    this.o = { ...DEFAULT_GOVERNOR, ...opts };
    this.upWait = this.o.upAfter;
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
  }

  /** Feed one gameplay frame interval (seconds). Returns true when the scale changed. */
  sample(interval: number): boolean {
    if (!this.enabledValue || !(interval > 0) || interval > IGNORE_ABOVE) return false;
    this.push(interval);
    this.sinceChange += interval;
    const missShare = this.n > 0 ? this.over / this.n : 0;
    const windowFull = this.sum >= this.o.downAfter * 0.95;

    if (windowFull && missShare > MISS_SHARE && this.levelValue < this.o.levels.length - 1) {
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
