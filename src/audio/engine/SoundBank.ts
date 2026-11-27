/**
 * SoundBank — owns every baked sound: queues the offline renders, keeps the PCM, and converts it into
 * AudioBuffers once an AudioContext exists.
 *
 * Synthesis does not need an AudioContext, so baking may start before the unlock gesture. Once a
 * context is attached, PCM is turned into AudioBuffers ahead of use (a copy, then the PCM is
 * released): keys baked earlier are converted by a time-sliced job queued on attach, keys baked
 * later are converted as their bake completes. Nothing is converted or rendered on first play
 * unless a sound is requested before its turn (get() then finishes it synchronously). If the
 * device rejects a buffer sample rate, the PCM is resampled to the context rate instead.
 */
import { resampleLinear } from '../dsp/buffer';
import { AMBIENCE_IDS, createAmbienceTask, type AmbienceId } from '../ambience/assets';
import { BAKE_ORDER, SOUNDS } from '../synth/catalog';
import { SoundRender } from '../synth/render';
import type { RenderTask } from '../synth/task';
import type { BakeJob, BakeScheduler } from './BakeScheduler';

export type AssetKey = string;

interface Baked { rate: number; variations: (readonly Float32Array[])[] }

/** Bakes every variation of one key in sequence. */
class KeyBake implements BakeJob {
  private i = 0;
  private task: RenderTask | null = null;
  private readonly outputs: (readonly Float32Array[])[] = [];
  private rate = 0;

  constructor(
    readonly key: AssetKey,
    private readonly count: number,
    private readonly create: (variation: number) => RenderTask,
    private readonly done: (key: AssetKey, baked: Baked) => void,
  ) {}

  step(): boolean {
    if (!this.task) this.task = this.create(this.i);
    if (!this.task.step()) return false;
    this.rate = this.task.rate;
    this.outputs.push(this.task.output());
    this.task = null;
    if (++this.i < this.count) return false;
    this.done(this.key, { rate: this.rate, variations: this.outputs });
    return true;
  }
}

export class SoundBank {
  private readonly pcm = new Map<AssetKey, Baked>();
  private readonly buffers = new Map<AssetKey, AudioBuffer[]>();
  private ctx: BaseAudioContext | null = null;
  private queued = false;
  /** Called when every variation of a key has been baked. */
  onReady: ((key: AssetKey) => void) | null = null;

  constructor(private readonly scheduler: BakeScheduler) {}

  /** Queue every catalogue sound (urgent first) and then the ambience assets. Idempotent. */
  queueAll(): void {
    if (this.queued) return;
    this.queued = true;
    const done = this.store;
    for (const id of BAKE_ORDER) {
      const def = SOUNDS[id];
      this.scheduler.enqueue(new KeyBake(id, def.variations, (v) => new SoundRender(id, def, v), done));
    }
    for (const id of AMBIENCE_IDS) {
      this.scheduler.enqueue(new KeyBake(id, 1, () => createAmbienceTask(id), done));
    }
  }

  /** Bind to an AudioContext; buffers are created from now on (already baked PCM in the background). */
  attach(ctx: BaseAudioContext): void {
    if (this.ctx === ctx) return;
    this.ctx = ctx;
    this.buffers.clear();
    if (this.pcm.size > 0) this.scheduler.enqueue(new ConvertJob(this));
  }

  /** Keys baked but not yet converted to AudioBuffers. */
  get unconverted(): number { return this.pcm.size; }

  /** Convert one baked key to AudioBuffers (no-op without a context). Returns false when none is left. */
  convertNext(): boolean {
    if (!this.ctx) return false;
    const next = this.pcm.keys().next();
    if (next.done) return false;
    this.get(next.value, false);
    return this.pcm.size > 0;
  }

  isBaked(key: AssetKey): boolean {
    return this.pcm.has(key) || this.buffers.has(key);
  }

  /**
   * AudioBuffers for every variation of `key`, or null when unavailable. With `bakeNow`, a sound that
   * is still queued is rendered synchronously (catalogue sounds are a few milliseconds at most).
   */
  get(key: AssetKey, bakeNow = true): readonly AudioBuffer[] | null {
    const ready = this.buffers.get(key);
    if (ready) return ready;
    if (!this.ctx) return null;
    if (!this.pcm.has(key) && bakeNow) {
      this.scheduler.flush(key);
      // A bake that completes with a context attached is converted on completion (see store).
      const converted = this.buffers.get(key);
      if (converted) return converted;
    }
    const baked = this.pcm.get(key);
    if (!baked) return null;
    const list = baked.variations.map((channels) => toAudioBuffer(this.ctx as BaseAudioContext, channels, baked.rate));
    this.buffers.set(key, list);
    this.pcm.delete(key);
    return list;
  }

  /** First buffer of an ambience asset, if baked. Never bakes synchronously. */
  ambience(id: AmbienceId): AudioBuffer | null {
    const list = this.get(id, false);
    return list && list.length > 0 ? list[0] : null;
  }

  private readonly store = (key: AssetKey, baked: Baked): void => {
    this.pcm.set(key, baked);
    // With a context, convert right away (inside the same bake slice) so first play never copies.
    if (this.ctx) this.get(key, false);
    this.onReady?.(key);
  };
}

/** Converts already-baked PCM to AudioBuffers, one key per step (queued when a context attaches). */
class ConvertJob implements BakeJob {
  readonly key = '__convert__';
  constructor(private readonly bank: SoundBank) {}
  step(): boolean { return !this.bank.convertNext(); }
}

/** Copy PCM channels into an AudioBuffer, resampling if the device rejects the bake sample rate. */
export function toAudioBuffer(ctx: BaseAudioContext, channels: readonly Float32Array[], rate: number): AudioBuffer {
  const n = Math.max(1, channels.length);
  let data = channels;
  let r = rate;
  let buf: AudioBuffer;
  try {
    buf = ctx.createBuffer(n, Math.max(1, data[0]?.length ?? 1), r);
  } catch {
    r = ctx.sampleRate;
    data = channels.map((c) => resampleLinear(c, rate, r));
    buf = ctx.createBuffer(n, Math.max(1, data[0]?.length ?? 1), r);
  }
  for (let c = 0; c < data.length; c++) buf.getChannelData(c).set(data[c]);
  return buf;
}
