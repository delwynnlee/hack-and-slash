/**
 * Ambience asset registry: the baked loops and one-shots of the crypt bed, with their bake settings.
 *
 *  amb_wind    stereo 12 s loop @ 12 kHz   low wind, wandering filter, howl, gusts
 *  amb_drone   stereo 16 s loop @ 11 kHz   dark detuned pad (periodic, no cross-fade)
 *  amb_crackle mono    7 s loop @ 22 kHz   faint brazier crackle
 *  amb_drum    mono   ~6.9 s loop @ 16 kHz two bars of ritual drum at ~70 bpm (combat layer)
 *  amb_bell    mono    7.5 s one-shot      distant bell toll, scheduled at long random intervals
 *
 * Loop lengths are whole samples; low sample rates keep the bed around 4 MB of PCM.
 */
import { hashString } from '../../core/rng';
import { Noise } from '../dsp/random';
import { addModal, BELL } from '../synth/layers/modal';
import { SoundRender } from '../synth/render';
import type { RenderTask } from '../synth/task';
import { RATE_LO, sound, type Recipe } from '../synth/types';
import { DrumLoopRender, LoopRender } from './loopRender';
import { CrackleGen, DroneGen, WindGen } from './streams';

export type AmbienceId = 'amb_wind' | 'amb_drone' | 'amb_crackle' | 'amb_drum' | 'amb_bell';

/** Bake order: the bed itself first, then the combat drum, then the bell. */
export const AMBIENCE_IDS: readonly AmbienceId[] = ['amb_wind', 'amb_drone', 'amb_crackle', 'amb_drum', 'amb_bell'];

const WIND_RATE = 12000;
const WIND_SECONDS = 12;
const DRONE_RATE = 11025;
const DRONE_SECONDS = 16;
const CRACKLE_RATE = 22050;
const CRACKLE_SECONDS = 7;
const BED_RMS = 0.2;

const bellToll: Recipe = (out, sr, rng) => {
  addModal(out, sr, rng, { freq: 146.83, partials: BELL, gain: 1, darken: 1400, strike: 0.25, strikeFreq: 500 });
};

export const BELL_TOLL = sound(bellToll, { duration: 7.5, rate: RATE_LO, level: -3, spatial: false });

export function createAmbienceTask(id: AmbienceId): RenderTask {
  const rng = new Noise(hashString(id));
  switch (id) {
    case 'amb_wind':
      return new LoopRender(new WindGen(WIND_RATE, WIND_SECONDS, rng), {
        rate: WIND_RATE, length: WIND_RATE * WIND_SECONDS, xfade: Math.round(1.5 * WIND_RATE), preroll: Math.round(0.2 * WIND_RATE), targetRms: BED_RMS,
      });
    case 'amb_drone':
      return new LoopRender(new DroneGen(DRONE_RATE, DRONE_SECONDS, rng), {
        rate: DRONE_RATE, length: DRONE_RATE * DRONE_SECONDS, xfade: 0, preroll: Math.round(0.5 * DRONE_RATE), targetRms: BED_RMS,
      });
    case 'amb_crackle':
      return new LoopRender(new CrackleGen(CRACKLE_RATE, rng), {
        rate: CRACKLE_RATE, length: CRACKLE_RATE * CRACKLE_SECONDS, xfade: Math.round(0.4 * CRACKLE_RATE), preroll: Math.round(0.05 * CRACKLE_RATE), targetRms: BED_RMS,
      });
    case 'amb_drum':
      return new DrumLoopRender(RATE_LO, rng, 0.25);
    case 'amb_bell':
      return new SoundRender(id, BELL_TOLL, 0);
  }
}
