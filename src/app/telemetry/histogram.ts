/**
 * Fixed-bin histogram for run telemetry (pure; unit-tested in tests/telemetry.test.ts).
 *
 * Two linear ranges plus an overflow bin: `fineStep` wide bins up to `fineMax`, then `coarseStep`
 * wide bins up to `coarseMax`, then one bin for everything above. add() never allocates, so a frame
 * can be recorded every rendered frame for hours; histograms of different windows merge by summing
 * counts (per-minute buckets → "first 5 minutes").
 *
 * Percentiles use the nearest-rank method and report the middle of the bin holding that rank
 * (the lower edge for `discrete` histograms of integers), clamped to the exact min / max seen. With
 * the frame-time layout (0.25 ms bins to 50 ms) a p50 is within ±0.125 ms of the true value.
 */
export class Histogram {
  readonly counts: Uint32Array;
  /** Number of values added. */
  count = 0;
  sum = 0;
  min = Number.POSITIVE_INFINITY;
  max = 0;
  private readonly fineBins: number;
  private readonly coarseBins: number;

  constructor(
    readonly fineStep: number,
    readonly fineMax: number,
    readonly coarseStep: number,
    readonly coarseMax: number,
    /** Integer data: percentiles report bin lower edges. */
    readonly discrete = false,
  ) {
    this.fineBins = Math.max(1, Math.round(fineMax / fineStep));
    this.coarseBins = Math.max(0, Math.round((coarseMax - fineMax) / coarseStep));
    this.counts = new Uint32Array(this.fineBins + this.coarseBins + 1);
  }

  /** Total number of bins (including the overflow bin). */
  get bins(): number { return this.counts.length; }

  binOf(v: number): number {
    if (!(v > 0)) return 0;
    if (v < this.fineMax) return Math.min(this.fineBins - 1, Math.floor(v / this.fineStep));
    if (v < this.coarseMax) return this.fineBins + Math.min(this.coarseBins - 1, Math.floor((v - this.fineMax) / this.coarseStep));
    return this.counts.length - 1;
  }

  /** Lower edge of bin `i`. */
  binLow(i: number): number {
    if (i < this.fineBins) return i * this.fineStep;
    if (i < this.fineBins + this.coarseBins) return this.fineMax + (i - this.fineBins) * this.coarseStep;
    return this.coarseMax;
  }

  private binWidth(i: number): number {
    return i < this.fineBins ? this.fineStep : this.coarseStep;
  }

  add(v: number): void {
    if (!Number.isFinite(v)) return;
    if (v < 0) v = 0;
    this.counts[this.binOf(v)]++;
    this.count++;
    this.sum += v;
    if (v < this.min) this.min = v;
    if (v > this.max) this.max = v;
  }

  /** Add every value of `other` (same layout). */
  merge(other: Histogram): void {
    if (other.counts.length !== this.counts.length) throw new Error('Histogram.merge: layouts differ');
    if (other.count === 0) return;
    for (let i = 0; i < this.counts.length; i++) this.counts[i] += other.counts[i];
    this.count += other.count;
    this.sum += other.sum;
    if (other.min < this.min) this.min = other.min;
    if (other.max > this.max) this.max = other.max;
  }

  clear(): void {
    this.counts.fill(0);
    this.count = 0;
    this.sum = 0;
    this.min = Number.POSITIVE_INFINITY;
    this.max = 0;
  }

  /** Number of values strictly above `v` (resolution: bins; exact when `v` is a bin edge). */
  countAbove(v: number): number {
    let n = 0;
    for (let i = this.binOf(v) + 1; i < this.counts.length; i++) n += this.counts[i];
    return n;
  }

  /** Nearest-rank percentile (p in [0, 1]); 0 when empty. */
  percentile(p: number): number {
    if (this.count === 0) return 0;
    if (p >= 1) return this.max;
    const rank = Math.max(1, Math.ceil(p * this.count));
    let acc = 0;
    const last = this.counts.length - 1;
    for (let i = 0; i < this.counts.length; i++) {
      acc += this.counts[i];
      if (acc < rank) continue;
      if (i === last) return this.max;
      const v = this.discrete ? this.binLow(i) : this.binLow(i) + this.binWidth(i) / 2;
      return v < this.min ? this.min : v > this.max ? this.max : v;
    }
    return this.max;
  }

  get mean(): number { return this.count > 0 ? this.sum / this.count : 0; }
}

/** Frame intervals (ms): 0.25 ms bins to 50 ms, 10 ms bins to 1 s (stalls beyond report the exact max). */
export const frameHistogram = (): Histogram => new Histogram(0.25, 50, 10, 1000);
/** Simulation time per frame (ms): 0.02 ms bins to 4 ms, 0.5 ms bins to 50 ms. */
export const simHistogram = (): Histogram => new Histogram(0.02, 4, 0.5, 50);
/** WebGL draw calls per frame: exact to 256, then 16-wide bins to 2048. */
export const drawHistogram = (): Histogram => new Histogram(1, 256, 16, 2048, true);
