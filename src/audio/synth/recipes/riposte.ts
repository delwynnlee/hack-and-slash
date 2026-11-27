/**
 * Recipe: the Riposte cue (perfect dodge, D2) — a bright metallic "shing" when a Grave Step rolls
 * through a blow: a rising blade scrape, a ringing high strike (G6) with a softer fifth above it,
 * and a light body knock. Not an SfxId of the simulation contract: the router plays it on the
 * FxEvent `{ type: 'riposte', phase: 'ready' }` (engine/fxRouting.ts). Centred and high priority, so
 * a hit splat never steals it.
 */
import { addNoise } from '../layers/noise';
import { addModal, RING } from '../layers/modal';
import { addThump } from '../layers/tonal';
import { PRIORITY, RATE_HI, sound, type Recipe, type SoundDef } from '../types';

const riposteRing: Recipe = (out, sr, rng) => {
  addNoise(out, sr, rng, { env: { a: 0.006, d: 0.07 }, filter: 'bp', freq: [0, 2400, 0.07, 7200], q: 2.4, gain: 0.32 });
  addModal(out, sr, rng, { at: 0.014, freq: 1568, partials: RING, gain: 0.75, decayScale: 0.9, strike: 0.3, strikeFreq: 6500 });
  addModal(out, sr, rng, { at: 0.022, freq: 2349.3, partials: RING, gain: 0.3, decayScale: 0.65, strike: 0 });
  addThump(out, sr, { at: 0.012, f0: 240, f1: 120, sweep: 0.03, t60: 0.12, gain: 0.22, drive: 1.2 });
};

export const RIPOSTE_SOUNDS = {
  cue_riposte: sound(riposteRing, {
    duration: 1.1, rate: RATE_HI, level: -5, maxVoices: 1, priority: PRIORITY.cue, pitchJitter: 0.15, volumeJitter: 0.4, spatial: false,
  }),
} satisfies Record<string, SoundDef>;
