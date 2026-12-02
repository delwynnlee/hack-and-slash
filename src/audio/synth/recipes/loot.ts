/**
 * Recipes: M2 loot and inventory sounds (SPEC §7.7, §11.3). Procedural and original, like every recipe here
 * (ASSET_MANIFEST: procedural-placeholder). They play centred or lightly positioned and stay short so the
 * catalogue's boot bake grows by well under the +25 % budget (tests/audio-routing-m2.test.ts pins it).
 *
 *  - loot_drop_common: a soft bony clatter; loot_drop_magic: a cold glint;
 *  - loot_drop_rare: a two-note chime (fifth up); loot_drop_legendary: a low bell and a rising shimmer;
 *    loot_drop_mythic: a deeper, beating bell under a pale, inharmonic shimmer;
 *  - loot_pickup: a leather-and-buckle tick; loot_gather: one bright tick, replayed with rising pitch per item of
 *    the gather cascade (audio/engine/fxRouting.ts routeLootFx); loot_reveal: a bell and a choir swell;
 *  - currency_pickup: a few ash-grit clinks; ui_bag_full: a dull, refused thud;
 *  - ui_equip: a buckle clank with a short ring; level_up: an anvil strike and a rising major chord.
 */
import { addGrains, addNoise } from '../layers/noise';
import { addModal, BELL, KNOCK, PLATE, RING } from '../layers/modal';
import { addThump, addTone } from '../layers/tonal';
import { PRIORITY, RATE_HI, RATE_LO, RATE_MID, sound, type Recipe, type SoundDef } from '../types';

const dropCommon: Recipe = (out, sr, rng, v) => {
  const f = v === 0 ? 900 : 1040;
  addModal(out, sr, rng, { freq: f, partials: KNOCK, gain: 0.6, decayScale: 0.5, strike: 0.3, strikeFreq: 3200 });
  addModal(out, sr, rng, { at: 0.055, freq: f * 1.31, partials: KNOCK, gain: 0.35, decayScale: 0.4, strike: 0.2 });
  addNoise(out, sr, rng, { env: { a: 0.002, d: 0.09 }, color: 'pink', filter: 'bp', freq: 2400, q: 1.1, gain: 0.18 });
};

const dropMagic: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 1567.98, partials: RING, gain: 0.45, decayScale: 0.9, strike: 0.1 });
  addModal(out, sr, rng, { at: 0.07, freq: 2349.32, partials: RING, gain: 0.22, decayScale: 0.7, strike: 0 });
  addNoise(out, sr, rng, { env: { a: 0.01, d: 0.25, shape: 'smooth' }, filter: 'hp', freq: 5000, gain: 0.08 });
};

/** A4 → E5: a two-note chime. */
const dropRare: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 880, partials: BELL, gain: 0.55, decayScale: 0.35, strike: 0.15, darken: 5000 });
  yield;
  addModal(out, sr, rng, { at: 0.16, freq: 1318.51, partials: BELL, gain: 0.5, decayScale: 0.4, strike: 0.12, darken: 6000 });
  addNoise(out, sr, rng, { at: 0.12, env: { a: 0.1, d: 0.6, shape: 'smooth' }, filter: 'hp', freq: 4500, gain: 0.05 });
};

const dropLegendary: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 146.83, partials: BELL, gain: 0.8, decayScale: 0.45, strike: 0.35, strikeFreq: 900, darken: 1600 });
  yield;
  addTone(out, sr, { at: 0.2, env: { a: 0.9, h: 0.2, d: 0.6, shape: 'smooth' }, wave: 'saw', detune: 9, freq: [0, 587.33, 1.4, 880], lp: [0, 900, 1.4, 3200], q: 0.7, gain: 0.12 });
  yield;
  addGrains(out, sr, rng, { at: 0.25, dur: 1.3, rate: [10, 34], grain: [0.03, 0.08], freq: [2400, 5200], q: 9, gain: 0.07, fadeTo: 0.3, pitchTo: 1.5 });
};

const dropMythic: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 110, partials: BELL, gain: 0.8, decayScale: 0.55, strike: 0.35, strikeFreq: 700, darken: 1200 });
  addModal(out, sr, rng, { freq: 116.54, partials: BELL, gain: 0.35, decayScale: 0.5, strike: 0, darken: 1000 });
  yield;
  addTone(out, sr, { at: 0.25, env: { a: 1.0, h: 0.2, d: 0.6, shape: 'smooth' }, wave: 'tri', detune: 14, freq: [0, 659.25, 1.6, 987.77], gain: 0.14 });
  yield;
  addGrains(out, sr, rng, { at: 0.3, dur: 1.5, rate: [8, 28], grain: [0.04, 0.1], freq: [3000, 6500], q: 12, gain: 0.07, fadeTo: 0.25, pitchTo: 1.35 });
};

const pickup: Recipe = (out, sr, rng, v) => {
  addNoise(out, sr, rng, { env: { a: 0.003, d: 0.06 }, color: 'brown', filter: 'lp', freq: 900, gain: 0.35 });
  addModal(out, sr, rng, { at: 0.02, freq: v === 0 ? 2100 : 2350, partials: PLATE, gain: 0.25, decayScale: 0.15, strike: 0.2, strikeFreq: 5000 });
};

const gather: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 1760, partials: RING, gain: 0.4, decayScale: 0.25, strike: 0.2, strikeFreq: 6000 });
};

const reveal: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 196, partials: BELL, gain: 0.75, decayScale: 0.5, strike: 0.3, strikeFreq: 1100, darken: 2200 });
  yield;
  for (const [f, g] of [[392, 0.12], [493.88, 0.1], [587.33, 0.1]] as const) {
    addTone(out, sr, { at: 0.12, env: { a: 0.38, h: 0.22, d: 0.48, shape: 'smooth' }, wave: 'saw', detune: 11, freq: f, lp: [0, 700, 0.55, 2600, 1.08, 900], q: 0.8, vibrato: [5, 0.06], gain: g });
    yield;
  }
  addNoise(out, sr, rng, { at: 0.1, env: { a: 0.4, d: 0.7, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 1200, 0.7, 3400], q: 1.4, gain: 0.07 });
};

const currency: Recipe = (out, sr, rng, v) => {
  const base = v === 0 ? 2600 : 2900;
  addGrains(out, sr, rng, { dur: 0.12, rate: 40, grain: [0.01, 0.03], freq: [1800, 4200], q: 6, gain: 0.25, fadeTo: 0.4 });
  addModal(out, sr, rng, { at: 0.03, freq: base, partials: RING, gain: 0.3, decayScale: 0.15, strike: 0.1 });
  addModal(out, sr, rng, { at: 0.09, freq: base * 1.19, partials: RING, gain: 0.22, decayScale: 0.12, strike: 0.1 });
};

const bagFull: Recipe = (out, sr, rng) => {
  addThump(out, sr, { f0: 150, f1: 80, sweep: 0.05, t60: 0.18, gain: 0.5, drive: 1.4 });
  addModal(out, sr, rng, { at: 0.02, freq: 330, partials: KNOCK, gain: 0.5, decayScale: 0.6, strike: 0.25 });
  addModal(out, sr, rng, { at: 0.13, freq: 247, partials: KNOCK, gain: 0.4, decayScale: 0.6, strike: 0.2 });
};

const equip: Recipe = (out, sr, rng) => {
  addNoise(out, sr, rng, { env: { a: 0.002, d: 0.05 }, color: 'pink', filter: 'bp', freq: 1500, q: 1, gain: 0.3 });
  addModal(out, sr, rng, { at: 0.01, freq: 620, partials: PLATE, gain: 0.55, decayScale: 0.25, strike: 0.35, strikeFreq: 3800 });
  addModal(out, sr, rng, { at: 0.09, freq: 1244.5, partials: RING, gain: 0.25, decayScale: 0.35, strike: 0.05 });
};

/** Anvil, then D4 F#4 A4 D5 rising. */
const levelUp: Recipe = function* (out, sr, rng) {
  addModal(out, sr, rng, { freq: 523.25, partials: PLATE, gain: 0.7, decayScale: 0.55, strike: 0.5, strikeFreq: 4200, darken: 5000 });
  addThump(out, sr, { f0: 120, f1: 60, sweep: 0.08, t60: 0.4, gain: 0.35, drive: 1.3 });
  yield;
  const notes = [293.66, 369.99, 440, 587.33];
  for (let i = 0; i < notes.length; i++) {
    addTone(out, sr, { at: 0.18 + i * 0.07, env: { a: 0.04, h: 0.35, d: 0.8, shape: 'smooth' }, wave: 'saw', detune: 8, freq: notes[i], lp: [0, 1800, 1.2, 700], q: 0.7, gain: 0.13 });
    yield;
  }
};

const loot = { maxVoices: 3, priority: PRIORITY.cue, pitchJitter: 0.2, volumeJitter: 0.6 } as const;

export const LOOT_SOUNDS = {
  loot_drop_common: sound(dropCommon, { ...loot, duration: 0.22, variations: 2, rate: RATE_MID, level: -14, maxVoices: 4, priority: PRIORITY.normal, spatial: true }),
  loot_drop_magic: sound(dropMagic, { ...loot, duration: 0.45, rate: RATE_HI, level: -12, spatial: true }),
  loot_drop_rare: sound(dropRare, { ...loot, duration: 0.95, rate: RATE_HI, level: -8, maxVoices: 2, pitchJitter: 0, spatial: false }),
  loot_drop_legendary: sound(dropLegendary, { ...loot, duration: 1.7, rate: RATE_LO, level: -5, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0, spatial: false }),
  loot_drop_mythic: sound(dropMythic, { ...loot, duration: 1.9, rate: RATE_LO, level: -5, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0, spatial: false }),
  loot_pickup: sound(pickup, { ...loot, duration: 0.16, variations: 2, rate: RATE_HI, level: -12, maxVoices: 3, spatial: false }),
  loot_gather: sound(gather, { ...loot, duration: 0.14, rate: RATE_HI, level: -14, maxVoices: 4, pitchJitter: 0, volumeJitter: 0.3, spatial: false }),
  loot_reveal: sound(reveal, { ...loot, duration: 1.2, rate: RATE_LO, level: -4, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0, spatial: false }),
  currency_pickup: sound(currency, { ...loot, duration: 0.28, variations: 2, rate: RATE_HI, level: -14, maxVoices: 2, spatial: false }),
  ui_bag_full: sound(bagFull, { ...loot, duration: 0.3, rate: RATE_MID, level: -10, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0, spatial: false }),
  ui_equip: sound(equip, { ...loot, duration: 0.32, rate: RATE_HI, level: -10, maxVoices: 2, priority: PRIORITY.critical, spatial: false }),
  level_up: sound(levelUp, { ...loot, duration: 1.4, rate: RATE_MID, level: -5, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0, spatial: false }),
} satisfies Record<string, SoundDef>;
