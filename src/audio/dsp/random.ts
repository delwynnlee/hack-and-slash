/**
 * Deterministic noise sources for offline synthesis.
 *
 * Every baked sound is rendered from a seed, so the same (sound, variation) pair always produces the
 * same samples: variations are reproducible, testable and stable across builds.
 *
 *  - `Noise`: xorshift32 PRNG with uniform / bipolar / range helpers (cheap enough to call per sample).
 *  - `NoiseSource`: white, pink (Paul Kellet's refined filter) or brown (leaky integrator) noise,
 *    each scaled to roughly the same RMS so layer gains in recipes stay comparable.
 */

export type NoiseColor = 'white' | 'pink' | 'brown';

const TWO_POW_32 = 4294967296;
const TWO_POW_31 = 2147483648;

export class Noise {
  private s: number;

  constructor(seed: number) {
    const s = seed >>> 0;
    this.s = s === 0 ? 0x6d2b79f5 : s;
    // Warm up: small or similar seeds otherwise start with correlated outputs.
    for (let i = 0; i < 4; i++) this.nextU32();
  }

  /** Next raw unsigned 32-bit value (xorshift32). */
  nextU32(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s;
  }

  /** Uniform in [0, 1). */
  uniform(): number { return this.nextU32() / TWO_POW_32; }
  /** Uniform in [-1, 1). */
  white(): number { return this.nextU32() / TWO_POW_31 - 1; }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.uniform(); }
  /** Uniform in [-amount, amount). */
  jitter(amount: number): number { return (this.uniform() * 2 - 1) * amount; }
  /** 1 ± amount: multiplicative variation for times and frequencies. */
  vary(amount: number): number { return 1 + (this.uniform() * 2 - 1) * amount; }
  /** Integer in [lo, hi] inclusive. */
  int(lo: number, hi: number): number { return lo + Math.floor(this.uniform() * (hi - lo + 1)); }
  chance(p: number): boolean { return this.uniform() < p; }
  /** Log-uniform in [lo, hi] (both > 0): natural spread for frequencies. */
  logRange(lo: number, hi: number): number { return lo * Math.pow(hi / lo, this.uniform()); }
}

/** Output gain per colour so that white, pink and brown all sit near the same RMS (~0.5). */
const WHITE_GAIN = 0.87;
const PINK_GAIN = 0.276;
const BROWN_GAIN = 8.54;

/** Coloured noise generator drawing from a shared `Noise` stream. */
export class NoiseSource {
  private b0 = 0; private b1 = 0; private b2 = 0; private b3 = 0; private b4 = 0; private b5 = 0; private b6 = 0;
  private brown = 0;
  private readonly kind: 0 | 1 | 2;

  constructor(private readonly rng: Noise, color: NoiseColor = 'white') {
    this.kind = color === 'white' ? 0 : color === 'pink' ? 1 : 2;
  }

  next(): number {
    const w = this.rng.white();
    if (this.kind === 0) return w * WHITE_GAIN;
    if (this.kind === 2) {
      this.brown = (this.brown + 0.02 * w) / 1.02;
      return this.brown * BROWN_GAIN;
    }
    this.b0 = 0.99886 * this.b0 + w * 0.0555179;
    this.b1 = 0.99332 * this.b1 + w * 0.0750759;
    this.b2 = 0.969 * this.b2 + w * 0.153852;
    this.b3 = 0.8665 * this.b3 + w * 0.3104856;
    this.b4 = 0.55 * this.b4 + w * 0.5329522;
    this.b5 = -0.7616 * this.b5 - w * 0.016898;
    const pink = this.b0 + this.b1 + this.b2 + this.b3 + this.b4 + this.b5 + this.b6 + w * 0.5362;
    this.b6 = w * 0.115926;
    return pink * PINK_GAIN;
  }
}
