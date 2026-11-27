/**
 * Lightweight frame statistics for the game shell: a fixed-size ring of rendered-frame intervals
 * and per-frame CPU work (simulation + presentation), plus a smoothed FPS for the HUD readout.
 * Recording never allocates; summaries (percentiles) allocate and are meant for tests and
 * diagnostics only (window.__hc).
 */

export interface FrameSummary {
  /** Frames in the window. */
  frames: number;
  /** Interval between rendered frames (ms). */
  intervalP50: number;
  intervalP95: number;
  intervalMax: number;
  /** Frames whose interval exceeded 1.5× the median (visible hitches). */
  hitches: number;
  /** Main-thread work per frame inside the shell (ms). */
  workP50: number;
  workP95: number;
  workMax: number;
  /** Mean simulation steps per rendered frame. */
  stepsMean: number;
}

const percentile = (sorted: Float64Array, p: number): number => {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
};

export class FrameStats {
  private readonly interval: Float32Array;
  private readonly work: Float32Array;
  private readonly steps: Uint8Array;
  private head = 0;
  private count = 0;
  /** Exponentially smoothed frames per second. */
  fps = 60;

  constructor(readonly capacity = 600) {
    this.interval = new Float32Array(capacity);
    this.work = new Float32Array(capacity);
    this.steps = new Uint8Array(capacity);
  }

  record(intervalMs: number, workMs: number, steps: number): void {
    this.interval[this.head] = intervalMs;
    this.work[this.head] = workMs;
    this.steps[this.head] = Math.min(255, steps);
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
    if (intervalMs > 0) this.fps += (1000 / intervalMs - this.fps) * 0.1;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
    this.fps = 60;
  }

  summary(): FrameSummary {
    const n = this.count;
    const iv = Float64Array.from(this.interval.subarray(0, n)).sort();
    const wk = Float64Array.from(this.work.subarray(0, n)).sort();
    let stepSum = 0;
    for (let i = 0; i < n; i++) stepSum += this.steps[i];
    const median = percentile(iv, 0.5);
    let hitches = 0;
    for (let i = 0; i < n; i++) if (iv[i] > median * 1.5) hitches++;
    const r2 = (v: number): number => Math.round(v * 100) / 100;
    return {
      frames: n,
      intervalP50: r2(median),
      intervalP95: r2(percentile(iv, 0.95)),
      intervalMax: r2(n ? iv[n - 1] : 0),
      hitches,
      workP50: r2(percentile(wk, 0.5)),
      workP95: r2(percentile(wk, 0.95)),
      workMax: r2(n ? wk[n - 1] : 0),
      stepsMean: n ? r2(stepSum / n) : 0,
    };
  }
}
