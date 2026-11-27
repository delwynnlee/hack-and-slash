/**
 * Recipes: impacts — flesh, bone, armour, shield block, crit ring, stagger, player hurt, and the two
 * internal layers added on heavy hits and crits.
 *
 * Every impact is layered the same physical way: a low pitch-dropping thump (mass), a sub-30 ms
 * high-passed crack (contact), and a material texture — wet squelch and gore grains for flesh, dry
 * crunch and woody knocks for bone, inharmonic plate modes for armour and shields.
 */
import { addCrack, addGrains, addNoise } from '../layers/noise';
import { addGrowl, FORMANTS } from '../layers/growl';
import { addModal, KNOCK, PLATE, RING } from '../layers/modal';
import { addThump, addTone } from '../layers/tonal';
import { PRIORITY, RATE_HI, RATE_LO, sound, type Recipe, type SoundDef } from '../types';

const hitFlesh: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 140 * rng.vary(0.1), f1: 55, sweep: 0.035, t60: 0.22, gain: 1, drive: 1.8 });
  addCrack(out, sr, rng, { dur: 0.02, hp: 2200, gain: 0.55 });
  addNoise(out, sr, rng, {
    at: 0.004, env: { a: 0.003, d: 0.2 }, color: 'pink', filter: 'bp', freq: [0, 1100 * rng.vary(0.15), 0.12, 380], q: 2.2, gain: 0.75,
  });
  addGrains(out, sr, rng, { at: 0.006, dur: 0.07, rate: 140, grain: [0.004, 0.012], freq: [500, 1800], q: 5, gain: 0.35, fadeTo: 0.2 });
};

const hitBone: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 170 * rng.vary(0.1), f1: 75, sweep: 0.025, t60: 0.14, gain: 0.8, drive: 1.6 });
  addCrack(out, sr, rng, { dur: 0.012, hp: 3200, gain: 0.8 });
  addModal(out, sr, rng, { freq: 480 * rng.vary(0.12), partials: KNOCK, gain: 0.5, strike: 0.2 });
  addGrains(out, sr, rng, { at: 0.003, dur: 0.085, rate: 260, grain: [0.0015, 0.005], freq: [1500, 5000], q: 3, gain: 0.55, fadeTo: 0.25 });
};

const hitArmor: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 130 * rng.vary(0.1), f1: 60, sweep: 0.03, t60: 0.16, gain: 0.8, drive: 1.5 });
  addCrack(out, sr, rng, { dur: 0.008, hp: 3500, gain: 0.6 });
  addModal(out, sr, rng, { freq: 560 * rng.vary(0.12), partials: PLATE, gain: 0.45, decayScale: 0.5, darken: 4000, strike: 0.5 });
  addGrains(out, sr, rng, { at: 0.01, dur: 0.06, rate: 300, grain: [0.003, 0.01], freq: [3500, 8000], q: 6, gain: 0.18, fadeTo: 0.3 });
};

const hitBlock: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 300 * rng.vary(0.08), partials: PLATE, gain: 0.7, decayScale: 1.1, darken: 6000, strike: 0.6 });
  addModal(out, sr, rng, { freq: 2050 * rng.vary(0.05), partials: PLATE.slice(0, 4), gain: 0.12, decayScale: 0.6, strike: 0 });
  addCrack(out, sr, rng, { dur: 0.006, hp: 4500, gain: 0.7 });
  addThump(out, sr, { f0: 110, f1: 60, sweep: 0.03, t60: 0.12, gain: 0.45, drive: 1.4 });
};

const crit: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 1250 * rng.vary(0.04), partials: RING, gain: 0.55, strike: 0.25, strikeFreq: 6000 });
  addNoise(out, sr, rng, { env: { a: 0.002, d: 0.16, shape: 'smooth' }, filter: 'bp', freq: [0, 3000, 0.08, 7500], q: 1.2, gain: 0.25 });
  addThump(out, sr, { f0: 90, f1: 45, sweep: 0.04, t60: 0.22, gain: 0.6, drive: 2 });
};

const stagger: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 150 * rng.vary(0.08), f1: 70, sweep: 0.03, t60: 0.18, gain: 0.7, drive: 1.6 });
  addModal(out, sr, rng, { freq: 260 * rng.vary(0.08), partials: KNOCK, gain: 0.5, decayScale: 3 });
  const wob = { a: 0.01, d: 0.5, shape: 'smooth' } as const;
  addTone(out, sr, { env: wob, freq: [0, 640, 0.5, 300], vibrato: [9, 1.2], gain: 0.22 });
  addTone(out, sr, { env: wob, wave: 'tri', freq: [0, 960, 0.5, 450], vibrato: [7, 1.5], gain: 0.1 });
  addNoise(out, sr, rng, { env: { a: 0.005, d: 0.2 }, color: 'brown', filter: 'lp', freq: 500, gain: 0.2 });
};

const playerHurt: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 120 * rng.vary(0.08), f1: 50, sweep: 0.04, t60: 0.24, gain: 1, drive: 2 });
  addCrack(out, sr, rng, { dur: 0.015, hp: 2000, gain: 0.5 });
  addGrowl(out, sr, rng, {
    at: 0.01, env: { a: 0.008, h: 0.04, d: 0.16, shape: 'smooth' }, freq: [0, 135 * rng.vary(0.08), 0.22, 100],
    formants: FORMANTS.uh, fry: 30, fryDepth: 0.5, breath: 0.25, gain: 0.45,
  });
  addGrains(out, sr, rng, { at: 0.01, dur: 0.08, rate: 200, grain: [0.003, 0.008], freq: [2500, 6000], q: 4, gain: 0.12 });
};

const layerHeavy: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 70 * rng.vary(0.1), f1: 34, sweep: 0.07, t60: 0.38, gain: 1, drive: 1.8 });
  addNoise(out, sr, rng, { env: { a: 0.004, d: 0.3 }, color: 'brown', filter: 'lp', freq: 160, gain: 0.5 });
};

const layerCrit: Recipe = (out, sr, rng) => {
  addCrack(out, sr, rng, { dur: 0.02, hp: 5000, gain: 0.6 });
  addModal(out, sr, rng, { freq: 2600 * rng.vary(0.05), partials: [[1, 0.14, 1], [1.5, 0.1, 0.5], [2.21, 0.08, 0.35]], gain: 0.4, strike: 0 });
};

export const IMPACT_SOUNDS = {
  hit_flesh: sound(hitFlesh, { duration: 0.45, variations: 4, level: -4, pitchJitter: 1.2 }),
  hit_bone: sound(hitBone, { duration: 0.42, variations: 3, level: -5, pitchJitter: 1.2 }),
  hit_armor: sound(hitArmor, { duration: 0.6, variations: 3, level: -5, rate: RATE_HI, pitchJitter: 0.8 }),
  hit_block: sound(hitBlock, { duration: 0.9, variations: 3, level: -4, rate: RATE_HI, maxVoices: 3, pitchJitter: 0.6 }),
  crit: sound(crit, { duration: 1.0, variations: 2, level: -6, rate: RATE_HI, maxVoices: 2, pitchJitter: 0.4 }),
  stagger: sound(stagger, { duration: 0.65, variations: 2, level: -6, maxVoices: 3 }),
  player_hurt: sound(playerHurt, { duration: 0.5, variations: 3, level: -4, maxVoices: 2, priority: PRIORITY.cue, pitchJitter: 0.8 }),
  layer_heavy: sound(layerHeavy, { duration: 0.5, variations: 2, level: -6, rate: RATE_LO, maxVoices: 2 }),
  layer_crit: sound(layerCrit, { duration: 0.3, variations: 2, level: -10, rate: RATE_HI, maxVoices: 2 }),
} satisfies Record<string, SoundDef>;
