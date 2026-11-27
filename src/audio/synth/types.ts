/**
 * Sound-bank definitions: every playable sound is a procedural recipe plus mixing metadata.
 *
 * Recipes render into a zeroed mono Float32Array at the definition's sample rate. Afterwards the
 * renderer (render.ts) loudness-normalises the result and applies `level`, so recipes only care about
 * the relative balance of their own layers.
 *
 * Long recipes are generator functions that `yield` between expensive layers: the browser bake
 * scheduler resumes them in later time slices, so no single slice blocks a frame for long.
 */
import type { SfxId } from '../../sim/types';
import type { Noise } from '../dsp/random';

/**
 * Internal sounds the simulation never names: layers added on top of combat hits, and cues keyed off
 * other FxEvents (the Riposte ring).
 */
export type LayerId = 'layer_heavy' | 'layer_crit' | 'cue_riposte';
export type BankId = SfxId | LayerId;

/** Bake sample rates: low/dark sounds use fewer samples (memory and bake time on iPhone). */
export const RATE_LO = 16000;
export const RATE_MID = 24000;
export const RATE_HI = 32000;

/** Voice priorities for the global voice limiter (higher survives). */
export const PRIORITY = { detail: 0, normal: 1, cue: 2, critical: 3 } as const;
export type Priority = (typeof PRIORITY)[keyof typeof PRIORITY];

/** Renders one variation; may return an iterator that renders the rest each time it is advanced. */
export type Recipe = (out: Float32Array, sr: number, rng: Noise, variation: number) => Iterator<unknown> | void;

export interface SoundDef {
  /** Number of baked variations (2–4 for frequently repeated sounds). */
  variations: number;
  /** Rendered length in seconds (tails are faded out at the end). */
  duration: number;
  /** Bake sample rate (Hz). */
  rate: number;
  /** Mix level in dB applied after loudness normalisation (≤ 0). */
  level: number;
  /** Maximum simultaneous voices of this sound. */
  maxVoices: number;
  priority: Priority;
  /** Per-play random pitch offset, ± semitones. */
  pitchJitter: number;
  /** Per-play random volume offset, ± dB. */
  volumeJitter: number;
  /** Positioned sounds are panned and attenuated relative to the listener; others play centred. */
  spatial: boolean;
  render: Recipe;
}

/** Defaults for the common case; recipes override what they need. */
export function sound(render: Recipe, opts: Partial<Omit<SoundDef, 'render'>> & Pick<SoundDef, 'duration'>): SoundDef {
  return {
    variations: 1,
    rate: RATE_MID,
    level: -6,
    maxVoices: 4,
    priority: PRIORITY.normal,
    pitchJitter: 0.6,
    volumeJitter: 1.2,
    spatial: true,
    ...opts,
    render,
  };
}
