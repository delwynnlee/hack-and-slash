/**
 * Recipes: musical cues and UI — the ominous wave-start toll, the resolved wave-clear chord, the low
 * dissonant defeat swell, and muted stone/wood clicks for menus. All play centred (non-spatial).
 */
import { addNoise } from '../layers/noise';
import { addModal, BELL, KNOCK, RING } from '../layers/modal';
import { addThump, addTone } from '../layers/tonal';
import { PRIORITY, RATE_HI, RATE_LO, RATE_MID, sound, type Recipe, type SoundDef } from '../types';

const waveStart: Recipe = function* (out, sr, rng) {
  addNoise(out, sr, rng, { env: { a: 0.35, d: 0.15, shape: 'smooth' }, color: 'brown', filter: 'lp', freq: [0, 80, 0.35, 400], gain: 0.5 });
  addModal(out, sr, rng, { at: 0.32, freq: 110, partials: BELL, gain: 0.9, strike: 0.5, strikeFreq: 600, darken: 1800, decayScale: 0.6 });
  yield;
  addThump(out, sr, { at: 0.32, f0: 60, f1: 30, sweep: 0.2, t60: 2, gain: 0.8, drive: 1.6 });
  addModal(out, sr, rng, { at: 1.55, freq: 110, partials: BELL, gain: 0.3, strike: 0.2, darken: 900, decayScale: 0.4 });
  yield;
  addTone(out, sr, { at: 0.3, env: { a: 0.4, h: 0.6, d: 2.0, shape: 'smooth' }, wave: 'saw', detune: 12, freq: 55, lp: 180, gain: 0.2 });
};

/** D3 G3 A3 (suspended) resolving to D3 F#3 A3 D4 under a high chime. */
const SUS = [146.83, 196.0, 220.0];
const RESOLVED = [146.83, 185.0, 220.0, 293.66];

const waveClear: Recipe = function* (out, sr, rng) {
  for (const f of SUS) {
    addTone(out, sr, { env: { a: 0.08, h: 0.3, d: 0.25, shape: 'smooth' }, wave: 'saw', detune: 10, freq: f, lp: 700, q: 0.8, gain: 0.2 });
  }
  for (const f of RESOLVED) {
    yield;
    addTone(out, sr, {
      at: 0.45, env: { a: 0.12, h: 0.8, d: 1.7, shape: 'smooth' }, wave: 'saw', detune: 10, freq: f, lp: [0, 1400, 2.6, 450], q: 0.8, gain: 0.2,
    });
  }
  yield;
  addTone(out, sr, { at: 0.45, env: { a: 0.1, h: 0.6, d: 1.8, shape: 'smooth' }, freq: 73.42, gain: 0.35 });
  addModal(out, sr, rng, { at: 0.5, freq: 587.33, partials: RING, gain: 0.3, decayScale: 2, strike: 0.15 });
};

/** A1, Bb1, Eb2, A2: minor second and tritone clusters, sinking slowly. */
const DEFEAT_CLUSTER: readonly (readonly [number, number])[] = [[55, 0.4], [58.27, 0.32], [77.78, 0.3], [110, 0.18]];

const defeat: Recipe = function* (out, sr, rng) {
  addThump(out, sr, { f0: 70, f1: 28, sweep: 0.25, t60: 2.2, gain: 0.45, drive: 1.6 });
  const env = { a: 2.0, h: 0.4, d: 2.0, shape: 'smooth' } as const;
  for (const [f, g] of DEFEAT_CLUSTER) {
    yield;
    addTone(out, sr, { env, wave: 'saw', detune: 14, freq: [0, f, 4.5, f * 0.94], lp: [0, 150, 2.0, 900, 4.5, 120], q: 1.5, gain: g });
  }
  yield;
  addNoise(out, sr, rng, { env: { a: 2.0, d: 2.4, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 200, 2.0, 1200, 4.5, 150], q: 0.8, gain: 0.3 });
  addModal(out, sr, rng, { at: 2.1, freq: 73.42, partials: BELL, gain: 0.35, darken: 700, decayScale: 0.5, strike: 0.2 });
};

const uiClick: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 1150 * rng.vary(0.05), partials: KNOCK, gain: 0.8, decayScale: 0.5, strike: 0.3, strikeFreq: 4000 });
  addNoise(out, sr, rng, { env: { a: 0.0003, d: 0.004 }, filter: 'hp', freq: 3000, gain: 0.3 });
};

const uiBack: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 1000, partials: KNOCK, gain: 0.7, decayScale: 0.5, strike: 0.3 });
  addModal(out, sr, rng, { at: 0.07, freq: 700, partials: KNOCK, gain: 0.6, decayScale: 0.6, strike: 0.3 });
};

const uiOpen: Recipe = (out, sr, rng) => {
  addNoise(out, sr, rng, { env: { a: 0.12, d: 0.18, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 500, 0.12, 2400, 0.3, 1200], q: 1, gain: 0.5 });
  addModal(out, sr, rng, { at: 0.1, freq: 520, partials: KNOCK, gain: 0.5, decayScale: 1.5, strike: 0.2 });
  addModal(out, sr, rng, { at: 0.12, freq: 1046.5, partials: RING, gain: 0.12, decayScale: 0.35, strike: 0 });
};

const cue = { maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0, volumeJitter: 0, spatial: false } as const;
const ui = { maxVoices: 2, priority: PRIORITY.critical, pitchJitter: 0.3, volumeJitter: 0.5, spatial: false, rate: RATE_HI } as const;

export const CUE_SOUNDS = {
  wave_start: sound(waveStart, { ...cue, duration: 3.6, level: -2, rate: RATE_LO }),
  wave_clear: sound(waveClear, { ...cue, duration: 3.2, level: -3, rate: RATE_MID }),
  defeat: sound(defeat, { ...cue, duration: 4.6, level: -2, rate: RATE_LO }),
  ui_click: sound(uiClick, { ...ui, duration: 0.08, variations: 2, level: -12 }),
  ui_back: sound(uiBack, { ...ui, duration: 0.18, level: -12 }),
  ui_open: sound(uiOpen, { ...ui, duration: 0.4, level: -10 }),
} satisfies Record<string, SoundDef>;
