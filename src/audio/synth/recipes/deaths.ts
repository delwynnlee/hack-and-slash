/**
 * Recipes: deaths, one per enemy family — husk (wet crunch, gurgle, body fall), bone (rattling
 * collapse), heavy (armour crash and groan), beast (pained howl and thud), cultist (fire snuffed out,
 * choked cry). Each ends with the body hitting the floor so kills feel physical.
 */
import { addCrack, addGrains, addNoise } from '../layers/noise';
import { addGrowl, FORMANTS } from '../layers/growl';
import { addModal, KNOCK, PLATE } from '../layers/modal';
import { addThump } from '../layers/tonal';
import type { Noise } from '../../dsp/random';
import { sound, type Recipe, type SoundDef } from '../types';

/** Body hitting the ground at `at` seconds; `weight` scales depth and length. */
function bodyFall(out: Float32Array, sr: number, rng: Noise, at: number, weight: number): void {
  addThump(out, sr, { at, f0: 95 / weight, f1: 50 / weight, sweep: 0.03 * weight, t60: 0.2 * weight, gain: 0.75, drive: 1.6 });
  addNoise(out, sr, rng, { at, env: { a: 0.003, d: 0.12 * weight }, color: 'brown', filter: 'lp', freq: 500, gain: 0.4 });
  addGrains(out, sr, rng, { at, dur: 0.08, rate: 160, grain: [0.003, 0.01], freq: [600, 3000], q: 3, gain: 0.2, fadeTo: 0.2 });
}

const deathHusk: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 120 * rng.vary(0.1), f1: 55, sweep: 0.03, t60: 0.18, gain: 0.8, drive: 1.8 });
  addGrains(out, sr, rng, { dur: 0.12, rate: 240, grain: [0.0015, 0.006], freq: [1200, 4500], q: 3, gain: 0.5, fadeTo: 0.3 });
  addGrowl(out, sr, rng, {
    at: 0.02, env: { a: 0.02, h: 0.05, d: 0.3, shape: 'smooth' }, freq: [0, 150 * rng.vary(0.1), 0.35, 70], formants: FORMANTS.uh,
    jitter: 1.5, fry: 22, fryDepth: 0.8, breath: 0.35, drive: 1.8, gain: 0.5,
  });
  addNoise(out, sr, rng, { env: { a: 0.005, d: 0.2 }, color: 'pink', filter: 'bp', freq: [0, 900, 0.15, 300], q: 2, gain: 0.4 });
  bodyFall(out, sr, rng, 0.38 * rng.vary(0.12), 1);
};

const deathBone: Recipe = (out, sr, rng) => {
  addCrack(out, sr, rng, { dur: 0.02, hp: 2500, gain: 0.6 });
  addThump(out, sr, { f0: 150, f1: 70, sweep: 0.025, t60: 0.12, gain: 0.5 });
  addGrains(out, sr, rng, {
    at: 0.02, dur: 0.85, rate: [200, 25], grain: [0.0015, 0.006], freq: [1600, 5200], q: 4, gain: 0.6, fadeTo: 0.3, pitchTo: 0.7,
  });
  for (let k = 0; k < 4; k++) {
    addModal(out, sr, rng, { at: 0.1 + k * 0.13 * rng.vary(0.2), freq: rng.range(380, 700), partials: KNOCK, gain: rng.range(0.25, 0.4), strike: 0.2 });
  }
  addNoise(out, sr, rng, { at: 0.05, env: { a: 0.05, d: 0.7, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 900, 0.7, 350], q: 3, gain: 0.25 });
};

const deathHeavy: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 240 * rng.vary(0.08), partials: PLATE, gain: 0.6, decayScale: 1.2, darken: 3000, strike: 0.5 });
  yield;
  addGrowl(out, sr, rng, {
    env: { a: 0.03, h: 0.1, d: 0.5, shape: 'smooth' }, freq: [0, 85, 0.6, 55], formants: FORMANTS.oo, fry: 20, fryDepth: 0.6, drive: 1.6, gain: 0.45,
  });
  const fall = 0.28 * rng.vary(0.1);
  addThump(out, sr, { at: fall, f0: 70, f1: 34, sweep: 0.06, t60: 0.7, gain: 1, drive: 2.2 });
  addNoise(out, sr, rng, { at: fall, env: { a: 0.005, d: 0.6 }, color: 'brown', filter: 'lp', freq: 200, gain: 0.6 });
  addModal(out, sr, rng, { at: 0.5 * rng.vary(0.1), freq: 330 * rng.vary(0.08), partials: PLATE, gain: 0.35, decayScale: 0.6, strike: 0.4 });
  addGrains(out, sr, rng, { at: fall, dur: 0.25, rate: [260, 40], grain: [0.003, 0.01], freq: [2500, 7000], q: 5, gain: 0.2, fadeTo: 0.2 });
};

const deathBeast: Recipe = (out, sr, rng) => {
  const f = 260 * rng.vary(0.1);
  addGrowl(out, sr, rng, {
    env: { a: 0.01, h: 0.12, d: 0.35, shape: 'smooth' }, freq: [0, f, 0.08, f * 1.15, 0.45, f * 0.42], formants: FORMANTS.ah,
    jitter: 1, breath: 0.25, drive: 1.8, gain: 0.75,
  });
  addGrowl(out, sr, rng, {
    env: { a: 0.02, d: 0.4, shape: 'smooth' }, freq: [0, 90, 0.4, 60], formants: FORMANTS.oo, fry: 35, fryDepth: 0.7, gain: 0.4,
  });
  addGrains(out, sr, rng, { dur: 0.1, rate: 200, grain: [0.002, 0.006], freq: [1000, 4000], q: 3, gain: 0.35 });
  bodyFall(out, sr, rng, 0.42 * rng.vary(0.1), 1.3);
};

const deathCultist: Recipe = (out, sr, rng) => {
  addNoise(out, sr, rng, { env: { a: 0.005, d: 0.65, shape: 'smooth' }, color: 'pink', filter: 'lp', freq: [0, 3000, 0.6, 300], gain: 0.55 });
  addNoise(out, sr, rng, { env: { a: 0.01, d: 0.5 }, filter: 'hp', freq: 5000, gain: 0.12 });
  const f = 170 * rng.vary(0.08);
  addGrowl(out, sr, rng, {
    env: { a: 0.015, h: 0.1, d: 0.35, shape: 'smooth' }, freq: [0, f, 0.1, f * 1.08, 0.5, f * 0.53], formants: FORMANTS.ah,
    fry: 18, fryDepth: 0.4, breath: 0.3, drive: 1.6, gain: 0.55,
  });
  addGrains(out, sr, rng, { at: 0.05, dur: 0.7, rate: [80, 8], grain: [0.002, 0.005], freq: [2000, 6000], q: 4, gain: 0.18, fadeTo: 0.1 });
  bodyFall(out, sr, rng, 0.45 * rng.vary(0.1), 1);
};

export const DEATH_SOUNDS = {
  death_husk: sound(deathHusk, { duration: 0.9, variations: 3, level: -5, maxVoices: 3, pitchJitter: 1 }),
  death_bone: sound(deathBone, { duration: 1.1, variations: 2, level: -5, maxVoices: 2 }),
  death_heavy: sound(deathHeavy, { duration: 1.5, variations: 2, level: -3, maxVoices: 2, pitchJitter: 0.4 }),
  death_beast: sound(deathBeast, { duration: 1.2, variations: 2, level: -4, maxVoices: 2 }),
  death_cultist: sound(deathCultist, { duration: 1.2, variations: 2, level: -5, maxVoices: 2 }),
} satisfies Record<string, SoundDef>;
