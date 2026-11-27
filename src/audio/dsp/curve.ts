/**
 * Breakpoint curves for pitch and filter sweeps.
 *
 * A curve is a flat list `[t0, v0, t1, v1, …]` (seconds relative to the layer start, values in Hz or
 * any positive unit) or a single constant number. Values are held before the first and after the last
 * point. 'exp' mode interpolates in the log domain (musical/perceptual sweeps; values must be > 0),
 * 'lin' interpolates linearly.
 *
 * `Curve.at` is the scalar reference (used every few samples for filter cutoffs); `CurveGen` steps the
 * same curve one sample at a time with a single multiply/add per sample (oscillator frequencies).
 */

export type CurveInput = number | readonly number[];
export type CurveMode = 'exp' | 'lin';

const MIN_EXP_VALUE = 1e-6;

export class Curve {
  readonly times: Float64Array;
  readonly values: Float64Array;
  readonly exp: boolean;

  constructor(input: CurveInput, mode: CurveMode = 'exp') {
    this.exp = mode === 'exp';
    if (typeof input === 'number') {
      this.times = Float64Array.of(0);
      this.values = Float64Array.of(this.sanitize(input));
      return;
    }
    if (input.length < 2 || input.length % 2 !== 0) throw new Error('Curve needs [t, v] pairs');
    const count = input.length / 2;
    this.times = new Float64Array(count);
    this.values = new Float64Array(count);
    let prevT = -Infinity;
    for (let i = 0; i < count; i++) {
      const t = input[i * 2];
      if (!(t >= prevT)) throw new Error('Curve times must be non-decreasing');
      prevT = t;
      this.times[i] = t;
      this.values[i] = this.sanitize(input[i * 2 + 1]);
    }
  }

  private sanitize(v: number): number {
    return this.exp ? Math.max(MIN_EXP_VALUE, v) : v;
  }

  get length(): number { return this.times.length; }

  /** Value at time `t` seconds. */
  at(t: number): number {
    const ts = this.times, vs = this.values, n = ts.length;
    if (n === 1 || t <= ts[0]) return vs[0];
    if (t >= ts[n - 1]) return vs[n - 1];
    let i = 1;
    while (ts[i] < t) i++;
    const t0 = ts[i - 1], t1 = ts[i];
    const u = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
    const v0 = vs[i - 1], v1 = vs[i];
    return this.exp ? v0 * Math.pow(v1 / v0, u) : v0 + (v1 - v0) * u;
  }
}

/** Steps a `Curve` sample by sample. Re-anchors exactly at every breakpoint, so drift never accumulates. */
export class CurveGen {
  private n = 0;
  private value: number;
  private step: number;
  private segEnd = 0;
  private seg = -1;

  constructor(private readonly curve: Curve, private readonly sr: number) {
    this.value = curve.values[0];
    this.step = curve.exp ? 1 : 0;
  }

  next(): number {
    const n = this.n++;
    if (n >= this.segEnd) this.enter(n);
    const v = this.value;
    if (this.curve.exp) this.value *= this.step;
    else this.value += this.step;
    return v;
  }

  private enter(n: number): void {
    const { times, values, exp } = this.curve;
    const count = times.length;
    const t = n / this.sr;
    while (this.seg + 1 < count && times[this.seg + 1] * this.sr <= n) this.seg++;
    this.value = this.curve.at(t);
    if (this.seg < 0) {
      // Before the first breakpoint: hold the first value.
      this.step = exp ? 1 : 0;
      this.segEnd = Math.ceil(times[0] * this.sr);
      if (this.segEnd <= n) this.segEnd = n + 1;
      return;
    }
    if (this.seg >= count - 1) {
      this.step = exp ? 1 : 0;
      this.segEnd = Infinity;
      return;
    }
    const t1 = times[this.seg + 1];
    const v1 = values[this.seg + 1];
    const remaining = Math.max(1, t1 * this.sr - n);
    this.step = exp ? Math.pow(v1 / this.value, 1 / remaining) : (v1 - this.value) / remaining;
    this.segEnd = Math.max(n + 1, Math.ceil(t1 * this.sr));
  }
}
