/**
 * Stream generators for the looping ambience bed, rendered offline in chunks (see loopRender.ts).
 *
 * A generator writes samples for ABSOLUTE indices n (n / sr seconds, negative during pre-roll). All
 * slow modulation is a function of n with a whole number of cycles per loop, so the material is
 * periodic in the loop length; random parts (noise) are made seamless by a cross-fade.
 *
 *  - WindGen (stereo): mid/side pink+brown noise through low-passes whose cutoff wanders with two
 *    slow LFOs, a resonant "howl" band, and gusting amplitude.
 *  - DroneGen (stereo): dark detuned saw pad (root, fifth, octave, minor tenth) through a slowly
 *    breathing low-pass; every oscillator frequency is snapped to whole cycles per loop, so the pad
 *    loops seamlessly without a cross-fade.
 *  - CrackleGen (mono): faint brazier — sparse clustered resonant pops over a low fire roar.
 */
import { Svf } from '../dsp/filters';
import { oscSample } from '../dsp/oscillators';
import { Noise, NoiseSource } from '../dsp/random';

const TAU = Math.PI * 2;
/** LFO-driven coefficients are refreshed every this many samples. */
const CONTROL_BLOCK = 32;

export interface StreamGen {
  readonly channels: number;
  /** Render absolute samples [start, start + count) into out[c][offset …]. */
  fill(out: readonly Float32Array[], offset: number, start: number, count: number): void;
}

export class WindGen implements StreamGen {
  readonly channels = 2;
  private readonly mid: NoiseSource;
  private readonly side: NoiseSource;
  private readonly lpL: Svf;
  private readonly lpR: Svf;
  private readonly howlL: Svf;
  private readonly howlR: Svf;
  private readonly ph: number[];
  private readonly w: number;
  private gust = 1;

  constructor(private readonly sr: number, loopSeconds: number, rng: Noise) {
    this.mid = new NoiseSource(rng, 'pink');
    this.side = new NoiseSource(rng, 'brown');
    this.lpL = new Svf(sr, 'lp', 300, 0.8);
    this.lpR = new Svf(sr, 'lp', 300, 0.8);
    this.howlL = new Svf(sr, 'bp', 400, 5);
    this.howlR = new Svf(sr, 'bp', 420, 5);
    this.ph = [rng.uniform() * TAU, rng.uniform() * TAU, rng.uniform() * TAU, rng.uniform() * TAU];
    this.w = TAU / loopSeconds;
  }

  private control(n: number): void {
    const t = n / this.sr;
    const w = this.w;
    const lfo = 0.6 * Math.sin(2 * w * t + this.ph[0]) + 0.4 * Math.sin(5 * w * t + this.ph[1]);
    const fc = 300 * Math.pow(2, 1.2 * lfo);
    this.lpL.set(fc, 0.8);
    this.lpR.set(fc * 1.06, 0.8);
    const howl = 380 * Math.pow(2, 0.6 * Math.sin(3 * w * t + this.ph[2]));
    this.howlL.set(howl, 5);
    this.howlR.set(howl * 1.09, 5);
    const g = 0.5 + 0.5 * Math.sin(3 * w * t + this.ph[3]);
    this.gust = 0.5 + 0.5 * g * Math.sqrt(g);
  }

  fill(out: readonly Float32Array[], offset: number, start: number, count: number): void {
    const L = out[0], R = out[1];
    for (let k = 0; k < count; k++) {
      const n = start + k;
      if (k === 0 || n % CONTROL_BLOCK === 0) this.control(n);
      const m = this.mid.next();
      const s = this.side.next() * 0.6;
      const l = m + s, r = m - s;
      L[offset + k] = (this.lpL.process(l) + 0.3 * this.howlL.process(l)) * this.gust;
      R[offset + k] = (this.lpR.process(r) + 0.3 * this.howlR.process(r)) * this.gust;
    }
  }
}

/** Drone voices: [frequency ratio to root, detune Hz, pan −1..1, gain]. */
const DRONE_VOICES: readonly (readonly [number, number, number, number])[] = [
  [1, -0.125, -0.5, 1], [1, 0.125, 0.5, 1],
  [1.5, -0.1875, 0.6, 0.55], [1.5, 0.125, -0.6, 0.55],
  [2, -0.0625, -0.3, 0.45], [2, 0.1875, 0.3, 0.45],
  [2.378, 0, 0, 0.22],
];
const DRONE_ROOT = 49;

export class DroneGen implements StreamGen {
  readonly channels = 2;
  private readonly freqs: Float64Array;
  private readonly phases: Float64Array;
  private readonly gl: Float64Array;
  private readonly gr: Float64Array;
  private readonly lpL: Svf;
  private readonly lpR: Svf;
  private readonly w: number;
  private readonly ph: number;
  private breath = 1;

  constructor(private readonly sr: number, loopSeconds: number, rng: Noise) {
    const count = DRONE_VOICES.length;
    this.freqs = new Float64Array(count);
    this.phases = new Float64Array(count);
    this.gl = new Float64Array(count);
    this.gr = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const [ratio, detune, pan, gain] = DRONE_VOICES[i];
      // Whole cycles per loop: the pad is exactly periodic in the loop length.
      this.freqs[i] = Math.max(1, Math.round((DRONE_ROOT * ratio + detune) * loopSeconds)) / loopSeconds;
      this.phases[i] = rng.uniform();
      this.gl[i] = gain * Math.cos(((pan + 1) * Math.PI) / 4);
      this.gr[i] = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    }
    this.lpL = new Svf(sr, 'lp', 320, 1.1);
    this.lpR = new Svf(sr, 'lp', 320, 1.1);
    this.w = TAU / loopSeconds;
    this.ph = rng.uniform() * TAU;
  }

  private control(n: number): void {
    const t = n / this.sr;
    const fc = 320 * Math.pow(2, 0.6 * Math.sin(this.w * t + this.ph));
    this.lpL.set(fc, 1.1);
    this.lpR.set(fc * 1.04, 1.1);
    this.breath = 0.85 + 0.15 * Math.sin(2 * this.w * t + this.ph * 0.5);
  }

  fill(out: readonly Float32Array[], offset: number, start: number, count: number): void {
    const L = out[0], R = out[1];
    const voices = this.freqs.length;
    const invSr = 1 / this.sr;
    for (let k = 0; k < count; k++) {
      const n = start + k;
      if (k === 0 || n % CONTROL_BLOCK === 0) this.control(n);
      let l = 0, r = 0;
      for (let v = 0; v < voices; v++) {
        const dt = this.freqs[v] * invSr;
        let p = this.phases[v] + dt;
        if (p >= 1) p -= 1;
        this.phases[v] = p;
        const x = oscSample('saw', p, dt);
        l += x * this.gl[v];
        r += x * this.gr[v];
      }
      L[offset + k] = this.lpL.process(l) * this.breath;
      R[offset + k] = this.lpR.process(r) * this.breath;
    }
  }
}

interface Pop { active: boolean; left: number; env: number; k: number; svf: Svf }
const MAX_POPS = 8;

export class CrackleGen implements StreamGen {
  readonly channels = 1;
  private readonly pops: Pop[] = [];
  private untilNext = 0;
  private readonly roar: NoiseSource;
  private readonly roarLp: Svf;

  constructor(private readonly sr: number, private readonly rng: Noise, private readonly rate = 7) {
    for (let i = 0; i < MAX_POPS; i++) this.pops.push({ active: false, left: 0, env: 0, k: 0, svf: new Svf(sr, 'bp', 2000, 2) });
    this.roar = new NoiseSource(rng, 'brown');
    this.roarLp = new Svf(sr, 'lp', 180, 0.7);
    this.untilNext = this.gap();
  }

  /** Samples until the next pop: exponential gaps, with a 30 % chance of a quick follow-up (clusters). */
  private gap(): number {
    const rng = this.rng;
    const seconds = rng.chance(0.3) ? rng.range(0.01, 0.045) : -Math.log(1 - rng.uniform() * 0.999) / this.rate;
    return Math.max(1, Math.round(seconds * this.sr));
  }

  private spawn(): void {
    const rng = this.rng;
    for (const p of this.pops) {
      if (p.active) continue;
      const u = rng.uniform();
      p.active = true;
      p.env = 0.12 + 0.88 * u * u * u;
      const t60 = rng.range(0.002, 0.012);
      p.left = Math.ceil(t60 * this.sr);
      p.k = Math.exp(-Math.log(1000) / (t60 * this.sr));
      p.svf.reset();
      p.svf.set(rng.logRange(1200, 5000), rng.range(1.5, 4));
      return;
    }
  }

  fill(out: readonly Float32Array[], offset: number, start: number, count: number): void {
    const O = out[0];
    for (let k = 0; k < count; k++) {
      if (--this.untilNext <= 0) {
        this.spawn();
        this.untilNext = this.gap();
      }
      let x = this.roarLp.process(this.roar.next()) * 0.18;
      for (const p of this.pops) {
        if (!p.active) continue;
        x += p.svf.process(this.rng.white()) * p.env;
        p.env *= p.k;
        if (--p.left <= 0) p.active = false;
      }
      O[offset + k] = x;
    }
  }
}
