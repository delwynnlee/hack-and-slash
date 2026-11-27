/**
 * Mixer graph:  effects bus ─┐
 *                            ├─► limiter (DynamicsCompressor) ─► master gain ─► destination
 *              ambience bus ─┘
 *
 * Volumes come from Settings through a square-law fader curve and change with short ramps (no zipper
 * noise). The limiter catches stacked impacts so a crowded fight never clips harshly.
 */
import type { Settings } from '../../app/contracts';
import { volumeToGain } from '../policy/levels';

/** Fader ramp time constant (seconds). */
const RAMP_TC = 0.04;

export class Mixer {
  readonly sfx: GainNode;
  readonly ambience: GainNode;
  readonly master: GainNode;
  private readonly limiter: DynamicsCompressorNode;

  constructor(private readonly ctx: BaseAudioContext, settings: Settings) {
    this.sfx = ctx.createGain();
    this.ambience = ctx.createGain();
    this.master = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    const now = ctx.currentTime;
    this.limiter.threshold.setValueAtTime(-6, now);
    this.limiter.knee.setValueAtTime(4, now);
    this.limiter.ratio.setValueAtTime(12, now);
    this.limiter.attack.setValueAtTime(0.002, now);
    this.limiter.release.setValueAtTime(0.18, now);
    this.sfx.connect(this.limiter);
    this.ambience.connect(this.limiter);
    this.limiter.connect(this.master);
    this.master.connect(ctx.destination);
    this.apply(settings, false);
  }

  /** Apply volume settings, ramped unless `ramp` is false. */
  apply(s: Settings, ramp = true): void {
    const now = this.ctx.currentTime;
    set(this.master.gain, volumeToGain(s.masterVolume), now, ramp);
    set(this.sfx.gain, volumeToGain(s.sfxVolume), now, ramp);
    set(this.ambience.gain, volumeToGain(s.ambienceVolume), now, ramp);
  }

  dispose(): void {
    this.sfx.disconnect();
    this.ambience.disconnect();
    this.limiter.disconnect();
    this.master.disconnect();
  }
}

function set(param: AudioParam, value: number, now: number, ramp: boolean): void {
  param.cancelScheduledValues(now);
  if (ramp) param.setTargetAtTime(value, now, RAMP_TC);
  else param.setValueAtTime(value, now);
}
