/**
 * Pitched synthesis layers. Each `add*` function ADDS into `out` (sample rate `sr`) from `at` seconds.
 *
 *  - `addTone`: oscillator (sine/saw/square/tri, optional detuned twin) with pitch curve, low-pass
 *    sweep, vibrato, accelerating tremolo and drive — risers, chords, drones, wobbles.
 *  - `addThump`: sine body with an exponential pitch drop — the low "weight" of impacts, drums, booms.
 *  - `addBubbles`: rising resonant bubbles with a low gulp — potion glugs.
 */
import { Curve, CurveGen, type CurveInput } from '../../dsp/curve';
import { EnvGen, type EnvSpec } from '../../dsp/envelope';
import { softClip } from '../../dsp/buffer';
import { Svf } from '../../dsp/filters';
import { oscSample, type Wave } from '../../dsp/oscillators';
import type { Noise } from '../../dsp/random';
import { addNoise } from './noise';

const TAU = Math.PI * 2;
const SWEEP_BLOCK = 16;
/** ln(2)/12: small-signal semitone → frequency-ratio slope. */
const SEMI = Math.LN2 / 12;

export interface ToneOpts {
  at?: number;
  env: EnvSpec;
  /** Frequency (Hz): constant or breakpoint curve. */
  freq: CurveInput;
  gain: number;
  wave?: Wave;
  /** Adds a second voice detuned by this many cents (thickens saws, makes chorus beating). */
  detune?: number;
  /** Low-pass cutoff (Hz): constant or curve. Omit for no filter. */
  lp?: CurveInput;
  q?: number;
  /** Vibrato [rate Hz, depth semitones]. */
  vibrato?: readonly [number, number];
  /** Tremolo rate (Hz): constant or curve (accelerating tremolo reads as rising tension). */
  tremRate?: CurveInput;
  /** Tremolo depth 0..1 (default 0). */
  tremDepth?: number;
  /** Soft-clip drive (> 1 adds grit). */
  drive?: number;
  /** Start phase 0..1 (default 0). */
  phase?: number;
}

export function addTone(out: Float32Array, sr: number, o: ToneOpts): void {
  const i0 = Math.max(0, Math.round((o.at ?? 0) * sr));
  const n = Math.min(out.length - i0, EnvGen.length(o.env, sr));
  if (n <= 0) return;
  const wave = o.wave ?? 'sine';
  const env = new EnvGen(o.env, sr);
  const fGen = new CurveGen(new Curve(o.freq), sr);
  const lpCurve = o.lp !== undefined ? new Curve(o.lp) : null;
  const q = o.q ?? 0.707;
  const svf = lpCurve ? new Svf(sr, 'lp', lpCurve.at(0), q) : null;
  const sweepLp = lpCurve !== null && lpCurve.length > 1;
  const detRatio = o.detune ? Math.pow(2, o.detune / 1200) : 0;
  const vibInc = o.vibrato ? (TAU * o.vibrato[0]) / sr : 0;
  const vibK = o.vibrato ? o.vibrato[1] * SEMI : 0;
  const tremDepth = o.tremDepth ?? 0;
  const tremGen = tremDepth > 0 ? new CurveGen(new Curve(o.tremRate ?? 6), sr) : null;
  const drive = o.drive ?? 1;
  const driveNorm = drive > 1 ? 1 / softClip(drive) : 1;
  const g = o.gain;
  const invSr = 1 / sr;
  let ph = o.phase ?? 0;
  let ph2 = (ph + 0.37) % 1;
  let vibPh = 0;
  let tremPh = 0;
  for (let i = 0; i < n; i++) {
    let f = fGen.next();
    if (vibK !== 0) {
      f *= 1 + vibK * Math.sin(vibPh);
      vibPh += vibInc;
    }
    const dt = f * invSr;
    ph += dt;
    ph -= Math.floor(ph);
    let x = oscSample(wave, ph, dt);
    if (detRatio !== 0) {
      const dt2 = dt * detRatio;
      ph2 += dt2;
      ph2 -= Math.floor(ph2);
      x = 0.5 * (x + oscSample(wave, ph2, dt2));
    }
    if (svf) {
      if (sweepLp && i % SWEEP_BLOCK === 0) svf.set(lpCurve.at(i * invSr), q);
      x = svf.process(x);
    }
    if (drive > 1) x = softClip(x * drive) * driveNorm;
    let a = env.next() * g;
    if (tremGen) {
      a *= 1 - tremDepth * (0.5 + 0.5 * Math.sin(tremPh));
      tremPh += TAU * tremGen.next() * invSr;
    }
    out[i0 + i] += x * a;
  }
}

export interface ThumpOpts {
  at?: number;
  /** Start frequency (Hz). */
  f0: number;
  /** Frequency the drop settles at (Hz). */
  f1: number;
  /** Pitch-drop time constant (seconds). */
  sweep: number;
  /** Amplitude T60 (seconds). */
  t60: number;
  gain: number;
  /** Attack seconds (default 1.5 ms). */
  attack?: number;
  /** Soft-clip drive (> 1 adds harmonics so the thump reads on small phone speakers). */
  drive?: number;
}

export function addThump(out: Float32Array, sr: number, o: ThumpOpts): void {
  const i0 = Math.max(0, Math.round((o.at ?? 0) * sr));
  const env = new EnvGen({ a: o.attack ?? 0.0015, d: o.t60 }, sr);
  const n = Math.min(out.length - i0, EnvGen.length({ a: o.attack ?? 0.0015, d: o.t60 }, sr));
  if (n <= 0) return;
  const k = Math.exp(-1 / (Math.max(1e-4, o.sweep) * sr));
  const drive = o.drive ?? 1;
  const driveNorm = drive > 1 ? 1 / softClip(drive) : 1;
  let diff = o.f0 - o.f1;
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const f = o.f1 + diff;
    diff *= k;
    ph += f / sr;
    ph -= Math.floor(ph);
    let x = Math.sin(TAU * ph);
    if (drive > 1) x = softClip(x * drive) * driveNorm;
    out[i0 + i] += x * env.next() * o.gain;
  }
}

export interface BubbleOpts {
  at?: number;
  /** Onset of each glug (seconds, relative to `at`). */
  times: readonly number[];
  /** Base bubble resonance range (Hz). */
  freq: readonly [number, number];
  gain: number;
}

export function addBubbles(out: Float32Array, sr: number, rng: Noise, o: BubbleOpts): void {
  const at = o.at ?? 0;
  for (const t of o.times) {
    const start = at + t;
    addThump(out, sr, { at: start, f0: 150 * rng.vary(0.1), f1: 95, sweep: 0.03, t60: 0.09, gain: o.gain * 0.7, drive: 1.6 });
    addNoise(out, sr, rng, { at: start, env: { a: 0.004, d: 0.12 }, color: 'brown', filter: 'lp', freq: 420, gain: o.gain * 0.35 });
    const bubbles = rng.int(2, 3);
    let bt = start;
    for (let b = 0; b < bubbles; b++) {
      const f = rng.logRange(o.freq[0], o.freq[1]);
      const life = rng.range(0.045, 0.085);
      addTone(out, sr, {
        at: bt, env: { a: 0.002, d: life }, freq: [0, f, life, f * rng.range(1.5, 2.1)], gain: o.gain * rng.range(0.5, 0.9),
      });
      bt += rng.range(0.012, 0.03);
    }
  }
}
