/**
 * AudioEngine — procedural sound for Hollow Covenant (FxConsumer).
 *
 * Every sound is original and synthesised in code (src/audio/synth): each SfxId is baked once into
 * 2–4 AudioBuffer variations by time-sliced offline DSP (baking starts at construction and needs no
 * AudioContext), then played from pooled gain/pan channels with per-play pitch and volume jitter,
 * per-sound and global voice limits (oldest voice of the lowest priority is stolen), and distance
 * culling. A looping ambience bed (wind, drone, brazier, distant bells) and a combat drum layer run
 * from baked loops too, so the live audio graph stays a handful of buffer sources and gains.
 *
 * Wiring (app shell):
 *   const audio = new AudioEngine(settings);
 *   first pointerdown/keydown (any gesture, every time is fine): audio.unlock();
 *   each frame: audio.setListener(player.pos); audio.setCombatIntensity(combatIntensity(world.director));
 *               audio.handleFx(fx)      // the same drained FxEvent array the renderer receives
 *   run start / end: audio.startAmbience() / audio.stopAmbience();
 *   page hidden / shown: audio.suspend() / audio.resume();   settings changed: audio.applySettings(s);
 *   menus: audio.playUi('ui_click' | 'ui_back' | 'ui_open').
 */
import type { FxConsumer, Settings } from '../app/contracts';
import type { Vec2 } from '../core/math';
import type { FxEvent } from '../sim/types';
import { Ambience } from './ambience/Ambience';
import { BakeScheduler } from './engine/BakeScheduler';
import { ChannelPool, type Channel } from './engine/ChannelPool';
import { createAudioContext, playSilentBuffer, preferAmbientSession, resumeContext } from './engine/context';
import { routeFx, type FxSink } from './engine/fxRouting';
import { Mixer } from './engine/Mixer';
import { SoundBank } from './engine/SoundBank';
import { Noise } from './dsp/random';
import { dbToGain, semitonesToRate } from './policy/levels';
import { DEFAULT_SPATIAL, spatialize, type SpatialResult } from './policy/spatial';
import { jitter, pickVariation } from './policy/variation';
import { VoiceLimiter } from './policy/voices';
import { isBankId, SOUNDS } from './synth/catalog';
import type { BankId } from './synth/types';

export type UiSoundId = 'ui_click' | 'ui_back' | 'ui_open';

/** Maximum simultaneous effect voices. */
export const GLOBAL_VOICES = 24;
/** Spare channels that let stolen voices fade out instead of clicking. */
const SPARE_CHANNELS = 8;
/** Voices quieter than this (after distance attenuation) are culled. */
const CULL_GAIN = 0.02;
/** Repeats of one sound within this window (s) are stacked at most STACK_MAX deep, then dropped. */
const STACK_WINDOW = 0.03;
const STACK_MAX = 2;
/** Level of a stacked repeat relative to the first. */
const STACK_GAIN = 0.6;
/** Bake slicing: work per slice and pause between slices (ms). */
const BAKE_BUDGET_MS = 4;
const BAKE_GAP_MS = 8;

export class AudioEngine implements FxConsumer, FxSink {
  private settings: Settings;
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private pool: ChannelPool | null = null;
  private ambienceCtl: Ambience | null = null;
  private readonly scheduler: BakeScheduler;
  private readonly bank: SoundBank;
  private readonly limiter: VoiceLimiter<Channel>;
  private readonly listener: Vec2 = { x: 0, y: 0 };
  private readonly spatial: SpatialResult = { pan: 0, gain: 1 };
  private readonly lastVariation = new Map<BankId, number>();
  private readonly rng = new Noise((Date.now() ^ 0x5bd1e995) >>> 0);
  private appSuspended = false;
  private ambienceWanted = false;
  private intensity = 0;
  private disposed = false;

  constructor(settings: Settings) {
    this.settings = settings;
    const browser = typeof window !== 'undefined' && typeof setTimeout === 'function';
    this.scheduler = new BakeScheduler({
      budgetMs: BAKE_BUDGET_MS,
      gapMs: BAKE_GAP_MS,
      now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
      defer: (fn, ms) => { setTimeout(fn, ms); },
    });
    this.bank = new SoundBank(this.scheduler);
    this.bank.onReady = this.onAssetReady;
    this.limiter = new VoiceLimiter<Channel>(GLOBAL_VOICES, this.onSteal);
    // Synthesis needs no AudioContext: start baking right away so sounds are ready by the first tap.
    if (browser) this.bank.queueAll();
  }

  /** True while an unlocked AudioContext is running and the engine is not suspended. */
  get running(): boolean {
    return this.ctx !== null && this.ctx.state === 'running' && !this.appSuspended;
  }

  /**
   * Create/resume the AudioContext and play a silent buffer. Call from user gestures (iOS requires
   * it); idempotent and cheap, so calling it on every gesture also recovers from interruptions.
   */
  unlock(): void {
    if (this.disposed) return;
    if (!this.ctx) {
      const ctx = createAudioContext();
      if (!ctx) return;
      this.ctx = ctx;
      preferAmbientSession();
      this.mixer = new Mixer(ctx, this.settings);
      this.pool = new ChannelPool(ctx, this.mixer.sfx, GLOBAL_VOICES + SPARE_CHANNELS);
      this.ambienceCtl = new Ambience(ctx, this.mixer.ambience, this.bank, this.rng);
      this.ambienceCtl.setIntensity(this.intensity);
      this.bank.attach(ctx);
      this.bank.queueAll();
      playSilentBuffer(ctx);
      if (this.ambienceWanted) this.ambienceCtl.start();
    } else if (this.ctx.state !== 'running') {
      playSilentBuffer(this.ctx);
    }
    if (!this.appSuspended) resumeContext(this.ctx);
  }

  handleFx(events: readonly FxEvent[]): void {
    if (events.length === 0 || !this.running) return;
    routeFx(events, this);
  }

  /** Play a catalogue sound now. `pos` (world units) pans/attenuates it relative to the listener. */
  play(id: BankId, pos: Vec2 | undefined, volume = 1, pitch = 1): void {
    const ctx = this.ctx;
    const pool = this.pool;
    if (!ctx || !pool || !this.running) return;
    const def = SOUNDS[id];
    let level = volume * dbToGain(jitter(def.volumeJitter, this.rng.uniform()));
    let pan = 0;
    if (pos && def.spatial) {
      spatialize(this.listener, pos, DEFAULT_SPATIAL, this.spatial);
      level *= this.spatial.gain;
      pan = this.spatial.pan;
    }
    if (level < CULL_GAIN) return;
    const now = ctx.currentTime;
    const stacked = this.limiter.recentCount(id, now, STACK_WINDOW);
    if (stacked >= STACK_MAX) return;
    if (stacked > 0) level *= STACK_GAIN;
    const buffers = this.bank.get(id);
    if (!buffers || buffers.length === 0) return;
    if (!this.limiter.admit(id, def.maxVoices, def.priority, now)) return;
    const v = pickVariation(buffers.length, this.lastVariation.get(id) ?? -1, this.rng.uniform());
    this.lastVariation.set(id, v);
    const rate = pitch * semitonesToRate(jitter(def.pitchJitter, this.rng.uniform()));
    const channel = pool.acquire(now);
    // A channel taken while still busy (pool exhausted) is cut: drop its stale voice entry.
    if (channel.busyUntil > now) this.limiter.forget(channel);
    const end = channel.play(buffers[v], rate, level, pan, now);
    this.limiter.add(id, def.priority, now, end, channel);
  }

  /**
   * Finish every pending bake synchronously (e.g. behind a loading screen). Costs a few hundred
   * milliseconds of CPU on a phone; without it, baking completes in the background within seconds.
   */
  bakeAllNow(): void {
    this.bank.queueAll();
    this.scheduler.flushAll();
  }

  /** Listener (player) position in world units; positioned sounds pan and attenuate relative to it. */
  setListener(worldPos: Vec2): void {
    this.listener.x = worldPos.x;
    this.listener.y = worldPos.y;
  }

  applySettings(s: Settings): void {
    this.settings = s;
    this.mixer?.apply(s, true);
  }

  /** Pause all audio and baking (page hidden, app paused): releases CPU and battery. */
  suspend(): void {
    this.appSuspended = true;
    this.scheduler.pause();
    const ctx = this.ctx;
    if (ctx && ctx.state === 'running') {
      try { void ctx.suspend().catch(() => undefined); } catch { /* treated as suspended */ }
    }
  }

  resume(): void {
    if (this.disposed) return;
    this.appSuspended = false;
    this.scheduler.resume();
    if (this.ctx) resumeContext(this.ctx);
  }

  /** Combat intensity 0..1 (see policy/intensity.ts): fades the ritual drum in and out. */
  setCombatIntensity(level: number): void {
    this.intensity = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
    this.ambienceCtl?.setIntensity(this.intensity);
  }

  startAmbience(): void {
    this.ambienceWanted = true;
    this.ambienceCtl?.start();
  }

  stopAmbience(): void {
    this.ambienceWanted = false;
    this.ambienceCtl?.stop();
  }

  playUi(id: UiSoundId): void {
    this.play(id, undefined, 1, 1);
  }

  /** Stop everything and close the AudioContext. The engine cannot be used afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scheduler.clear();
    this.ambienceCtl?.dispose();
    this.limiter.clear();
    this.pool?.dispose();
    this.mixer?.dispose();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      try { void ctx.close().catch(() => undefined); } catch { /* already closed */ }
    }
  }

  private readonly onSteal = (channel: Channel): void => {
    if (this.ctx) channel.release(this.ctx.currentTime);
  };

  private readonly onAssetReady = (key: string): void => {
    if (!isBankId(key)) this.ambienceCtl?.refresh();
  };
}
