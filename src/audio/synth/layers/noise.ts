/**
 * Noise-based synthesis layers. Each `add*` function ADDS into `out` (sample rate `sr`), starting at
 * `at` seconds, and stops at the end of its envelope or of the buffer.
 *
 *  - `addNoise`: coloured noise through a swept state-variable filter — whooshes, air, rumble,
 *    flesh squelch, fire roar, risers.
 *  - `addCrack`: a 1–30 ms high-passed noise transient — the "snap" on top of impacts.
 *  - `addGrains`: a Poisson cloud of tiny resonant noise clicks — bone crunch, gore, rubble, crackle.
 */
import { Curve, type CurveInput } from '../../dsp/curve';
import { EnvGen, type EnvSpec } from '../../dsp/envelope';
import { OnePole, Svf, type FilterMode } from '../../dsp/filters';
import { Noise, NoiseSource, type NoiseColor } from '../../dsp/random';

/** Filter coefficients are recomputed every this many samples during sweeps. */
const SWEEP_BLOCK = 16;

export interface NoiseOpts {
  at?: number;
  env: EnvSpec;
  gain: number;
  color?: NoiseColor;
  filter?: FilterMode;
  /** Cutoff / centre frequency (Hz): constant or breakpoint curve relative to the layer start. */
  freq?: CurveInput;
  q?: number;
  /** Extra 6 dB/oct high-pass (Hz). */
  lowCut?: number;
  /** Extra 6 dB/oct low-pass (Hz). */
  highCut?: number;
}

export function addNoise(out: Float32Array, sr: number, rng: Noise, o: NoiseOpts): void {
  const i0 = Math.max(0, Math.round((o.at ?? 0) * sr));
  const n = Math.min(out.length - i0, EnvGen.length(o.env, sr));
  if (n <= 0) return;
  const env = new EnvGen(o.env, sr);
  const src = new NoiseSource(rng, o.color ?? 'white');
  const curve = new Curve(o.freq ?? 1000);
  const q = o.q ?? 0.707;
  const svf = o.filter ? new Svf(sr, o.filter, curve.at(0), q) : null;
  const sweeping = svf !== null && curve.length > 1;
  const lc = o.lowCut ? new OnePole(sr, o.lowCut) : null;
  const hc = o.highCut ? new OnePole(sr, o.highCut) : null;
  const g = o.gain;
  const invSr = 1 / sr;
  for (let i = 0; i < n; i++) {
    if (sweeping && i % SWEEP_BLOCK === 0) svf.set(curve.at(i * invSr), q);
    let x = src.next();
    if (svf) x = svf.process(x);
    if (lc) x = lc.hp(x);
    if (hc) x = hc.lp(x);
    out[i0 + i] += x * env.next() * g;
  }
}

export interface CrackOpts {
  at?: number;
  /** T60 of the transient (seconds, typically 0.005–0.04). */
  dur: number;
  /** High-pass corner (Hz). */
  hp: number;
  gain: number;
}

export function addCrack(out: Float32Array, sr: number, rng: Noise, o: CrackOpts): void {
  addNoise(out, sr, rng, { at: o.at, env: { a: 0.0004, d: o.dur }, filter: 'hp', freq: o.hp, q: 0.6, gain: o.gain });
}

export interface GrainOpts {
  at?: number;
  /** Length of the cloud (seconds). */
  dur: number;
  /** Grains per second: constant or [start, end] (linear over the cloud). */
  rate: number | readonly [number, number];
  /** Grain ring time (T60) range, seconds. */
  grain: readonly [number, number];
  /** Grain resonance frequency range (Hz, log-uniform). */
  freq: readonly [number, number];
  q: number;
  gain: number;
  /** Level multiplier reached at the end of the cloud (default 1: constant). */
  fadeTo?: number;
  /** Relative pitch drift of the frequency range over the cloud (e.g. 0.6: ends 40 % lower). */
  pitchTo?: number;
}

export function addGrains(out: Float32Array, sr: number, rng: Noise, o: GrainOpts): void {
  const start = o.at ?? 0;
  const r0 = typeof o.rate === 'number' ? o.rate : o.rate[0];
  const r1 = typeof o.rate === 'number' ? o.rate : o.rate[1];
  const fadeTo = o.fadeTo ?? 1;
  const pitchTo = o.pitchTo ?? 1;
  // Grains render one after another, so one filter (reset per grain) serves the whole cloud.
  const svf = new Svf(sr, 'bp', 1000, o.q);
  let t = 0;
  for (;;) {
    const u = t / o.dur;
    const rate = Math.max(1e-3, r0 + (r1 - r0) * u);
    t += -Math.log(1 - rng.uniform() * 0.999999) / rate;
    if (t >= o.dur) break;
    const p = t / o.dur;
    const level = o.gain * (1 + (fadeTo - 1) * p) * (0.35 + 0.65 * rng.uniform());
    const pitch = 1 + (pitchTo - 1) * p;
    const f = rng.logRange(o.freq[0], o.freq[1]) * pitch;
    const t60 = rng.range(o.grain[0], o.grain[1]);
    renderGrain(out, sr, rng, svf, Math.round((start + t) * sr), f, o.q, t60, level);
  }
}

function renderGrain(out: Float32Array, sr: number, rng: Noise, svf: Svf, i0: number, freq: number, q: number, t60: number, level: number): void {
  if (i0 >= out.length || i0 < 0) return;
  svf.reset();
  svf.set(freq, q);
  const n = Math.min(out.length - i0, Math.ceil(t60 * sr));
  const k = Math.exp(-Math.log(1000) / (t60 * sr));
  let env = level;
  for (let i = 0; i < n; i++) {
    out[i0 + i] += svf.process(rng.white()) * env;
    env *= k;
  }
}
