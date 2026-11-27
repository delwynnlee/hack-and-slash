/**
 * AudioEngine lifecycle on iOS-like contexts: recovery after an OS interruption ('interrupted' /
 * 'suspended' without the app asking), no recovery while the app itself is suspended, and run-start
 * preparation that leaves nothing to synthesise or convert during a fight.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { AudioEngine } from '../src/audio/AudioEngine';

class Param {
  value = 1;
  setValueAtTime(v: number): this { this.value = v; return this; }
  setTargetAtTime(v: number): this { this.value = v; return this; }
  cancelScheduledValues(): this { return this; }
  linearRampToValueAtTime(v: number): this { this.value = v; return this; }
}
class Node {
  connect<T>(n: T): T { return n; }
  disconnect(): void {}
}
class Gain extends Node { gain = new Param(); }
class Panner extends Node { pan = new Param(); }
class Comp extends Node { threshold = new Param(); knee = new Param(); ratio = new Param(); attack = new Param(); release = new Param(); }
class Buffer {
  private readonly data: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(c: number): Float32Array { return this.data[c]; }
}
class Source extends Node {
  buffer: Buffer | null = null; playbackRate = new Param(); loop = false; onended: (() => void) | null = null;
  start(): void {}
  stop(): void {}
}

type State = 'suspended' | 'running' | 'interrupted' | 'closed';

class IosContext {
  static last: IosContext | null = null;
  state: State = 'suspended';
  onstatechange: (() => void) | null = null;
  currentTime = 0;
  readonly sampleRate = 48000;
  readonly destination = new Node();
  resumes = 0;
  buffersCreated = 0;
  /** While true, resume() leaves the context interrupted (the call is still going on). */
  interruptionActive = false;
  constructor() { IosContext.last = this; }
  createGain(): Gain { return new Gain(); }
  createStereoPanner(): Panner { return new Panner(); }
  createDynamicsCompressor(): Comp { return new Comp(); }
  createBuffer(ch: number, len: number, rate: number): Buffer { this.buffersCreated++; return new Buffer(ch, len, rate); }
  createBufferSource(): Source { return new Source(); }
  resume(): Promise<void> {
    this.resumes++;
    if (!this.interruptionActive && this.state !== 'closed') this.set('running');
    return Promise.resolve();
  }
  suspend(): Promise<void> { this.set('suspended'); return Promise.resolve(); }
  close(): Promise<void> { this.set('closed'); return Promise.resolve(); }
  /** OS-driven state change (fires statechange like WebKit). */
  set(s: State): void {
    if (s === this.state) return;
    this.state = s;
    this.onstatechange?.();
  }
}

const ctx = (): IosContext => IosContext.last as IosContext;

beforeEach(() => {
  vi.useFakeTimers();
  IosContext.last = null;
  vi.stubGlobal('window', { AudioContext: IosContext });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('AudioEngine interruption recovery', () => {
  it('resumes by itself after an interruption ends in "suspended"', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    expect(audio.running).toBe(true);
    const c = ctx();
    c.interruptionActive = true;
    c.set('interrupted');
    expect(audio.contextState).toBe('interrupted');
    vi.advanceTimersByTime(300);
    expect(c.state).toBe('interrupted'); // still in the call: resume() stays pending
    c.interruptionActive = false;
    c.set('suspended'); // call ended, WebKit did not auto-resume
    vi.advanceTimersByTime(5000);
    expect(c.state).toBe('running');
    expect(audio.running).toBe(true);
    audio.dispose();
  });

  it('gives up after a few tries and leaves the rest to the next gesture (unlock)', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    c.interruptionActive = true;
    c.set('interrupted');
    vi.advanceTimersByTime(60_000);
    const tries = c.resumes;
    vi.advanceTimersByTime(60_000);
    expect(c.resumes).toBe(tries);
    c.interruptionActive = false;
    audio.unlock(); // a tap
    expect(c.state).toBe('running');
    audio.dispose();
  });

  it('does not fight its own suspend() while the page is hidden; resume() restores sound', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    audio.suspend();
    expect(c.state).toBe('suspended');
    const before = c.resumes;
    vi.advanceTimersByTime(10_000);
    expect(c.resumes).toBe(before);
    audio.unlock(); // a gesture while hidden-then-shown race: still suspended by the app
    expect(c.state).toBe('suspended');
    audio.resume();
    expect(c.state).toBe('running');
    audio.dispose();
  });

  it('stops retrying once disposed', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    c.interruptionActive = true;
    c.set('interrupted');
    audio.dispose();
    const r = c.resumes;
    vi.advanceTimersByTime(10_000);
    expect(c.resumes).toBe(r);
  });
});

describe('AudioEngine.prepareForRun', () => {
  it('finishes every bake and conversion so nothing is rendered or copied mid-fight', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    expect(audio.pendingBakes).toBeGreaterThan(0);
    audio.prepareForRun(); // (fake timers freeze the clock, so its returned ms are not checked)
    expect(audio.pendingBakes).toBe(0);
    const c = ctx();
    const created = c.buffersCreated;
    audio.startAmbience();
    audio.handleFx([{ type: 'sfx', id: 'wave_start' }, { type: 'sfx', id: 'hit_flesh', pos: { x: 0, y: 0 } }]);
    expect(c.buffersCreated).toBe(created); // already AudioBuffers
    expect(audio.prepareForRun()).toBe(0); // second run start: free
    audio.dispose();
  });

  it('converts sounds baked before the unlock in the background once a context exists', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.bakeAllNow(); // baked on the title, before any gesture
    expect(audio.pendingBakes).toBeGreaterThan(0); // PCM waiting for a context
    audio.unlock();
    vi.advanceTimersByTime(5000); // time-sliced conversion job
    expect(audio.pendingBakes).toBe(0);
    audio.dispose();
  });
});
