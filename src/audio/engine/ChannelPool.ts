/**
 * Pooled voice channels: each channel is a GainNode → StereoPannerNode pair, built once and connected
 * to the effects bus. Playing a sound only creates the (one-shot, unavoidable) AudioBufferSourceNode.
 *
 * A channel is free once its `busyUntil` time has passed. Stolen voices fade out over a few
 * milliseconds (no click) while the pool keeps spare channels for the newcomer; only if every channel
 * is busy is the one finishing soonest cut hard.
 */

/** Fade time constant when a voice is stolen (seconds). */
const RELEASE_TC = 0.006;
/** A stolen voice is stopped this long after its fade starts. */
const RELEASE_STOP = 0.04;
/** Safety margin after a voice's natural end before its channel is reused. */
const END_MARGIN = 0.02;

export class Channel {
  readonly gain: GainNode;
  readonly panner: StereoPannerNode | null;
  private source: AudioBufferSourceNode | null = null;
  busyUntil = 0;

  constructor(private readonly ctx: BaseAudioContext, dest: AudioNode) {
    this.gain = ctx.createGain();
    this.panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (this.panner) {
      this.gain.connect(this.panner);
      this.panner.connect(dest);
    } else {
      this.gain.connect(dest);
    }
  }

  /** Start `buffer` at `when` with playback `rate`, linear `level` and `pan`. Returns the end time. */
  play(buffer: AudioBuffer, rate: number, level: number, pan: number, when: number): number {
    this.detach(when);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(this.gain);
    const g = this.gain.gain;
    g.cancelScheduledValues(when);
    g.setValueAtTime(level, when);
    if (this.panner) {
      this.panner.pan.cancelScheduledValues(when);
      this.panner.pan.setValueAtTime(pan, when);
    }
    src.start(when);
    this.source = src;
    const end = when + buffer.duration / rate;
    this.busyUntil = end + END_MARGIN;
    return end;
  }

  /** Fade out quickly and stop (voice stolen). */
  release(now: number): void {
    const g = this.gain.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0, now, RELEASE_TC);
    if (this.source) {
      try { this.source.stop(now + RELEASE_STOP); } catch { /* already stopped */ }
    }
    this.busyUntil = now + RELEASE_STOP + 0.005;
  }

  /** Stop and disconnect the previous source, if any. */
  private detach(when: number): void {
    const old = this.source;
    if (!old) return;
    this.source = null;
    try { old.stop(when); } catch { /* already stopped */ }
    old.disconnect();
  }

  dispose(): void {
    this.detach(0);
    this.gain.disconnect();
    this.panner?.disconnect();
  }
}

export class ChannelPool {
  private readonly channels: Channel[] = [];

  constructor(ctx: BaseAudioContext, dest: AudioNode, size: number) {
    for (let i = 0; i < size; i++) this.channels.push(new Channel(ctx, dest));
  }

  get size(): number { return this.channels.length; }

  /** A free channel, else the one that frees up soonest (it will be cut). */
  acquire(now: number): Channel {
    let best = this.channels[0];
    for (const c of this.channels) {
      if (c.busyUntil <= now) return c;
      if (c.busyUntil < best.busyUntil) best = c;
    }
    return best;
  }

  /** Fade out every playing voice. */
  releaseAll(now: number): void {
    for (const c of this.channels) if (c.busyUntil > now) c.release(now);
  }

  dispose(): void {
    for (const c of this.channels) c.dispose();
    this.channels.length = 0;
  }
}
