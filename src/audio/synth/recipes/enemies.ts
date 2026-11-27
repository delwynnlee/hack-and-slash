/**
 * Recipes: enemy tells and spells — wind-up warning, Gorehound charge, Ash Cultist fire cast and
 * impact, Bone Caller raising the dead.
 *
 * Wind-ups are gameplay-critical warnings: a rising detuned saw opening through a resonant low-pass
 * with ACCELERATING tremolo (tension), a guttural growl and an airy riser, peaking at ~0.55 s (the
 * shortest enemy wind-up) with a small metallic "tell". They play at cue priority so hit splats can
 * never steal them.
 */
import { addGrains, addNoise } from '../layers/noise';
import { addGrowl, FORMANTS } from '../layers/growl';
import { addModal, RING } from '../layers/modal';
import { addThump, addTone } from '../layers/tonal';
import { PRIORITY, sound, type Recipe, type SoundDef } from '../types';

const enemyWindup: Recipe = function* (out, sr, rng) {
  const base = 98 * rng.vary(0.08);
  addTone(out, sr, {
    env: { a: 0.5, h: 0.04, d: 0.22, shape: 'smooth' }, wave: 'saw', detune: 18, freq: [0, base, 0.55, base * 2],
    lp: [0, 350, 0.55, 2600], q: 3, tremRate: [0, 7, 0.55, 22], tremDepth: 0.55, gain: 0.7, drive: 1.6,
  });
  yield;
  addGrowl(out, sr, rng, {
    env: { a: 0.3, h: 0.15, d: 0.25, shape: 'smooth' }, freq: [0, 70 * rng.vary(0.1), 0.55, 95], formants: FORMANTS.rr,
    fry: 28, fryDepth: 0.6, breath: 0.3, drive: 2, gain: 0.55,
  });
  addNoise(out, sr, rng, { env: { a: 0.52, d: 0.18, shape: 'smooth' }, filter: 'bp', freq: [0, 700, 0.55, 3200], q: 2.5, gain: 0.35 });
  addModal(out, sr, rng, { at: 0.5, freq: 1850 * rng.vary(0.04), partials: RING, gain: 0.12, decayScale: 0.3, strike: 0 });
};

const enemyCharge: Recipe = function* (out, sr, rng) {
  for (const at of [0, 0.11]) {
    addNoise(out, sr, rng, { at, env: { a: 0.006, d: 0.07, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: 650 * rng.vary(0.1), q: 2, gain: 0.5 });
  }
  addGrowl(out, sr, rng, {
    env: { a: 0.6, h: 0.1, d: 0.25, shape: 'smooth' }, freq: [0, 70 * rng.vary(0.08), 0.75, 120], formants: FORMANTS.rr,
    jitter: 1, fry: 40, fryDepth: 0.7, breath: 0.35, drive: 2.4, gain: 0.9,
  });
  yield;
  addGrains(out, sr, rng, { at: 0.2, dur: 0.6, rate: [10, 40], grain: [0.004, 0.012], freq: [400, 1800], q: 3, gain: 0.25 });
  addNoise(out, sr, rng, { env: { a: 0.7, d: 0.2, shape: 'smooth' }, filter: 'bp', freq: [0, 500, 0.75, 2600], q: 2, gain: 0.3 });
  addTone(out, sr, {
    env: { a: 0.7, d: 0.25, shape: 'smooth' }, wave: 'saw', detune: 15, freq: [0, 82, 0.75, 164], lp: [0, 300, 0.75, 2000], q: 2.5,
    tremRate: [0, 6, 0.75, 18], tremDepth: 0.5, gain: 0.45,
  });
};

const fireCast: Recipe = (out, sr, rng) => {
  const build = 0.5 * rng.vary(0.08);
  addNoise(out, sr, rng, { env: { a: build, d: 0.4, shape: 'smooth' }, color: 'pink', filter: 'lp', freq: [0, 250, build + 0.05, 2600], q: 1.4, gain: 0.9 });
  addNoise(out, sr, rng, { env: { a: build * 0.9, d: 0.4, shape: 'smooth' }, color: 'brown', filter: 'lp', freq: [0, 80, build + 0.05, 320], gain: 0.8 });
  addGrains(out, sr, rng, { at: 0.1, dur: 0.75, rate: [20, 90], grain: [0.002, 0.007], freq: [1500, 5000], q: 3, gain: 0.3 });
  addNoise(out, sr, rng, { env: { a: build * 0.8, d: 0.4, shape: 'smooth' }, filter: 'hp', freq: 5000, gain: 0.12 });
};

const fireImpact: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 95 * rng.vary(0.1), f1: 45, sweep: 0.04, t60: 0.25, gain: 0.55, drive: 2 });
  addNoise(out, sr, rng, { env: { a: 0.004, d: 0.55 }, color: 'pink', filter: 'lp', freq: [0, 3500 * rng.vary(0.1), 0.5, 350], q: 0.9, gain: 1 });
  addGrains(out, sr, rng, { dur: 0.8, rate: [110, 12], grain: [0.002, 0.008], freq: [1200, 5500], q: 3, gain: 0.35, fadeTo: 0.2 });
  addNoise(out, sr, rng, { env: { a: 0.004, d: 0.5, shape: 'smooth' }, filter: 'hp', freq: 4500, gain: 0.15 });
};

const boneRaise: Recipe = function* (out, sr, rng) {
  addGrains(out, sr, rng, { dur: 1.1, rate: [30, 220], grain: [0.0015, 0.005], freq: [1800, 5200], q: 4, gain: 0.55 });
  addGrains(out, sr, rng, { at: 0.1, dur: 1.0, rate: [15, 50], grain: [0.01, 0.03], freq: [200, 900], q: 2, gain: 0.3 });
  yield;
  const swell = { a: 0.5, h: 0.3, d: 0.5, shape: 'smooth' } as const;
  addNoise(out, sr, rng, { env: swell, color: 'brown', filter: 'lp', freq: 140, gain: 0.7 });
  addTone(out, sr, { env: swell, freq: [0, 207.65, 1.2, 220], vibrato: [5, 0.3], gain: 0.18 });
  addTone(out, sr, { env: swell, freq: [0, 220, 1.2, 233.08], vibrato: [4.3, 0.3], gain: 0.14 });
  addNoise(out, sr, rng, { at: 1.05, env: { a: 0.0005, d: 0.03 }, filter: 'hp', freq: 1500, gain: 0.4 });
  addThump(out, sr, { at: 1.05, f0: 110, f1: 60, sweep: 0.03, t60: 0.15, gain: 0.35 });
};

export const ENEMY_SOUNDS = {
  enemy_windup: sound(enemyWindup, { duration: 0.8, variations: 3, level: -3, maxVoices: 3, priority: PRIORITY.cue, pitchJitter: 0.5 }),
  enemy_charge: sound(enemyCharge, { duration: 1.0, variations: 2, level: -3, maxVoices: 2, priority: PRIORITY.cue, pitchJitter: 0.5 }),
  fire_cast: sound(fireCast, { duration: 0.95, variations: 2, level: -6, maxVoices: 2, priority: PRIORITY.cue }),
  fire_impact: sound(fireImpact, { duration: 0.9, variations: 3, level: -5, maxVoices: 3 }),
  bone_raise: sound(boneRaise, { duration: 1.4, variations: 2, level: -6, maxVoices: 2, priority: PRIORITY.cue }),
} satisfies Record<string, SoundDef>;
