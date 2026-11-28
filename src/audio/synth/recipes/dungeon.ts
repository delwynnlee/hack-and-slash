/**
 * Recipes: M2 dungeon interactables of Inc 1 (SPEC §6.11, §7.7, §11.3): the opening urn breaking by itself on the
 * first clear, and the Courtyard Reliquary opening. Procedural and original (ASSET_MANIFEST:
 * procedural-placeholder). Door, trapdoor, stairs and font sounds are Inc 2 and still use their W0 stubs
 * (recipes/m2stubs.ts).
 *
 *  - urn_break: a ceramic crack, a spray of shards and a dull body thump (two variations);
 *  - chest_open: an iron latch, a wooden lid creak and a soft settling thud.
 */
import { addCrack, addGrains, addNoise } from '../layers/noise';
import { addModal, KNOCK, PLATE } from '../layers/modal';
import { addThump } from '../layers/tonal';
import { PRIORITY, RATE_MID, sound, type Recipe, type SoundDef } from '../types';

const urnBreak: Recipe = function* (out, sr, rng, v) {
  addCrack(out, sr, rng, { dur: 0.03, hp: 1800, gain: 0.7 });
  addModal(out, sr, rng, { freq: v === 0 ? 760 : 840, partials: KNOCK, gain: 0.55, decayScale: 0.35, strike: 0.4, strikeFreq: 4200 });
  addThump(out, sr, { f0: 140, f1: 70, sweep: 0.05, t60: 0.2, gain: 0.45, drive: 1.3 });
  yield;
  addGrains(out, sr, rng, { at: 0.02, dur: 0.45, rate: [70, 12], grain: [0.008, 0.03], freq: [1500, 6500], q: 5, gain: 0.32, fadeTo: 0.15, pitchTo: 0.8 });
  addNoise(out, sr, rng, { at: 0.01, env: { a: 0.004, d: 0.35 }, color: 'pink', filter: 'hp', freq: 2200, gain: 0.12 });
};

const chestOpen: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 980, partials: PLATE, gain: 0.5, decayScale: 0.2, strike: 0.4, strikeFreq: 5200 });
  yield;
  // The lid: a creak of resonant noise sweeping up, then a settling thud.
  addNoise(out, sr, rng, { at: 0.12, env: { a: 0.15, h: 0.15, d: 0.25, shape: 'smooth' }, color: 'brown', filter: 'bp', freq: [0, 280, 0.45, 520], q: 7, gain: 0.5 });
  addGrains(out, sr, rng, { at: 0.12, dur: 0.45, rate: [30, 60], grain: [0.006, 0.02], freq: [500, 1100], q: 8, gain: 0.18, pitchTo: 1.3 });
  yield;
  addThump(out, sr, { at: 0.62, f0: 110, f1: 55, sweep: 0.06, t60: 0.25, gain: 0.45, drive: 1.3 });
  addModal(out, sr, rng, { at: 0.62, freq: 260, partials: KNOCK, gain: 0.35, decayScale: 0.7, strike: 0.2 });
};

const thing = { pitchJitter: 0.3, volumeJitter: 0.8, priority: PRIORITY.cue, spatial: true } as const;

export const DUNGEON_SOUNDS = {
  urn_break: sound(urnBreak, { ...thing, duration: 0.6, variations: 2, rate: RATE_MID, level: -6, maxVoices: 1 }),
  chest_open: sound(chestOpen, { ...thing, duration: 0.95, rate: RATE_MID, level: -6, maxVoices: 1, pitchJitter: 0 }),
} satisfies Record<string, SoundDef>;
