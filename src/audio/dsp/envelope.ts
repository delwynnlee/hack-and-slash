/**
 * Amplitude envelopes for offline synthesis.
 *
 * An envelope is attack → hold → decay:
 *  - attack: smoothstep rise 0 → 1 over `a` seconds (no click, no transcendental per sample);
 *  - hold: 1 for `h` seconds;
 *  - decay over `d` seconds, shaped 'exp' (d = T60, the time to fall 60 dB — natural for strikes and
 *    rings), 'smooth' (smoothstep fall to exactly 0 — swells and whooshes) or 'linear'.
 *
 * `envValue` is the scalar reference; `EnvGen` produces the same curve incrementally (one multiply per
 * sample in the exponential stage) for the render loops.
 */

export type DecayShape = 'exp' | 'smooth' | 'linear';

export interface EnvSpec {
  /** Attack seconds. */
  a: number;
  /** Hold seconds at full level (default 0). */
  h?: number;
  /** Decay seconds: T60 for 'exp', total fall time for 'smooth' / 'linear'. */
  d: number;
  /** Decay shape (default 'exp'). */
  shape?: DecayShape;
}

const LN_1000 = Math.log(1000);

/** Cubic smoothstep on [0, 1], clamped outside. */
export function smoothstep01(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return u * u * (3 - 2 * u);
}

/** Seconds until the envelope is silent (exp: at −60 dB). */
export function envDuration(env: EnvSpec): number {
  return Math.max(0, env.a) + Math.max(0, env.h ?? 0) + Math.max(0, env.d);
}

/** Envelope level at time `t` seconds after its start. */
export function envValue(env: EnvSpec, t: number): number {
  if (t < 0) return 0;
  const a = Math.max(0, env.a);
  if (t < a) return smoothstep01(t / a);
  const td = t - a - Math.max(0, env.h ?? 0);
  if (td <= 0) return 1;
  const d = Math.max(1e-6, env.d);
  switch (env.shape ?? 'exp') {
    case 'exp': return Math.exp((-LN_1000 * td) / d);
    case 'smooth': return 1 - smoothstep01(td / d);
    case 'linear': return td >= d ? 0 : 1 - td / d;
  }
}

/** Incremental envelope generator: `next()` returns the level for sample 0, 1, 2… */
export class EnvGen {
  private n = 0;
  private readonly attackEnd: number;
  private readonly invAttack: number;
  private readonly holdEnd: number;
  private readonly invDecay: number;
  private readonly shape: DecayShape;
  private readonly expStep: number;
  private expLevel = -1;

  constructor(env: EnvSpec, private readonly sr: number) {
    const a = Math.max(0, env.a);
    const h = Math.max(0, env.h ?? 0);
    const d = Math.max(1e-6, env.d);
    this.attackEnd = a * sr;
    this.invAttack = a > 0 ? 1 / (a * sr) : 0;
    this.holdEnd = (a + h) * sr;
    this.invDecay = 1 / (d * sr);
    this.shape = env.shape ?? 'exp';
    this.expStep = Math.exp(-LN_1000 / (d * sr));
  }

  next(): number {
    const n = this.n++;
    if (n < this.attackEnd) return smoothstep01(n * this.invAttack);
    if (n <= this.holdEnd) return 1;
    const k = n - this.holdEnd;
    if (this.shape === 'exp') {
      if (this.expLevel < 0) this.expLevel = Math.exp(-LN_1000 * k * this.invDecay);
      const v = this.expLevel;
      this.expLevel *= this.expStep;
      return v;
    }
    const u = k * this.invDecay;
    if (this.shape === 'smooth') return 1 - smoothstep01(u);
    return u >= 1 ? 0 : 1 - u;
  }

  /** Samples needed to reach silence at this generator's sample rate. */
  static length(env: EnvSpec, sr: number): number {
    return Math.ceil(envDuration(env) * sr);
  }
}
