/**
 * Modal synthesis: a struck object is a sum of exponentially decaying sine partials (`Resonator`s)
 * plus a short strike transient. Partial tables give each material its character:
 *  - BELL: church-bell partials (hum, prime, tierce, quint, nominal…) — tolls and wave cues;
 *  - PLATE: inharmonic plate modes — shield clangs and armour;
 *  - RING: bright, nearly harmonic with a beating twin — the crit "ring";
 *  - KNOCK: short woody/bony modes — bone hits and UI clicks.
 * ADDS into `out` from `at` seconds.
 */
import { Resonator } from '../../dsp/oscillators';
import type { Noise } from '../../dsp/random';
import { addNoise } from './noise';

/** One partial: [frequency ratio, T60 seconds, amplitude]. */
export type ModalPartial = readonly [number, number, number];

export const BELL: readonly ModalPartial[] = [
  [0.5, 7.0, 0.55], [1.0, 5.0, 0.8], [1.183, 4.0, 0.5], [1.506, 3.0, 0.25], [2.0, 2.6, 0.6],
  [2.514, 1.7, 0.25], [2.662, 1.5, 0.2], [3.011, 1.1, 0.18], [4.166, 0.7, 0.12], [5.433, 0.45, 0.08],
];

export const PLATE: readonly ModalPartial[] = [
  [1.0, 0.6, 1.0], [1.594, 0.5, 0.75], [2.136, 0.42, 0.6], [2.296, 0.38, 0.5], [2.653, 0.3, 0.45],
  [2.918, 0.26, 0.35], [3.156, 0.22, 0.3], [3.5, 0.18, 0.25], [4.06, 0.14, 0.2], [5.12, 0.1, 0.15],
];

export const RING: readonly ModalPartial[] = [
  [1.0, 1.0, 1.0], [1.0045, 0.95, 0.7], [2.0, 0.7, 0.45], [2.76, 0.45, 0.3], [3.01, 0.4, 0.25], [4.24, 0.25, 0.12],
];

export const KNOCK: readonly ModalPartial[] = [
  [1.0, 0.07, 1.0], [2.31, 0.045, 0.55], [3.93, 0.03, 0.35], [5.4, 0.02, 0.2],
];

export interface ModalOpts {
  at?: number;
  /** Fundamental (Hz); partial ratios multiply it. */
  freq: number;
  partials: readonly ModalPartial[];
  gain: number;
  /** Multiplies every partial's T60. */
  decayScale?: number;
  /** Distance/darkness: partials above this frequency are attenuated ~6 dB/oct. */
  darken?: number;
  /** Strike-transient level relative to `gain` (default 0.4). */
  strike?: number;
  /** Strike band centre (Hz, default 3 × freq). */
  strikeFreq?: number;
}

export function addModal(out: Float32Array, sr: number, rng: Noise, o: ModalOpts): void {
  const i0 = Math.max(0, Math.round((o.at ?? 0) * sr));
  if (i0 >= out.length) return;
  const scale = o.decayScale ?? 1;
  for (const [ratio, t60, amp] of o.partials) {
    const f = o.freq * ratio;
    const dark = o.darken ? 1 / Math.sqrt(1 + (f / o.darken) * (f / o.darken)) : 1;
    // Slight random detune per strike keeps repeated clangs from sounding identical.
    const res = new Resonator(f * (1 + rng.jitter(0.004)), t60 * scale, amp * dark * o.gain, sr);
    if (res.silent) continue;
    const n = Math.min(out.length - i0, Math.ceil(t60 * scale * sr));
    for (let i = 0; i < n; i++) out[i0 + i] += res.next();
  }
  const strike = o.strike ?? 0.4;
  if (strike > 0) {
    addNoise(out, sr, rng, {
      at: o.at, env: { a: 0.0003, d: 0.025 }, filter: 'bp', freq: o.strikeFreq ?? o.freq * 3, q: 1.2, gain: o.gain * strike,
    });
  }
}
