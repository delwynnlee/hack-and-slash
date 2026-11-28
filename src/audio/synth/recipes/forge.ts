/**
 * Recipes: M2 Forge sounds (SPEC §7.9, §11.3). Inc 1 ships salvage only (the inventory's Salvage / Junk all):
 * an anvil tap and the item crumbling to grave ash. Procedural and original (ASSET_MANIFEST:
 * procedural-placeholder). Enhance, socket and seal are later increments and keep their W0 stubs.
 */
import { addGrains, addNoise } from '../layers/noise';
import { addModal, PLATE } from '../layers/modal';
import { addThump } from '../layers/tonal';
import { PRIORITY, RATE_MID, sound, type Recipe, type SoundDef } from '../types';

const salvage: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 440, partials: PLATE, gain: 0.55, decayScale: 0.3, strike: 0.45, strikeFreq: 3600, darken: 4000 });
  addThump(out, sr, { f0: 130, f1: 60, sweep: 0.06, t60: 0.25, gain: 0.35, drive: 1.2 });
  yield;
  addGrains(out, sr, rng, { at: 0.08, dur: 0.55, rate: [90, 15], grain: [0.01, 0.04], freq: [400, 2400], q: 3, gain: 0.25, fadeTo: 0.1, pitchTo: 0.7 });
  addNoise(out, sr, rng, { at: 0.06, env: { a: 0.05, d: 0.5, shape: 'smooth' }, color: 'pink', filter: 'lp', freq: [0, 3000, 0.6, 600], gain: 0.18 });
};

export const FORGE_SOUNDS = {
  forge_salvage: sound(salvage, { duration: 0.75, rate: RATE_MID, level: -8, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0.2, volumeJitter: 0.5, spatial: false }),
} satisfies Record<string, SoundDef>;
