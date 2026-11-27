/**
 * Recipes: Revenant abilities and player feedback — Sundering Slam / Ruinous Leap booms, Earthsplitter
 * fissure, war shout, rage-full surge, Ichor Flask glug and the low-life heartbeat.
 *
 * Booms stack a long sub thump (driven so it still reads on phone speakers), a ground crack, a brown
 * rumble tail and a cloud of rubble grains.
 */
import { addCrack, addGrains, addNoise } from '../layers/noise';
import { addGrowl, FORMANTS } from '../layers/growl';
import { addBubbles, addThump, addTone } from '../layers/tonal';
import type { Noise } from '../../dsp/random';
import { PRIORITY, RATE_LO, sound, type Recipe, type SoundDef } from '../types';

/** Shared ground-impact body: sub boom, crack, rumble tail and rubble. `size` 1 = slam, ~1.2 = leap. */
function groundBoom(out: Float32Array, sr: number, rng: Noise, size: number): void {
  addThump(out, sr, { f0: 80 * rng.vary(0.08) / Math.sqrt(size), f1: 32 / size, sweep: 0.12 * size, t60: 1.1 * size, gain: 1, drive: 2.2 });
  addNoise(out, sr, rng, { env: { a: 0.0008, d: 0.13 }, filter: 'bp', freq: [0, 1900 * rng.vary(0.1), 0.12, 500], q: 0.8, gain: 0.65 });
  addNoise(out, sr, rng, { env: { a: 0.006, d: 1.2 * size }, color: 'brown', filter: 'lp', freq: [0, 230, 1.1, 55], gain: 0.85 * size });
  addGrains(out, sr, rng, {
    at: 0.03, dur: 0.6 * size, rate: [100 * size, 10], grain: [0.008, 0.032], freq: [220, 1500], q: 3, gain: 0.38, fadeTo: 0.18,
  });
}

const slam: Recipe = (out, sr, rng) => groundBoom(out, sr, rng, 1);

const leapLand: Recipe = (out, sr, rng) => groundBoom(out, sr, rng, 1.2);

const leapLaunch: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 95, f1: 55, sweep: 0.05, t60: 0.16, gain: 0.55, drive: 1.5 });
  addNoise(out, sr, rng, { env: { a: 0.003, d: 0.15 }, color: 'pink', filter: 'lp', freq: 900, gain: 0.4 });
  addNoise(out, sr, rng, {
    env: { a: 0.18, d: 0.32, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 300, 0.25, 1500 * rng.vary(0.1), 0.5, 900], q: 1.1, gain: 0.9,
  });
  addNoise(out, sr, rng, { env: { a: 0.15, d: 0.3, shape: 'smooth' }, color: 'brown', filter: 'lp', freq: [0, 90, 0.2, 300, 0.5, 120], gain: 0.6 });
};

const fissure: Recipe = function* (out, sr, rng) {
  for (let k = 0; k < 4; k++) {
    const at = k * 0.075 * rng.vary(0.1);
    addThump(out, sr, { at, f0: 85 * rng.vary(0.1), f1: 36, sweep: 0.08, t60: 0.55, gain: 0.65, drive: 2 });
    addNoise(out, sr, rng, { at, env: { a: 0.0008, d: 0.08 }, filter: 'bp', freq: [0, 1500 * rng.vary(0.15), 0.08, 500], q: 0.9, gain: 0.45 });
  }
  yield;
  addNoise(out, sr, rng, { env: { a: 0.02, h: 0.25, d: 0.5, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 380, 0.5, 220], q: 2.5, gain: 0.4 });
  addNoise(out, sr, rng, { env: { a: 0.02, d: 1.4 }, color: 'brown', filter: 'lp', freq: [0, 200, 1.4, 50], gain: 0.9 });
  addGrains(out, sr, rng, { at: 0.02, dur: 0.9, rate: [120, 10], grain: [0.006, 0.03], freq: [200, 1500], q: 3, gain: 0.4, fadeTo: 0.2 });
};

const shout: Recipe = function* (out, sr, rng) {
  const env = { a: 0.05, h: 0.35, d: 0.6, shape: 'smooth' } as const;
  const f = 105 * rng.vary(0.05);
  addGrowl(out, sr, rng, {
    env, freq: [0, f, 0.15, f * 1.12, 0.9, f * 0.88], formants: FORMANTS.ah, jitter: 0.8, fry: 34, fryDepth: 0.45, breath: 0.2, drive: 2.2, gain: 1,
  });
  yield;
  addGrowl(out, sr, rng, {
    env, freq: [0, f * 0.5, 0.15, f * 0.56, 0.9, f * 0.44], formants: FORMANTS.oo, jitter: 0.6, fry: 17, fryDepth: 0.4, drive: 1.8, gain: 0.5,
  });
  addThump(out, sr, { f0: 90, f1: 50, sweep: 0.08, t60: 0.4, gain: 0.4 });
  addNoise(out, sr, rng, { env, color: 'brown', filter: 'lp', freq: 500, gain: 0.25 });
};

const rageFull: Recipe = function* (out, sr, rng) {
  const env = { a: 0.3, h: 0.05, d: 0.7, shape: 'smooth' } as const;
  const lp = [0, 200, 0.35, 1800, 1.0, 300];
  addTone(out, sr, { env, wave: 'saw', detune: 14, freq: [0, 55, 0.35, 110], lp, q: 2, gain: 0.55, drive: 1.8 });
  yield;
  addTone(out, sr, { env, wave: 'saw', detune: 9, freq: [0, 77.8, 0.35, 155.6], lp, q: 2, gain: 0.35 });
  addThump(out, sr, { at: 0.32, f0: 85, f1: 40, sweep: 0.1, t60: 0.7, gain: 0.9, drive: 2 });
  addGrains(out, sr, rng, { at: 0.32, dur: 0.6, rate: [70, 10], grain: [0.002, 0.006], freq: [2000, 6000], q: 4, gain: 0.15, fadeTo: 0.2 });
  addNoise(out, sr, rng, { env: { a: 0.32, d: 0.5, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 400, 0.33, 2500, 0.8, 600], q: 1, gain: 0.3 });
};

const potion: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 900 * rng.vary(0.08), f1: 420, sweep: 0.008, t60: 0.04, gain: 0.5 });
  addCrack(out, sr, rng, { dur: 0.008, hp: 2500, gain: 0.35 });
  addBubbles(out, sr, rng, { at: 0.16, times: [0, 0.19, 0.37, 0.53 * rng.vary(0.06)], freq: [260, 520], gain: 0.6 });
  const shimmer = { a: 0.08, d: 0.3, shape: 'smooth' } as const;
  addTone(out, sr, { at: 0.6, env: shimmer, freq: 880, gain: 0.07 });
  addTone(out, sr, { at: 0.63, env: shimmer, freq: 1318.5, gain: 0.05 });
};

const lowLife: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 85, f1: 46, sweep: 0.035, t60: 0.28, gain: 1, drive: 1.8 });
  addThump(out, sr, { at: 0.24, f0: 78, f1: 43, sweep: 0.035, t60: 0.32, gain: 0.75, drive: 1.8 });
  addNoise(out, sr, rng, { env: { a: 0.005, d: 0.25 }, color: 'brown', filter: 'lp', freq: 120, gain: 0.25 });
};

export const ABILITY_SOUNDS = {
  slam: sound(slam, { duration: 1.5, variations: 2, level: -1, rate: RATE_LO, maxVoices: 2, pitchJitter: 0.5 }),
  leap_launch: sound(leapLaunch, { duration: 0.6, variations: 2, level: -6, maxVoices: 2 }),
  leap_land: sound(leapLand, { duration: 1.6, variations: 2, level: -1, rate: RATE_LO, maxVoices: 2, pitchJitter: 0.4 }),
  fissure: sound(fissure, { duration: 1.6, variations: 2, level: -2, rate: RATE_LO, maxVoices: 2, pitchJitter: 0.4 }),
  shout: sound(shout, { duration: 1.3, level: -3, maxVoices: 1, priority: PRIORITY.cue, pitchJitter: 0.3 }),
  rage_full: sound(rageFull, { duration: 1.1, level: -6, maxVoices: 1, priority: PRIORITY.cue, pitchJitter: 0, spatial: false }),
  potion: sound(potion, { duration: 0.95, variations: 2, level: -6, maxVoices: 1, priority: PRIORITY.cue, pitchJitter: 0.4 }),
  low_life: sound(lowLife, { duration: 0.9, level: -6, rate: RATE_LO, maxVoices: 1, priority: PRIORITY.cue, pitchJitter: 0, volumeJitter: 0, spatial: false }),
} satisfies Record<string, SoundDef>;
