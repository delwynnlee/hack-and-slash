/**
 * Guttural voice layer: a band-limited saw with wandering pitch, throat-rattle amplitude modulation
 * ("fry") and breath noise, shaped by parallel formant band-passes. Not speech — beasts, husks and
 * war roars. ADDS into `out` from `at` seconds.
 */
import { Curve, CurveGen, type CurveInput } from '../../dsp/curve';
import { EnvGen, type EnvSpec } from '../../dsp/envelope';
import { softClip } from '../../dsp/buffer';
import { Svf } from '../../dsp/filters';
import { oscSample } from '../../dsp/oscillators';
import type { Noise } from '../../dsp/random';

const TAU = Math.PI * 2;
const SEMI = Math.LN2 / 12;
/** The pitch wander picks a new target every this many samples. */
const WANDER_BLOCK = 48;

/** A formant: [centre Hz, Q, gain]. */
export type Formant = readonly [number, number, number];

/** Vowel-ish formant sets for low, throaty voices. */
export const FORMANTS = {
  /** Open "ah" — roars. */
  ah: [[700, 5, 1], [1150, 6, 0.6], [2500, 8, 0.25]] as readonly Formant[],
  /** Dark "uh" — grunts, gurgles. */
  uh: [[480, 5, 1], [900, 6, 0.55], [2300, 8, 0.2]] as readonly Formant[],
  /** Closed "oo" — moans, beast throat. */
  oo: [[320, 5, 1], [760, 6, 0.4], [2200, 9, 0.12]] as readonly Formant[],
  /** Snarl — bright, nasal. */
  rr: [[560, 4, 1], [1500, 5, 0.7], [2900, 7, 0.35]] as readonly Formant[],
} as const;

export interface GrowlOpts {
  at?: number;
  env: EnvSpec;
  /** Fundamental (Hz): constant or curve. */
  freq: CurveInput;
  gain: number;
  formants: readonly Formant[];
  /** Random pitch wander depth (semitones). */
  jitter?: number;
  /** Throat-rattle AM rate (Hz). */
  fry?: number;
  /** Throat-rattle depth 0..1. */
  fryDepth?: number;
  /** Breath-noise mix 0..1. */
  breath?: number;
  /** Soft-clip drive (> 1 adds snarl). */
  drive?: number;
}

export function addGrowl(out: Float32Array, sr: number, rng: Noise, o: GrowlOpts): void {
  const i0 = Math.max(0, Math.round((o.at ?? 0) * sr));
  const n = Math.min(out.length - i0, EnvGen.length(o.env, sr));
  if (n <= 0) return;
  const env = new EnvGen(o.env, sr);
  const fGen = new CurveGen(new Curve(o.freq), sr);
  const filters: Svf[] = [];
  const fGains: number[] = [];
  for (const [f, q, g] of o.formants) {
    filters.push(new Svf(sr, 'bp', f, q));
    fGains.push(g);
  }
  const jitter = o.jitter ?? 0.6;
  const fryInc = (TAU * (o.fry ?? 0)) / sr;
  const fryDepth = o.fry ? o.fryDepth ?? 0.5 : 0;
  const breath = o.breath ?? 0.15;
  const drive = o.drive ?? 1.4;
  const driveNorm = drive > 1 ? 1 / softClip(drive) : 1;
  const smooth = 1 - Math.exp(-1 / (0.03 * sr));
  const invSr = 1 / sr;
  let wander = 0;
  let wanderTarget = 0;
  let ph = rng.uniform();
  let fryPh = 0;
  for (let i = 0; i < n; i++) {
    if (i % WANDER_BLOCK === 0) wanderTarget = rng.jitter(jitter);
    wander += (wanderTarget - wander) * smooth;
    const f = fGen.next() * (1 + wander * SEMI);
    const dt = f * invSr;
    ph += dt;
    ph -= Math.floor(ph);
    const excite = oscSample('saw', ph, dt) * (1 - breath) + rng.white() * breath;
    let x = 0;
    for (let k = 0; k < filters.length; k++) x += filters[k].process(excite) * fGains[k];
    if (fryDepth > 0) {
      const s = 0.5 + 0.5 * Math.sin(fryPh);
      x *= 1 - fryDepth + fryDepth * s * s * 1.6;
      fryPh += fryInc * (1 + rng.jitter(0.25));
    }
    if (drive > 1) x = softClip(x * drive) * driveNorm;
    out[i0 + i] += x * env.next() * o.gain;
  }
}
