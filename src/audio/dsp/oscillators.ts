/**
 * Oscillator primitives for offline synthesis.
 *
 *  - `oscSample`: band-limited (polyBLEP) saw / square, plus sine and triangle, from a phase in [0, 1).
 *  - `Resonator`: exactly damped sine via a two-pole recursion (one multiply-add per sample). Sums of
 *    resonators are the modal synthesis behind metal clangs, bells and crit rings.
 */

export type Wave = 'sine' | 'saw' | 'square' | 'tri';

const TAU = Math.PI * 2;
const LN_1000 = Math.log(1000);

/** polyBLEP residual for a discontinuity at phase 0 (t = phase in [0,1), dt = phase increment). */
export function polyBlep(t: number, dt: number): number {
  if (dt <= 0) return 0;
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** One sample of `wave` at `phase` ∈ [0, 1) with per-sample phase increment `dt`. Output in [-1, 1]. */
export function oscSample(wave: Wave, phase: number, dt: number): number {
  switch (wave) {
    case 'sine': return Math.sin(TAU * phase);
    case 'saw': return 2 * phase - 1 - polyBlep(phase, dt);
    case 'square': {
      let v = phase < 0.5 ? 1 : -1;
      v += polyBlep(phase, dt);
      let p2 = phase + 0.5;
      if (p2 >= 1) p2 -= 1;
      v -= polyBlep(p2, dt);
      return v;
    }
    case 'tri': return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
  }
}

/** Damped sine y[n] = amp · r^n · sin(ωn), with r chosen so the ring falls 60 dB in `t60` seconds. */
export class Resonator {
  private y1: number;
  private y2 = 0;
  private readonly c: number;
  private readonly r2: number;
  readonly silent: boolean;

  constructor(freq: number, t60: number, amp: number, sr: number) {
    const w = (TAU * freq) / sr;
    this.silent = !(freq > 0 && freq < sr * 0.48 && t60 > 0 && amp !== 0);
    const r = this.silent ? 0 : Math.exp(-LN_1000 / (t60 * sr));
    this.c = 2 * r * Math.cos(w);
    this.r2 = r * r;
    // State holds y[0] = 0 and y[-1] = −amp·sin(ω)/r, so the recursion yields y[1] = amp·r·sin(ω).
    this.y1 = 0;
    this.y2 = this.silent ? 0 : (-amp * Math.sin(w)) / r;
  }

  next(): number {
    const y = this.y1;
    const nextY = this.c * this.y1 - this.r2 * this.y2;
    this.y2 = this.y1;
    this.y1 = nextY;
    return y;
  }
}
