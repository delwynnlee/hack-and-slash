/**
 * Recipes: weapon motion — greatsword swings, spin, dodge roll, enemy swipes.
 *
 * A swing is the blade passing the ear: band-passed pink noise whose centre sweeps up to a peak and
 * back down (the Doppler-like "whoom"), under a brown-noise rumble of displaced air, with a thin
 * resonant "edge" at the fastest point. Heavier swings are slower, lower and add a weight thump.
 */
import { addGrains, addNoise } from '../layers/noise';
import { addThump } from '../layers/tonal';
import { PRIORITY, RATE_MID, sound, type Recipe, type SoundDef } from '../types';

const swingLight: Recipe = (out, sr, rng) => {
  const speed = rng.vary(0.12);
  const peak = 0.12 * speed;
  const top = 1500 * rng.vary(0.15);
  addNoise(out, sr, rng, {
    env: { a: peak, d: 0.2 * speed, shape: 'smooth' }, color: 'pink', filter: 'bp',
    freq: [0, 380, peak, top, peak + 0.16 * speed, 420], q: 1.3, gain: 1,
  });
  addNoise(out, sr, rng, {
    env: { a: peak * 0.9, d: 0.22 * speed, shape: 'smooth' }, color: 'brown', filter: 'lp',
    freq: [0, 110, peak, 340, peak + 0.2, 130], gain: 0.8,
  });
  addNoise(out, sr, rng, {
    at: peak * 0.6, env: { a: peak * 0.4, d: 0.09, shape: 'smooth' }, filter: 'bp',
    freq: [0, 2600, peak * 0.4, 3800 * rng.vary(0.1), peak * 0.4 + 0.09, 2500], q: 7, gain: 0.18,
  });
};

const swingHeavy: Recipe = (out, sr, rng) => {
  const speed = rng.vary(0.1);
  const peak = 0.22 * speed;
  const top = 1050 * rng.vary(0.12);
  addNoise(out, sr, rng, {
    env: { a: peak, d: 0.34 * speed, shape: 'smooth' }, color: 'pink', filter: 'bp',
    freq: [0, 200, peak, top, peak + 0.3, 240], q: 1.1, gain: 1,
  });
  addNoise(out, sr, rng, {
    env: { a: peak, d: 0.38 * speed, shape: 'smooth' }, color: 'brown', filter: 'lp',
    freq: [0, 80, peak, 300, peak + 0.35, 90], gain: 1.1,
  });
  addThump(out, sr, { at: peak - 0.02, f0: 95 * rng.vary(0.08), f1: 55, sweep: 0.06, t60: 0.28, gain: 0.35, drive: 1.5 });
  addNoise(out, sr, rng, {
    at: peak * 0.7, env: { a: peak * 0.3, d: 0.12, shape: 'smooth' }, filter: 'bp',
    freq: [0, 2200, peak * 0.3, 3200 * rng.vary(0.1), peak * 0.3 + 0.12, 2100], q: 6, gain: 0.12,
  });
};

const spin: Recipe = (out, sr, rng) => {
  const p = 0.13 * rng.vary(0.08);
  const env = { a: 0.06, h: 0.25, d: 0.22, shape: 'smooth' } as const;
  addNoise(out, sr, rng, {
    env, color: 'pink', filter: 'bp', q: 1.2, gain: 1,
    freq: [0, 350, p, 1500 * rng.vary(0.1), 2 * p, 420, 3 * p, 1400 * rng.vary(0.1), 4 * p, 380],
  });
  addNoise(out, sr, rng, {
    env, color: 'brown', filter: 'lp', gain: 0.8, freq: [0, 120, p, 320, 2 * p, 130, 3 * p, 300, 4 * p, 120],
  });
};

const dodge: Recipe = (out, sr, rng) => {
  const peak = 0.1 * rng.vary(0.15);
  addNoise(out, sr, rng, {
    env: { a: peak, d: 0.2, shape: 'smooth' }, color: 'pink', filter: 'bp',
    freq: [0, 700, peak, 2400 * rng.vary(0.12), peak + 0.18, 900], q: 0.9, gain: 1,
  });
  addGrains(out, sr, rng, { at: 0.02, dur: 0.16, rate: 160, grain: [0.003, 0.008], freq: [1800, 5000], q: 2, gain: 0.12, fadeTo: 0.3 });
  const scuff = 0.27 * rng.vary(0.08);
  addNoise(out, sr, rng, { at: scuff, env: { a: 0.003, d: 0.07 }, color: 'brown', filter: 'lp', freq: 600, gain: 0.4 });
  addGrains(out, sr, rng, { at: scuff, dur: 0.05, rate: 300, grain: [0.002, 0.005], freq: [2500, 6000], q: 2, gain: 0.08 });
};

const enemyAttack: Recipe = (out, sr, rng) => {
  const peak = 0.09 * rng.vary(0.15);
  addNoise(out, sr, rng, {
    env: { a: peak, d: 0.16, shape: 'smooth' }, filter: 'bp', freq: [0, 600, peak, 2200 * rng.vary(0.12), peak + 0.14, 700], q: 1.6, gain: 0.9,
  });
  addGrains(out, sr, rng, { at: peak * 0.5, dur: 0.1, rate: 220, grain: [0.002, 0.006], freq: [1500, 4000], q: 3, gain: 0.25 });
  addNoise(out, sr, rng, { env: { a: peak, d: 0.15, shape: 'smooth' }, color: 'brown', filter: 'lp', freq: 300, gain: 0.5 });
};

export const MELEE_SOUNDS = {
  swing_light: sound(swingLight, { duration: 0.42, variations: 4, level: -8, maxVoices: 3, pitchJitter: 1 }),
  swing_heavy: sound(swingHeavy, { duration: 0.75, variations: 3, level: -5, maxVoices: 3, pitchJitter: 0.8 }),
  spin: sound(spin, { duration: 0.55, variations: 3, level: -6, maxVoices: 2, pitchJitter: 0.8 }),
  dodge: sound(dodge, { duration: 0.38, variations: 3, level: -8, maxVoices: 2, priority: PRIORITY.cue, pitchJitter: 0.8 }),
  enemy_attack: sound(enemyAttack, { duration: 0.42, variations: 3, level: -9, rate: RATE_MID, pitchJitter: 1.2 }),
} satisfies Record<string, SoundDef>;
