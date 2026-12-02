/** The Vigil's bronze toll, rekindling armour, choir and igniting ember lane. */
import { addModal, BELL, PLATE } from '../layers/modal';
import { addGrains, addNoise } from '../layers/noise';
import { addThump, addTone } from '../layers/tonal';
import { PRIORITY, RATE_LO, sound, type Recipe } from '../types';

const bell: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 130.81, partials: BELL, gain: 0.9, decayScale: 0.65, strike: 0.35, darken: 3200 });
  addThump(out, sr, { f0: 98, f1: 55, sweep: 0.06, t60: 0.24, gain: 0.25 });
};

const phase: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 196, partials: PLATE, gain: 0.5, decayScale: 0.5, strike: 0.6 });
  yield;
  addNoise(out, sr, rng, { env: { a: 0.28, d: 0.38 }, color: 'pink', filter: 'bp', freq: [0, 240, 0.45, 2400], q: 1, gain: 0.7 });
};

const choir: Recipe = function* (out, sr) {
  for (const freq of [146.83, 174.61, 220]) {
    addTone(out, sr, { wave: 'saw', freq, detune: 7, lp: [0, 460, 0.48, 1200, 0.92, 600], q: 1.4,
      env: { a: 0.25, h: 0.19, d: 0.5, shape: 'smooth' }, vibrato: [4.4, 0.04], gain: 0.18 });
    yield;
  }
};

const ember: Recipe = function* (out, sr, rng) {
  addNoise(out, sr, rng, { env: { a: 0.02, d: 0.48 }, color: 'brown', filter: 'bp', freq: [0, 2200, 0.48, 450], q: 0.7, gain: 0.65 });
  yield;
  addGrains(out, sr, rng, { dur: 0.5, rate: [90, 16], grain: [0.006, 0.02], freq: [900, 4500], q: 4, gain: 0.2, fadeTo: 0.2 });
};

const cue = { rate: RATE_LO, priority: PRIORITY.cue, pitchJitter: 0, volumeJitter: 0, maxVoices: 2, spatial: true } as const;
export const BOSS_SOUNDS = {
  boss_bell: sound(bell, { ...cue, duration: 0.94, level: -6, priority: PRIORITY.critical }),
  boss_phase: sound(phase, { ...cue, duration: 0.70, level: -8 }),
  boss_choir: sound(choir, { ...cue, duration: 1, level: -10 }),
  ember_lane: sound(ember, { ...cue, duration: 0.55, level: -9 }),
};
