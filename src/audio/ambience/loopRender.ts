/**
 * Chunked offline renders of seamless ambience loops (RenderTask implementations).
 *
 *  - LoopRender: drives a StreamGen through a pre-roll (filters settle; discarded), then the loop plus
 *    a cross-fade tail, `chunk` samples per step. Noise-based material is made seamless by an
 *    equal-power cross-fade of the tail into the head; periodic material uses no cross-fade.
 *  - DrumLoopRender: the ritual drum pattern (two bars at ~70 bpm). Hits are rendered with the impact
 *    layers a few per step into an oversized buffer whose ringing tail is folded back onto the start,
 *    so the last beat's decay continues seamlessly into the first.
 */
import { foldLoopTail, loopCrossfade, normalizeLoudness } from '../dsp/buffer';
import type { Noise } from '../dsp/random';
import { addNoise } from '../synth/layers/noise';
import { addThump } from '../synth/layers/tonal';
import type { RenderTask } from '../synth/task';
import type { StreamGen } from './streams';

const DEFAULT_CHUNK = 4096;
/** Loop peaks stay below this; the bed sits well under the effects. */
const LOOP_CEILING = 0.9;

export interface LoopSpec {
  rate: number;
  /** Loop length in samples. */
  length: number;
  /** Cross-fade length in samples (0 for periodic material). */
  xfade: number;
  /** Discarded warm-up samples. */
  preroll: number;
  /** Short-term RMS target for loudness normalisation. */
  targetRms: number;
}

export class LoopRender implements RenderTask {
  private readonly bufs: Float32Array[] = [];
  private readonly scratch: Float32Array[] = [];
  private pos: number;
  private result: Float32Array[] | null = null;

  constructor(private readonly gen: StreamGen, private readonly spec: LoopSpec, private readonly chunk = DEFAULT_CHUNK) {
    for (let c = 0; c < gen.channels; c++) {
      this.bufs.push(new Float32Array(spec.length + spec.xfade));
      this.scratch.push(new Float32Array(Math.min(chunk, Math.max(1, spec.preroll))));
    }
    this.pos = -spec.preroll;
  }

  get rate(): number { return this.spec.rate; }

  step(): boolean {
    if (this.result) return true;
    const total = this.spec.length + this.spec.xfade;
    if (this.pos < 0) {
      const count = Math.min(this.chunk, -this.pos, this.scratch[0].length);
      this.gen.fill(this.scratch, 0, this.pos, count);
      this.pos += count;
      return false;
    }
    if (this.pos < total) {
      const count = Math.min(this.chunk, total - this.pos);
      this.gen.fill(this.bufs, this.pos, this.pos, count);
      this.pos += count;
      if (this.pos < total) return false;
    }
    const { length, xfade, rate, targetRms } = this.spec;
    const out = this.bufs.map((b) => (xfade > 0 ? loopCrossfade(b, length, xfade) : b.slice(0, length)));
    normalizeLoudness(out, rate, targetRms, LOOP_CEILING);
    this.result = out;
    return true;
  }

  output(): readonly Float32Array[] { return this.result ?? []; }
}

/** Beats per minute of the combat drum. */
export const DRUM_BPM = 70;
/** Beats in the drum loop (two bars of 4/4). */
export const DRUM_BEATS = 8;

type DrumKind = 'low' | 'mid' | 'ghost';
/** [beat, velocity, kind]: doom … doom-doom, a ritual pulse with a lilt in the second bar. */
const DRUM_PATTERN: readonly (readonly [number, number, DrumKind])[] = [
  [0, 1, 'low'], [1.5, 0.35, 'ghost'], [2, 0.7, 'mid'], [3, 0.6, 'low'], [3.5, 0.45, 'low'],
  [4, 1, 'low'], [5.5, 0.35, 'ghost'], [6, 0.7, 'mid'], [6.75, 0.3, 'ghost'], [7, 0.75, 'low'], [7.5, 0.5, 'mid'],
];
const HITS_PER_STEP = 3;
const DRUM_TAIL_SECONDS = 1.4;

export function drumLoopLength(rate: number): number {
  return Math.round(((DRUM_BEATS * 60) / DRUM_BPM) * rate);
}

export class DrumLoopRender implements RenderTask {
  private readonly buf: Float32Array;
  private readonly loopLen: number;
  private next = 0;
  private result: Float32Array[] | null = null;

  constructor(readonly rate: number, private readonly rng: Noise, private readonly targetRms: number) {
    this.loopLen = drumLoopLength(rate);
    this.buf = new Float32Array(this.loopLen + Math.round(DRUM_TAIL_SECONDS * rate));
  }

  step(): boolean {
    if (this.result) return true;
    const beat = 60 / DRUM_BPM;
    for (let i = 0; i < HITS_PER_STEP && this.next < DRUM_PATTERN.length; i++, this.next++) {
      const [b, vel, kind] = DRUM_PATTERN[this.next];
      this.hit(b * beat, vel, kind);
    }
    if (this.next < DRUM_PATTERN.length) return false;
    const loop = foldLoopTail(this.buf, this.loopLen);
    normalizeLoudness([loop], this.rate, this.targetRms, LOOP_CEILING);
    this.result = [loop];
    return true;
  }

  output(): readonly Float32Array[] { return this.result ?? []; }

  private hit(at: number, vel: number, kind: DrumKind): void {
    const { buf, rate, rng } = this;
    const low = kind === 'low';
    const f0 = (low ? 92 : kind === 'mid' ? 125 : 140) * rng.vary(0.03);
    const f1 = low ? 50 : 72;
    addThump(buf, rate, { at, f0, f1, sweep: 0.05, t60: low ? 0.95 : 0.5, gain: vel, drive: 1.7 });
    addNoise(buf, rate, rng, { at, env: { a: 0.001, d: 0.12 }, color: 'pink', filter: 'bp', freq: low ? 180 : 260, q: 1, gain: 0.35 * vel });
    addNoise(buf, rate, rng, { at, env: { a: 0.0005, d: 0.03 }, filter: 'bp', freq: 900 * rng.vary(0.1), q: 1.5, gain: 0.12 * vel });
  }
}
