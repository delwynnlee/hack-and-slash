/**
 * Offline rendering of catalogue sounds into PCM (pure: runs in node for tests and on the main thread
 * in time slices in the browser).
 *
 * Pipeline: zeroed buffer → recipe → DC removal → loudness normalisation (loudest 50 ms window to
 * TARGET_RMS, peaks capped at CEILING) → mix level → click-free edges. The seed depends only on the
 * sound id and variation index, so output is deterministic.
 *
 * `SoundRender` performs that pipeline incrementally (one recipe chunk per `step()`, see Recipe);
 * `renderSound` runs it to completion.
 */
import { hashString } from '../../core/rng';
import { fadeEdges, normalizeLoudness, scaleBuffer } from '../dsp/buffer';
import { DcBlocker } from '../dsp/filters';
import { Noise } from '../dsp/random';
import { dbToGain } from '../policy/levels';
import type { RenderTask } from './task';
import type { SoundDef } from './types';

/** Short-term RMS target before the per-sound mix level (≈ −12 dBFS). */
export const TARGET_RMS = 0.25;
/** Peak ceiling before the mix level, leaving headroom for the master limiter. */
export const CEILING = 0.95;

export function seedFor(id: string, variation: number): number {
  return (hashString(id) ^ Math.imul(variation + 1, 0x9e3779b1)) >>> 0;
}

/** Incremental render of one variation of one sound. */
export class SoundRender implements RenderTask {
  /** Finished PCM once `step()` has returned true. */
  result: Float32Array | null = null;
  private readonly out: Float32Array;
  private iter: Iterator<unknown> | null = null;
  private started = false;

  constructor(readonly id: string, private readonly def: SoundDef, readonly variation: number) {
    this.out = new Float32Array(Math.max(1, Math.ceil(def.duration * def.rate)));
  }

  get rate(): number { return this.def.rate; }

  output(): readonly Float32Array[] { return this.result ? [this.result] : []; }

  /** Advance by one chunk. Returns true when `result` is ready. */
  step(): boolean {
    if (this.result) return true;
    if (!this.started) {
      this.started = true;
      const it = this.def.render(this.out, this.def.rate, new Noise(seedFor(this.id, this.variation)), this.variation);
      if (it) this.iter = it;
    }
    if (this.iter && !this.iter.next().done) return false;
    this.iter = null;
    finishSound(this.out, this.def.rate, this.def.level);
    this.result = this.out;
    return true;
  }
}

export function renderSound(id: string, def: SoundDef, variation: number): Float32Array {
  const job = new SoundRender(id, def, variation);
  while (!job.step()) { /* render every chunk */ }
  return job.result as Float32Array;
}

/** Post-process a rendered sound in place (see module doc). */
export function finishSound(out: Float32Array, sr: number, levelDb: number): void {
  const dc = new DcBlocker();
  for (let i = 0; i < out.length; i++) out[i] = dc.process(out[i]);
  normalizeLoudness([out], sr, TARGET_RMS, CEILING);
  scaleBuffer(out, dbToGain(Math.min(0, levelDb)));
  fadeEdges(out, sr, 0.0005, Math.min(0.04, (out.length / sr) * 0.15));
}
