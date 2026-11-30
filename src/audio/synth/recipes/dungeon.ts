/**
 * Recipes: M2 dungeon interactables (SPEC §6.2, §6.8, §6.9, §6.11, §7.7, §11.3). Procedural and original
 * (ASSET_MANIFEST: procedural-placeholder).
 *
 * Inc 1: the opening urn breaking by itself on the first clear, and the Courtyard Reliquary opening.
 *  - urn_break: a ceramic crack, a spray of shards and a dull body thump (two variations);
 *  - chest_open: an iron latch, a wooden lid creak and a soft settling thud.
 * Inc 2 (the Ossuary; B's director emits them beside each 'interact' FX, the shell plays stairs_descend):
 *  - door_seal: the bone portcullis drops — a chain rattle, then a heavy iron-and-bone slam (0.4 s seal);
 *  - door_open: the portcullis lifts — a grinding rise with the chain running, a light clank at the top;
 *  - trapdoor_reveal: the slab splits under the slam — a wooden crack, falling dust and a hollow knock below;
 *  - trapdoor_hollow: the tell — one hollow footstep over the hidden trapdoor (short, quiet, two variations);
 *  - stairs_descend: footsteps going down stone stairs, each lower and further, into a low draught;
 *  - font_drink: the Ichor Font — a few thick glugs and a soft glassy shimmer as the flasks refill;
 *  - room_bell: entering an unlit room — one distant, dark bell toll (the crypt bed's `amb_bell` family).
 */
import { addCrack, addGrains, addNoise } from '../layers/noise';
import { addModal, BELL, KNOCK, PLATE, RING } from '../layers/modal';
import { addBubbles, addThump, addTone } from '../layers/tonal';
import { PRIORITY, RATE_LO, RATE_MID, sound, type Recipe, type SoundDef } from '../types';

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

const doorSeal: Recipe = function* (out, sr, rng) {
  // The chain runs as the portcullis falls, then the bone-and-iron gate slams into its socket.
  addGrains(out, sr, rng, { dur: 0.28, rate: [40, 110], grain: [0.006, 0.02], freq: [1800, 5200], q: 9, gain: 0.22, pitchTo: 0.8 });
  addNoise(out, sr, rng, { env: { a: 0.2, d: 0.08, shape: 'smooth' }, color: 'pink', filter: 'bp', freq: [0, 600, 0.28, 1400], q: 2, gain: 0.12 });
  yield;
  addThump(out, sr, { at: 0.3, f0: 120, f1: 48, sweep: 0.05, t60: 0.35, gain: 0.75, drive: 1.6 });
  addModal(out, sr, rng, { at: 0.3, freq: 210, partials: PLATE, gain: 0.45, decayScale: 0.35, strike: 0.6, strikeFreq: 2600, darken: 3000 });
  addModal(out, sr, rng, { at: 0.3, freq: 620, partials: KNOCK, gain: 0.3, decayScale: 0.3, strike: 0.3 });
  addNoise(out, sr, rng, { at: 0.3, env: { a: 0.003, d: 0.3 }, color: 'brown', filter: 'lp', freq: 900, gain: 0.3 });
};

const doorOpen: Recipe = function* (out, sr, rng) {
  // A grinding lift (rising band of rough noise) with the chain running, a light clank as it locks up.
  addNoise(out, sr, rng, { env: { a: 0.08, h: 0.3, d: 0.15, shape: 'smooth' }, color: 'brown', filter: 'bp', freq: [0, 260, 0.5, 700], q: 5, gain: 0.45 });
  addGrains(out, sr, rng, { dur: 0.5, rate: [90, 50], grain: [0.005, 0.015], freq: [2000, 6000], q: 10, gain: 0.18, fadeTo: 0.4, pitchTo: 1.2 });
  yield;
  addModal(out, sr, rng, { at: 0.52, freq: 880, partials: PLATE, gain: 0.32, decayScale: 0.25, strike: 0.4, strikeFreq: 4400 });
  addThump(out, sr, { at: 0.52, f0: 160, f1: 90, sweep: 0.03, t60: 0.12, gain: 0.2, drive: 1.2 });
};

const trapdoorReveal: Recipe = function* (out, sr, rng) {
  addCrack(out, sr, rng, { dur: 0.05, hp: 900, gain: 0.8 });
  addModal(out, sr, rng, { freq: 180, partials: KNOCK, gain: 0.6, decayScale: 1.4, strike: 0.5, strikeFreq: 1600, darken: 2200 });
  addThump(out, sr, { f0: 90, f1: 40, sweep: 0.08, t60: 0.55, gain: 0.55, drive: 1.4 });
  yield;
  // Splinters and dust falling into the hollow below.
  addGrains(out, sr, rng, { at: 0.04, dur: 0.7, rate: [80, 10], grain: [0.006, 0.025], freq: [700, 4200], q: 4, gain: 0.26, fadeTo: 0.1, pitchTo: 0.6 });
  addNoise(out, sr, rng, { at: 0.05, env: { a: 0.05, d: 0.7, shape: 'smooth' }, color: 'pink', filter: 'lp', freq: [0, 2400, 0.8, 500], gain: 0.2 });
};

const trapdoorHollow: Recipe = (out, sr, rng, v) => {
  // One footstep whose body rings hollow: a dull knock with a low resonant cavity under it.
  addThump(out, sr, { f0: v === 0 ? 150 : 135, f1: 85, sweep: 0.03, t60: 0.22, gain: 0.5, drive: 1.3 });
  addModal(out, sr, rng, { freq: v === 0 ? 120 : 108, partials: KNOCK, gain: 0.45, decayScale: 1.6, strike: 0.25, strikeFreq: 900, darken: 1200 });
  addNoise(out, sr, rng, { env: { a: 0.002, d: 0.06 }, color: 'brown', filter: 'lp', freq: 1500, gain: 0.25 });
};

const stairsDescend: Recipe = function* (out, sr, rng) {
  // Four steps going down: each later, lower and quieter (the hero descends away from the camera).
  const steps = [0, 0.26, 0.5, 0.72];
  for (let i = 0; i < steps.length; i++) {
    const k = 1 - i * 0.18;
    addThump(out, sr, { at: steps[i], f0: 170 * k, f1: 80 * k, sweep: 0.03, t60: 0.18, gain: 0.5 * k, drive: 1.3 });
    addNoise(out, sr, rng, { at: steps[i], env: { a: 0.002, d: 0.08 }, color: 'pink', filter: 'bp', freq: 1800 * k, q: 1.5, gain: 0.18 * k });
    if (i % 2 === 1) yield;
  }
  // The draught from below.
  addNoise(out, sr, rng, { at: 0.1, env: { a: 0.5, h: 0.2, d: 0.5, shape: 'smooth' }, color: 'brown', filter: 'lp', freq: [0, 300, 1.2, 160], gain: 0.22 });
};

const fontDrink: Recipe = function* (out, sr, rng) {
  addBubbles(out, sr, rng, { times: [0, 0.11, 0.2, 0.34, 0.45], freq: [260, 520], gain: 0.5 });
  yield;
  // The flasks glow full: a soft glassy shimmer rising.
  addModal(out, sr, rng, { at: 0.3, freq: 1320, partials: RING, gain: 0.22, decayScale: 0.8, strike: 0.1 });
  addTone(out, sr, { at: 0.28, env: { a: 0.12, h: 0.1, d: 0.4, shape: 'smooth' }, freq: [0, 660, 0.5, 990], gain: 0.12, wave: 'sine' });
};

const roomBell: Recipe = function* (out, sr, rng) {
  // A distant toll: a dark bell (high partials attenuated) with a slow tail; no transient snap.
  addModal(out, sr, rng, { freq: 196, partials: BELL, gain: 0.55, decayScale: 0.9, strike: 0.12, strikeFreq: 700, darken: 900 });
  yield;
  addNoise(out, sr, rng, { env: { a: 0.3, d: 1.1, shape: 'smooth' }, color: 'brown', filter: 'lp', freq: 220, gain: 0.08 });
};

const thing = { pitchJitter: 0.3, volumeJitter: 0.8, priority: PRIORITY.cue, spatial: true } as const;

export const DUNGEON_SOUNDS = {
  urn_break: sound(urnBreak, { ...thing, duration: 0.6, variations: 2, rate: RATE_MID, level: -6, maxVoices: 1 }),
  chest_open: sound(chestOpen, { ...thing, duration: 0.95, rate: RATE_MID, level: -6, maxVoices: 1, pitchJitter: 0 }),
  // Inc 2 (the Ossuary).
  door_seal: sound(doorSeal, { ...thing, duration: 0.75, rate: RATE_LO, level: -5, maxVoices: 2, pitchJitter: 0.2 }),
  door_open: sound(doorOpen, { ...thing, duration: 0.7, rate: RATE_LO, level: -8, maxVoices: 2, pitchJitter: 0.2 }),
  trapdoor_reveal: sound(trapdoorReveal, { ...thing, duration: 0.8, rate: RATE_MID, level: -4, maxVoices: 1, pitchJitter: 0, priority: PRIORITY.critical }),
  trapdoor_hollow: sound(trapdoorHollow, { ...thing, duration: 0.3, variations: 2, rate: RATE_LO, level: -14, maxVoices: 1, pitchJitter: 0.1 }),
  stairs_descend: sound(stairsDescend, { duration: 1.2, rate: RATE_LO, level: -7, maxVoices: 1, priority: PRIORITY.critical, pitchJitter: 0, volumeJitter: 0, spatial: false }),
  font_drink: sound(fontDrink, { ...thing, duration: 0.9, rate: RATE_LO, level: -8, maxVoices: 1, pitchJitter: 0.1 }),
  room_bell: sound(roomBell, { duration: 1.4, rate: RATE_LO, level: -14, maxVoices: 1, priority: PRIORITY.detail, pitchJitter: 0.05, volumeJitter: 0.5, spatial: false }),
} satisfies Record<string, SoundDef>;
