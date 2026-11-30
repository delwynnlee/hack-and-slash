/**
 * Recipes: M2 Forge sounds (SPEC §7.9, §11.3). Procedural and original (ASSET_MANIFEST: procedural-placeholder).
 *  - forge_salvage (Inc 1; the inventory's Salvage / Junk all): an anvil tap and the item crumbling to grave ash;
 *  - forge_enhance (Inc 2; the Chapel's Forge → Enhance +1): two hammer strikes on the anvil, an ember hiss and a
 *    rising ring as the item takes the level.
 * Socket and seal are Inc 4 and keep their W0 stubs (recipes/m2stubs.ts).
 */
import { addGrains, addNoise } from '../layers/noise';
import { addModal, PLATE, RING } from '../layers/modal';
import { addThump, addTone } from '../layers/tonal';
import { PRIORITY, RATE_MID, sound, type Recipe, type SoundDef } from '../types';

const salvage: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 440, partials: PLATE, gain: 0.55, decayScale: 0.3, strike: 0.45, strikeFreq: 3600, darken: 4000 });
  addThump(out, sr, { f0: 130, f1: 60, sweep: 0.06, t60: 0.25, gain: 0.35, drive: 1.2 });
  yield;
  addGrains(out, sr, rng, { at: 0.08, dur: 0.55, rate: [90, 15], grain: [0.01, 0.04], freq: [400, 2400], q: 3, gain: 0.25, fadeTo: 0.1, pitchTo: 0.7 });
  addNoise(out, sr, rng, { at: 0.06, env: { a: 0.05, d: 0.5, shape: 'smooth' }, color: 'pink', filter: 'lp', freq: [0, 3000, 0.6, 600], gain: 0.18 });
};

const enhance: Recipe = function* (out, sr, rng) {
  for (const at of [0, 0.2]) {
    addModal(out, sr, rng, { at, freq: at === 0 ? 520 : 560, partials: PLATE, gain: 0.5, decayScale: 0.35, strike: 0.5, strikeFreq: 4000, darken: 5000 });
    addThump(out, sr, { at, f0: 150, f1: 70, sweep: 0.04, t60: 0.18, gain: 0.3, drive: 1.2 });
  }
  yield;
  // Embers hiss, then the item rings up into its new level.
  addNoise(out, sr, rng, { at: 0.24, env: { a: 0.04, d: 0.45, shape: 'smooth' }, color: 'white', filter: 'hp', freq: 3800, gain: 0.12 });
  addGrains(out, sr, rng, { at: 0.24, dur: 0.4, rate: [60, 20], grain: [0.003, 0.01], freq: [3000, 8000], q: 6, gain: 0.12, fadeTo: 0.2 });
  addModal(out, sr, rng, { at: 0.36, freq: 1040, partials: RING, gain: 0.3, decayScale: 0.9, strike: 0.1 });
  addTone(out, sr, { at: 0.34, env: { a: 0.08, h: 0.1, d: 0.5, shape: 'smooth' }, freq: [0, 520, 0.4, 1040], gain: 0.1, wave: 'tri' });
};

export const FORGE_SOUNDS = {
  forge_enhance: sound(enhance, { duration: 0.85, rate: RATE_MID, level: -7, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0.05, volumeJitter: 0.3, spatial: false }),
  forge_salvage: sound(salvage, { duration: 0.75, rate: RATE_MID, level: -8, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0.2, volumeJitter: 0.5, spatial: false }),
} satisfies Record<string, SoundDef>;
