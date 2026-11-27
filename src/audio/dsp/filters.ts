/**
 * Filters for offline synthesis (all allocation-free per sample).
 *
 *  - `Svf`: topology-preserving-transform state-variable filter (Simper). Stable under fast cutoff
 *    sweeps, which is what whooshes and risers need. Band-pass output is normalised to unity peak gain
 *    so Q changes bandwidth, not loudness.
 *  - `OnePole`: 6 dB/oct low-pass / high-pass for gentle tone shaping.
 *  - `DcBlocker`: removes offset left by asymmetric distortion before normalisation.
 */

export type FilterMode = 'lp' | 'bp' | 'hp';

export class Svf {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  private readonly m: 0 | 1 | 2;
  private readonly maxFreq: number;

  constructor(private readonly sr: number, mode: FilterMode, freq = 1000, q = 0.707) {
    this.m = mode === 'lp' ? 0 : mode === 'bp' ? 1 : 2;
    this.maxFreq = sr * 0.45;
    this.set(freq, q);
  }

  /** Set cutoff/centre (Hz, clamped to [10, 0.45·sr]) and resonance Q (≥ 0.05). */
  set(freq: number, q: number): void {
    const f = freq < 10 ? 10 : freq > this.maxFreq ? this.maxFreq : freq;
    const g = Math.tan((Math.PI * f) / this.sr);
    const k = 1 / (q > 0.05 ? q : 0.05);
    this.k = k;
    this.a1 = 1 / (1 + g * (g + k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  process(x: number): number {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    if (this.m === 0) return v2;
    if (this.m === 1) return v1 * this.k;
    return x - this.k * v1 - v2;
  }

  reset(): void { this.ic1 = 0; this.ic2 = 0; }
}

export class OnePole {
  private y = 0;
  private a = 1;

  constructor(private readonly sr: number, freq: number) { this.set(freq); }

  set(freq: number): void {
    const f = Math.max(1, Math.min(freq, this.sr * 0.49));
    this.a = 1 - Math.exp((-2 * Math.PI * f) / this.sr);
  }

  lp(x: number): number {
    this.y += this.a * (x - this.y);
    return this.y;
  }

  hp(x: number): number {
    this.y += this.a * (x - this.y);
    return x - this.y;
  }

  reset(): void { this.y = 0; }
}

export class DcBlocker {
  private x1 = 0;
  private y1 = 0;

  constructor(private readonly r = 0.995) {}

  process(x: number): number {
    const y = x - this.x1 + this.r * this.y1;
    this.x1 = x;
    this.y1 = y;
    return y;
  }
}
