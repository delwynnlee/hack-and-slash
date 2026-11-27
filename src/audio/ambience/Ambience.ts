/**
 * Ambience — the live crypt bed built from baked loops (no live oscillators or filters):
 *
 *   wind loop ──► wind gain ──┐
 *   drone loop ─► drone gain ─┤
 *   crackle loop ► crackle gain┼─► session gain (fade in/out) ─► ambience bus
 *   drum loop ──► drum gain ──┤     (drum gain follows combat intensity)
 *   bell toll ──► bell gain ─► bell pan ┘   (re-scheduled at long random intervals)
 *
 * Each layer starts as soon as its loop is baked. Bell tolls are scheduled on the AudioContext clock
 * and chained through `onended`, so no timers run and tolls pause naturally while the context is
 * suspended. Stopping fades the session out and discards it; starting again builds a fresh session,
 * so a quick stop → start never fights over the same gain automation.
 */
import type { Noise } from '../dsp/random';
import type { AmbienceId } from './assets';

export interface AmbienceSource {
  /** Baked buffer for an ambience asset, or null while it is still baking. */
  ambience(id: AmbienceId): AudioBuffer | null;
}

const LOOPS: readonly (readonly [AmbienceId, number])[] = [
  ['amb_wind', 0.55], ['amb_drone', 0.36], ['amb_crackle', 0.2],
];
const DRUM_MAX = 0.8;
const DRUM_CURVE = 1.4;
/** Wind ducks by this fraction at full combat intensity (the drum takes its place). */
const WIND_DUCK = 0.35;
const FADE_IN_TC = 1.2;
const FADE_OUT_TC = 0.5;
const STOP_AFTER = 3;
const INTENSITY_EPSILON = 0.02;
const BELL_FIRST: readonly [number, number] = [6, 14];
const BELL_GAP: readonly [number, number] = [20, 48];
const BELL_RATES: readonly number[] = [1, 0.84, 0.749];

interface Session {
  out: GainNode;
  layers: Map<AmbienceId, { src: AudioBufferSourceNode; gain: GainNode }>;
  bellGain: GainNode;
  bellPan: StereoPannerNode | null;
  bell: AudioBufferSourceNode | null;
}

export class Ambience {
  private session: Session | null = null;
  private intensity = 0;
  private appliedIntensity = -1;

  constructor(
    private readonly ctx: AudioContext,
    private readonly dest: AudioNode,
    private readonly source: AmbienceSource,
    private readonly rng: Noise,
  ) {}

  get running(): boolean { return this.session !== null; }

  start(): void {
    if (this.session) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, now);
    out.gain.setTargetAtTime(1, now, FADE_IN_TC);
    out.connect(this.dest);
    const bellGain = ctx.createGain();
    const bellPan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (bellPan) {
      bellGain.connect(bellPan);
      bellPan.connect(out);
    } else {
      bellGain.connect(out);
    }
    this.session = { out, layers: new Map(), bellGain, bellPan, bell: null };
    this.appliedIntensity = -1;
    this.refresh();
  }

  stop(): void {
    const s = this.session;
    if (!s) return;
    this.session = null;
    const now = this.ctx.currentTime;
    s.out.gain.cancelScheduledValues(now);
    s.out.gain.setTargetAtTime(0, now, FADE_OUT_TC);
    for (const { src } of s.layers.values()) stopSource(src, now + STOP_AFTER);
    if (s.bell) {
      s.bell.onended = null;
      stopSource(s.bell, now + STOP_AFTER);
    }
    // Release the session's nodes once the fade has finished.
    setTimeout(() => s.out.disconnect(), (STOP_AFTER + 0.2) * 1000);
  }

  /** Combat intensity 0..1: fades the ritual drum in and ducks the wind. */
  setIntensity(level: number): void {
    this.intensity = level > 0 ? (level < 1 ? level : 1) : 0;
    this.applyIntensity(false);
  }

  /** Start any layer whose buffer has become available (call when an ambience asset finishes baking). */
  refresh(): void {
    const s = this.session;
    if (!s) return;
    for (const [id, level] of LOOPS) this.ensureLoop(s, id, level);
    if (this.ensureLoop(s, 'amb_drum', 0)) this.applyIntensity(true);
    if (!s.bell && this.source.ambience('amb_bell')) this.scheduleBell(s, this.rng.range(BELL_FIRST[0], BELL_FIRST[1]));
  }

  dispose(): void {
    this.stop();
  }

  /** Start the loop `id` in session `s` if baked and not yet playing. Returns true if it started now. */
  private ensureLoop(s: Session, id: AmbienceId, level: number): boolean {
    if (s.layers.has(id)) return false;
    const buffer = this.source.ambience(id);
    if (!buffer) return false;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, ctx.currentTime);
    gain.connect(s.out);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain);
    // Random loop offset so the bed never starts on the same moment twice.
    src.start(ctx.currentTime, this.rng.uniform() * buffer.duration);
    s.layers.set(id, { src, gain });
    return true;
  }

  private applyIntensity(force: boolean): void {
    const s = this.session;
    if (!s) return;
    const level = this.intensity;
    if (!force && Math.abs(level - this.appliedIntensity) < INTENSITY_EPSILON) return;
    const rising = level > this.appliedIntensity;
    this.appliedIntensity = level;
    const now = this.ctx.currentTime;
    const drum = s.layers.get('amb_drum');
    if (drum) {
      drum.gain.gain.cancelScheduledValues(now);
      drum.gain.gain.setTargetAtTime(DRUM_MAX * Math.pow(level, DRUM_CURVE), now, rising ? 0.6 : 1.8);
    }
    const wind = s.layers.get('amb_wind');
    if (wind) {
      wind.gain.gain.cancelScheduledValues(now);
      wind.gain.gain.setTargetAtTime(LOOPS[0][1] * (1 - WIND_DUCK * level), now, 1.5);
    }
  }

  private scheduleBell(s: Session, delay: number): void {
    const buffer = this.source.ambience('amb_bell');
    if (!buffer || this.session !== s) return;
    const ctx = this.ctx;
    const when = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = BELL_RATES[Math.floor(this.rng.uniform() * BELL_RATES.length)];
    src.connect(s.bellGain);
    s.bellGain.gain.setValueAtTime(this.rng.range(0.3, 0.55), when);
    s.bellPan?.pan.setValueAtTime(this.rng.range(-0.7, 0.7), when);
    src.onended = () => {
      src.disconnect();
      if (this.session === s) this.scheduleBell(s, this.rng.range(BELL_GAP[0], BELL_GAP[1]));
    };
    src.start(when);
    s.bell = src;
  }
}

function stopSource(src: AudioBufferSourceNode, when: number): void {
  try { src.stop(when); } catch { /* already stopped */ }
}
