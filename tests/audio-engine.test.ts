import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { AudioEngine, GLOBAL_VOICES } from '../src/audio/AudioEngine';
import { SOUNDS } from '../src/audio/synth/catalog';
import type { FxEvent, SfxId } from '../src/sim/types';

// ───────────── minimal WebAudio fake (records what the engine asks for) ─────────────

class FakeParam {
  value: number;
  readonly calls: [string, number, number][] = [];
  constructor(v: number) { this.value = v; }
  setValueAtTime(v: number, t: number): this { this.calls.push(['set', v, t]); this.value = v; return this; }
  setTargetAtTime(v: number, t: number): this { this.calls.push(['target', v, t]); this.value = v; return this; }
  cancelScheduledValues(t: number): this { this.calls.push(['cancel', 0, t]); return this; }
  linearRampToValueAtTime(v: number, t: number): this { this.calls.push(['ramp', v, t]); this.value = v; return this; }
}

class FakeNode {
  outputs: FakeNode[] = [];
  connect<T extends FakeNode>(n: T): T { this.outputs.push(n); return n; }
  disconnect(): void { this.outputs = []; }
}
class FakeGain extends FakeNode { gain = new FakeParam(1); }
class FakePanner extends FakeNode { pan = new FakeParam(0); }
class FakeCompressor extends FakeNode {
  threshold = new FakeParam(-24); knee = new FakeParam(30); ratio = new FakeParam(12); attack = new FakeParam(0.003); release = new FakeParam(0.25);
}
class FakeBuffer {
  private readonly data: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(c: number): Float32Array { return this.data[c]; }
}
class FakeSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  playbackRate = new FakeParam(1);
  loop = false;
  onended: (() => void) | null = null;
  started: { when: number; offset?: number } | null = null;
  stoppedAt: number | null = null;
  start(when = 0, offset?: number): void {
    if (this.started) throw new Error('InvalidStateError: start called twice');
    this.started = { when, offset };
  }
  stop(when = 0): void {
    if (!this.started) throw new Error('InvalidStateError: stop before start');
    this.stoppedAt = when;
  }
}

class FakeContext {
  static last: FakeContext | null = null;
  static created = 0;
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  currentTime = 0;
  readonly sampleRate = 48000;
  readonly destination = new FakeNode();
  readonly sources: FakeSource[] = [];
  readonly gains: FakeGain[] = [];
  resumes = 0;
  suspends = 0;
  constructor() { FakeContext.last = this; FakeContext.created++; }
  createGain(): FakeGain { const g = new FakeGain(); this.gains.push(g); return g; }
  createStereoPanner(): FakePanner { return new FakePanner(); }
  createDynamicsCompressor(): FakeCompressor { return new FakeCompressor(); }
  createBuffer(ch: number, len: number, rate: number): FakeBuffer { return new FakeBuffer(ch, len, rate); }
  createBufferSource(): FakeSource { const s = new FakeSource(); this.sources.push(s); return s; }
  resume(): Promise<void> { this.resumes++; if (this.state !== 'closed') this.state = 'running'; return Promise.resolve(); }
  suspend(): Promise<void> { this.suspends++; this.state = 'suspended'; return Promise.resolve(); }
  close(): Promise<void> { this.state = 'closed'; return Promise.resolve(); }
}

function ctx(): FakeContext {
  if (!FakeContext.last) throw new Error('no context');
  return FakeContext.last;
}

/** Sources created by catalogue playback (excludes the one-sample unlock buffer and ambience loops). */
const sfxSources = (c: FakeContext): FakeSource[] => c.sources.filter((s) => s.buffer !== null && s.buffer.length > 1 && !s.loop);

/** Pan value of the channel a source plays through: source → gain → panner. */
function panOf(src: FakeSource): number {
  const gain = src.outputs[0] as FakeGain;
  return (gain.outputs[0] as FakePanner).pan.value;
}
function levelOf(src: FakeSource): number {
  return (src.outputs[0] as FakeGain).gain.value;
}

const sfx = (id: SfxId, pos?: { x: number; y: number }): FxEvent => ({ type: 'sfx', id, pos });

beforeEach(() => {
  vi.useFakeTimers();
  // Fake Date starts at the real clock unless pinned; the engine's default jitter seed reads it.
  vi.setSystemTime(0);
  FakeContext.last = null;
  FakeContext.created = 0;
  vi.stubGlobal('window', { AudioContext: FakeContext });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('AudioEngine', () => {
  it('stays silent until unlocked, then creates one context, primes it and resumes it', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.handleFx([sfx('hit_flesh', { x: 0, y: 0 })]);
    expect(FakeContext.created).toBe(0);
    audio.unlock();
    const c = ctx();
    expect(c.sources[0].buffer?.length).toBe(1);
    expect(c.sources[0].started).not.toBeNull();
    expect(c.state).toBe('running');
    expect(audio.running).toBe(true);
    audio.unlock();
    expect(FakeContext.created).toBe(1);
    audio.dispose();
    expect(c.state).toBe('closed');
  });

  it('plays sfx from pooled channels, panned and attenuated relative to the listener', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    audio.setListener({ x: 10, y: 10 });
    const playAt = (t: number, pos: { x: number; y: number }) => {
      c.currentTime = t;
      audio.handleFx([sfx('hit_flesh', pos)]);
      const src = sfxSources(c).at(-1) as FakeSource;
      return { src, pan: panOf(src), level: levelOf(src) };
    };
    // 8 u away: distance gain 0.645 (−3.8 dB) exceeds the ±1.2 dB per-play volume jitter of both
    // sounds, so "centre is louder" holds for every jitter roll, not just for a lucky seed.
    const right = playAt(0, { x: 18, y: 10 });
    const left = playAt(1, { x: 10, y: 15 });
    const centre = playAt(2, { x: 10, y: 10 });
    expect(sfxSources(c)).toHaveLength(3);
    expect(right.src.started?.when).toBe(0);
    expect(centre.src.started?.when).toBe(2);
    expect(right.pan).toBeGreaterThan(0.2);
    expect(left.pan).toBeLessThan(-0.2);
    expect(centre.pan).toBe(0);
    expect(centre.level).toBeGreaterThan(right.level);
    // The attenuation itself: right/centre is distanceGain(8 u) within the two jitters (±2.4 dB).
    const ratio = right.level / centre.level;
    expect(ratio).toBeGreaterThan(0.645 * 10 ** (-2.4 / 20));
    expect(ratio).toBeLessThan(0.645 * 10 ** (2.4 / 20));
    // Finished voices are disconnected when their channel is reused.
    expect(right.src.outputs).toHaveLength(0);
    // Playback rate carries the per-play pitch jitter (±1.2 semitones for flesh hits).
    for (const { src: s } of [right, left, centre]) {
      expect(s.playbackRate.value).toBeGreaterThan(0.93);
      expect(s.playbackRate.value).toBeLessThan(1.08);
    }
    audio.dispose();
  });

  it('per-play jitter is reproducible from an injected seed and independent of the clock', () => {
    const levels = (seed: number, clock: number): number[] => {
      vi.setSystemTime(clock);
      const audio = new AudioEngine(DEFAULT_SETTINGS, { seed });
      audio.unlock();
      const c = ctx();
      audio.setListener({ x: 0, y: 0 });
      const out: number[] = [];
      for (let i = 0; i < 4; i++) {
        c.currentTime = i;
        audio.handleFx([sfx('hit_flesh', { x: 0, y: 0 })]);
        out.push(levelOf(sfxSources(c).at(-1) as FakeSource));
      }
      audio.dispose();
      return out;
    };
    const a = levels(42, 0);
    expect(levels(42, 1_795_780_800_010)).toEqual(a);
    expect(levels(43, 0)).not.toEqual(a);
  });

  it('culls sounds beyond hearing range and plays unpositioned cues centred', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    audio.handleFx([sfx('hit_bone', { x: 60, y: 0 })]);
    expect(sfxSources(c)).toHaveLength(0);
    audio.handleFx([sfx('wave_start', { x: 60, y: 0 })]);
    const [cue] = sfxSources(c);
    expect(panOf(cue)).toBe(0);
    expect(levelOf(cue)).toBe(1);
    audio.dispose();
  });

  it('limits concurrent voices per sound, stealing the oldest', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    for (let i = 0; i < 7; i++) {
      c.currentTime = i * 0.05;
      audio.handleFx([sfx('hit_flesh', { x: 0, y: 0 })]);
    }
    const srcs = sfxSources(c);
    expect(srcs).toHaveLength(7);
    const max = SOUNDS.hit_flesh.maxVoices;
    const stolen = srcs.filter((s) => s.stoppedAt !== null);
    expect(stolen).toHaveLength(7 - max);
    expect(stolen).toEqual(srcs.slice(0, 7 - max));
    audio.dispose();
  });

  it('stacks identical sounds in the same instant at most twice, the repeat quieter', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    audio.handleFx(Array.from({ length: 6 }, () => sfx('death_husk', { x: 0, y: 0 })));
    const srcs = sfxSources(c);
    expect(srcs).toHaveLength(2);
    expect(levelOf(srcs[1])).toBeLessThan(levelOf(srcs[0]));
    audio.dispose();
  });

  it('never exceeds the global voice budget', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    const ids = ['hit_flesh', 'hit_bone', 'hit_armor', 'swing_light', 'swing_heavy', 'enemy_attack', 'fire_impact', 'death_husk', 'spin', 'stagger'] as const;
    let t = 0;
    for (let round = 0; round < 6; round++) for (const id of ids) {
      c.currentTime = (t += 0.031);
      audio.handleFx([sfx(id, { x: 0, y: 0 })]);
    }
    const srcs = sfxSources(c);
    const activeAt = (when: number): number => srcs.filter((s) => {
      const start = (s.started as { when: number }).when;
      const end = Math.min(start + (s.buffer as FakeBuffer).duration / s.playbackRate.value, s.stoppedAt ?? Infinity);
      return start <= when && when < end;
    }).length;
    let peak = 0;
    for (const s of srcs) peak = Math.max(peak, activeAt((s.started as { when: number }).when));
    expect(peak).toBeLessThanOrEqual(GLOBAL_VOICES);
    // The budget was actually under pressure (voices were stolen to stay within it).
    expect(srcs.some((s) => s.stoppedAt !== null)).toBe(true);
    audio.dispose();
  });

  it('adds hit layers for heavy blows and crits', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    audio.handleFx([{
      type: 'hit', pos: { x: 0, y: 0 }, targetId: 2, sourceId: 1, amount: 40, damageType: 'physical',
      crit: true, blocked: false, killed: false, heavy: true, dir: { x: 1, y: 0 },
    }]);
    const rates = sfxSources(c).map((s) => s.buffer?.sampleRate);
    expect(rates).toEqual([SOUNDS.layer_heavy.rate, SOUNDS.layer_crit.rate]);
    audio.dispose();
  });

  it('suspend() pauses the context and ignores events; resume() restarts it', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    audio.suspend();
    expect(c.suspends).toBe(1);
    expect(audio.running).toBe(false);
    audio.handleFx([sfx('slam', { x: 0, y: 0 })]);
    audio.playUi('ui_click');
    expect(sfxSources(c)).toHaveLength(0);
    const before = c.resumes;
    audio.resume();
    expect(c.resumes).toBe(before + 1);
    audio.playUi('ui_click');
    expect(sfxSources(c)).toHaveLength(1);
    audio.dispose();
  });

  it('applySettings ramps the buses to square-law gains', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.unlock();
    const c = ctx();
    audio.applySettings({ ...DEFAULT_SETTINGS, masterVolume: 0.5, sfxVolume: 1, ambienceVolume: 0 });
    const targets = c.gains.slice(0, 3).map((g) => g.gain.calls.filter((k) => k[0] === 'target').map((k) => k[1]));
    // Mixer creates sfx, ambience, master in that order.
    expect(targets[0]).toEqual([1]);
    expect(targets[1]).toEqual([0]);
    expect(targets[2]).toEqual([0.25]);
    audio.dispose();
  });

  it('runs the ambience bed from baked loops and fades the drum with combat intensity', () => {
    const audio = new AudioEngine(DEFAULT_SETTINGS);
    audio.bakeAllNow();
    audio.startAmbience();
    audio.unlock();
    const c = ctx();
    const loops = c.sources.filter((s) => s.loop);
    expect(loops).toHaveLength(4);
    for (const l of loops) expect(l.started).not.toBeNull();
    const bell = c.sources.find((s) => !s.loop && s.buffer !== null && s.buffer.duration > 5);
    expect(bell?.started?.when).toBeGreaterThan(5);

    // The drum is the 16 kHz mono loop; its gain follows the intensity curve.
    const drum = loops.find((l) => l.buffer?.sampleRate === 16000) as FakeSource;
    const drumGain = drum.outputs[0] as FakeGain;
    audio.setCombatIntensity(1);
    expect(drumGain.gain.value).toBeCloseTo(0.8, 6);
    audio.setCombatIntensity(0);
    expect(drumGain.gain.value).toBe(0);

    audio.stopAmbience();
    for (const l of loops) expect(l.stoppedAt).not.toBeNull();
    expect(bell?.onended).toBeNull();
    // Starting again builds a fresh session.
    audio.startAmbience();
    expect(c.sources.filter((s) => s.loop)).toHaveLength(8);
    audio.dispose();
  });
});
