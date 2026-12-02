/**
 * Run telemetry — everything a device playtest report needs, gathered while the game runs
 * (DOM-free; unit-tested in tests/telemetry.test.ts; formatted by report.ts).
 *
 * Per run (or per performance soak, which spans many wave-10 loops):
 *  - frames: interval histogram for the whole run and per bucket of PLAYED time (1 min; 10 s for
 *    soaks of 2 min or less) → p50 / p95 / p99 / max, frames over 25 ms and over 50 ms; simulation ms
 *    per frame (p95); WebGL draw calls per frame (p95) when the shell can count them;
 *  - timeline: pause / resume (with the reason), page hidden / shown, WebGL context lost / restored,
 *    AudioContext state changes, resolution-governor steps, soak loops, wake lock — stamped in
 *    wall-clock seconds since the run started;
 *  - per wave: clear time (fight start → last kill, sim seconds), damage taken, flasks drunk, dodges,
 *    perfect dodges (Riposte 'ready') and landed ripostes ('spent');
 *  - every hit the player takes, grouped by attacker definition × attack id (count, damage, how many
 *    were telegraphed), and every player death with its cause: attacker name / definition / elite,
 *    attack id (DamageSpec.abilityId), damage, life before the hit, dodge charges and flasks left,
 *    and whether a ground telegraph from that attacker finished within the 1.5 s before the hit.
 *
 * Cost: frame() and observe() run every rendered frame and never allocate (fixed histograms, a
 * preallocated telegraph ring); a new per-minute bucket allocates once per bucket. Hits, deaths,
 * waves and timeline entries allocate when they happen (rare). report() allocates (on demand only).
 */
import type { EventBus } from '../../core/events';
import type { DirectorState, Entity, FxEvent, GameEvents, PowerTierId, Telegraph } from '../../sim/types';
import type { Settings } from '../contracts';
import type { DeviceInfo } from './device';
import { drawHistogram, frameHistogram, Histogram, simHistogram } from './histogram';
import type { M2Report, M2Telemetry } from './m2';

/** Frames slower than these (ms) are counted as long / very long. */
export const LONG_FRAME_MS = 25;
export const VERY_LONG_FRAME_MS = 50;
/** A hit counts as telegraphed when a telegraph of its attacker finished within this many seconds before it. */
/** A hit landing this long (s) after a Grave Step started counts as an early riposte near miss. */
export const NEAR_MISS_EARLY = 0.6;
/** A Grave Step starting this long (s) after a telegraphed hit landed counts as a late near miss. */
export const NEAR_MISS_LATE = 0.3;
/** A wave's "tail" starts when this many foes (or fewer) are left in it. */
export const TAIL_FOES = 3;
export const TELEGRAPH_WINDOW_SEC = 1.5;
/** Tolerance (s) for a telegraph that ends a step after the hit it announced. */
const TELEGRAPH_EPS = 0.05;
const TELEGRAPH_RING = 64;
/** Caps on stored entries (a 30-minute soak stays well below them). */
const MAX_BUCKETS = 240;
const MAX_EVENTS = 400;
const MAX_WAVES = 500;
const MAX_DEATHS = 200;
/** A frame interval this long (ms) is a visible freeze: it gets its own timeline entry. */
export const HITCH_MS = 100;
/** At most this many hitch entries per record (the rest are counted). */
const MAX_HITCH_MARKS = 40;

/** 'run' = a laboratory run; 'soak' = a performance soak; M2: 'courtyard' / 'expedition' (report v3, stream F). */
export type RunKind = 'run' | 'soak' | 'courtyard' | 'expedition';
export type RunStatus = 'in progress' | 'victory' | 'defeat' | 'abandoned' | 'completed' | 'stopped';

export interface RunMeta {
  kind: RunKind;
  /** Unique id (storage key of the saved report). */
  id: string;
  tier: PowerTierId;
  seed: number;
  build: string;
  /** Wall clock (epoch ms) at the start. */
  startedAt: number;
  /** `?startWave=N` debug runs (and soaks: 10). */
  startWave?: number;
  settings: Settings;
  /** Where the settings were loaded from (persist/settings describeSettingsLoad). */
  settingsSource?: string;
  device: DeviceInfo;
  /** Soak only: planned duration of play (ms). */
  soakPlannedMs?: number;
  /** M2: the profile hero (courtyard / expedition runs). */
  heroId?: string;
  /** M2: debug drops (?forceDrop, in-memory hero) — the report says "debug drops: yes" (SPEC §8.7). */
  debugDrops?: boolean;
}

export type TimelineKind =
  | 'pause' | 'resume' | 'hidden' | 'shown' | 'contextLost' | 'contextRestored' | 'audio' | 'governor' | 'loop' | 'wakeLock' | 'hitch' | 'note';

export interface TimelineEvent { t: number; kind: TimelineKind; detail: string }

export interface WaveLog {
  wave: number;
  /** Soak loop (0 for ordinary runs). */
  loop: number;
  /** Director time the fight started (s). */
  startT: number;
  /** Fight start → last kill (s); null while open or when the wave was not cleared. */
  clearSec: number | null;
  result: 'open' | 'cleared' | 'died' | 'abandoned';
  damageTaken: number;
  flasks: number;
  dodges: number;
  ripostes: number;
  ripostesLanded: number;
  /**
   * Seconds from the moment ≤ 3 foes were left in the wave to the clear (chase tails, critic round 2);
   * null when not cleared or never down to 3. Absent in older reports.
   */
  tailSec?: number | null;
}

export interface TelegraphCheck {
  /** A telegraph of the attacker finished within TELEGRAPH_WINDOW_SEC before the hit. */
  telegraphed: boolean;
  /** Seconds between that telegraph's end and the hit (null when none). */
  endedAgo: number | null;
  danger: 'normal' | 'heavy' | null;
}

export interface DeathLog {
  /** Director (game) time of the killing blow (s). */
  gameT: number;
  wave: number;
  loop: number;
  attacker: string;
  defId: string | null;
  elite: boolean;
  ability: string | null;
  dot: boolean;
  damage: number;
  lifeBefore: number;
  maxLife: number;
  /** null for damage over time and unknown attackers (no telegraph applies). */
  telegraph: TelegraphCheck | null;
  dodgeCharges: number;
  dodgeMax: number;
  flasks: number;
}

export interface SourceLog {
  attacker: string;
  defId: string | null;
  ability: string | null;
  hits: number;
  damage: number;
  telegraphed: number;
  /** Hits that can have no telegraph (damage over time, unknown source). */
  untelegraphable: number;
}

export interface FrameWindow {
  frames: number;
  playedSec: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  /**
   * Rendered frames per played second (frames ÷ played time). Not 1000 / p50: Safari reports frame
   * times in whole milliseconds, so a perfect 60 fps (16.7 ms) reads as a 17 ms median = "58.4 fps"
   * (iPhone playtests 2026-11-28).
   */
  fps: number;
  long25: number;
  long50: number;
  simP95: number;
  /** p95 of the shell's CPU time per frame (sim + render submission, ms); 0 or absent when not measured (reports before v2). */
  cpuP95?: number;
}

export interface BucketRow extends FrameWindow {
  index: number;
  /** Played time at the bucket start (s). */
  startSec: number;
  /** The bucket covers at least half its length (partial last buckets are excluded from verdicts). */
  complete: boolean;
}

export interface RunStatsLine { kills: number; damageDealt: number; damageTaken: number; highestHit: number; potionsUsed: number; dodges: number }

export interface TelemetryReport {
  meta: RunMeta;
  status: RunStatus;
  /** Wall seconds from start to end (or to now while in progress). */
  wallSec: number;
  /** Director time of the (last) world (s). */
  gameSec: number;
  wavesReached: number;
  totalWaves: number;
  loops: number;
  loopsCleared: number;
  loopsDied: number;
  frames: FrameWindow & {
    simMax: number; drawP95: number | null; drawMax: number | null;
    /** Longest shell CPU time of one frame (ms). */
    cpuMax?: number;
    /** requestAnimationFrame callbacks per played second (null when not counted). */
    rafPerSec?: number | null;
    /** Hitches beyond the ones logged on the timeline. */
    hitchesUnmarked?: number;
  };
  bucketSec: number;
  buckets: BucketRow[];
  timeline: TimelineEvent[];
  droppedTimeline: number;
  waves: WaveLog[];
  deaths: DeathLog[];
  sources: SourceLog[];
  stats: RunStatsLine;
  ripostes: { ready: number; landed: number; expired: number };
  /**
   * Riposte near misses (critic round 2: can humans hit the window?): telegraphed, non-DoT hits that
   * landed although a Grave Step started within NEAR_MISS_EARLY s before them ('early': the i-frames
   * ran out first) or within NEAR_MISS_LATE s after them ('late': the roll came after the blow).
   */
  nearMisses?: { early: number; late: number };
  /** Soak loop world swaps (new world + renderer.setWorld, timed in the shell); absent when none. */
  loopSwap?: { count: number; maxMs: number; meanMs: number };
  governor: { enabled: boolean; initial: number; final: number; min: number };
  /** Soak thermal windows (null for runs or when too short). */
  thermal: ThermalWindows | null;
  /**
   * M2 (report v3, SPEC §2.5, §9): frames tagged 'transition' (the frame after a chamber / floor swap), kept out
   * of every frame statistic above: count, longest, and the first frame after the fade-in. Absent when none.
   */
  transitions?: { count: number; maxMs: number; afterFadeMaxMs: number | null };
  /** M2 courtyard / expedition sections (report v3, SPEC §9); absent for lab runs and soaks. */
  m2?: M2Report;
}

export interface ThermalWindows {
  /** Played-time ranges (s) of the compared windows. */
  first: FrameWindow & { fromSec: number; toSec: number };
  last: FrameWindow & { fromSec: number; toSec: number };
  /** Governor stepped down during the second half of the soak. */
  governorDownLate: boolean;
}

/** What telemetry reads from a world (World satisfies it). */
export interface TelemetryWorld {
  time: number;
  director: DirectorState;
  telegraphs: readonly Telegraph[];
  events: EventBus<GameEvents>;
  playerId: number;
  player(): Entity | undefined;
}

class Bucket {
  readonly frames = frameHistogram();
  readonly sim = simHistogram();
  readonly work = simHistogram();
  long25 = 0;
  long50 = 0;
  playedMs = 0;
  constructor(readonly index: number) {}
}

const r1 = (v: number): number => Math.round(v * 10) / 10;
const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Frame-window statistics from histograms (pure). */
export function frameWindow(frames: Histogram, sim: Histogram, long25: number, long50: number, playedMs: number, work?: Histogram): FrameWindow {
  const p50 = frames.percentile(0.5);
  return {
    frames: frames.count,
    playedSec: r1(playedMs / 1000),
    p50: r2(p50),
    p95: r2(frames.percentile(0.95)),
    p99: r2(frames.percentile(0.99)),
    max: r2(frames.count ? frames.max : 0),
    fps: playedMs > 0 ? r1((frames.count * 1000) / playedMs) : 0,
    long25,
    long50,
    simP95: r2(sim.percentile(0.95)),
    cpuP95: work && work.count ? r2(work.percentile(0.95)) : 0,
  };
}

export class RunTelemetry {
  readonly meta: RunMeta;
  /** Played-time length of one bucket (ms). */
  readonly bucketMs: number;
  private readonly now: () => number;

  // frames
  private readonly frames = frameHistogram();
  private readonly sim = simHistogram();
  private readonly work = simHistogram();
  private readonly draws = drawHistogram();
  /** requestAnimationFrame callbacks while playing, including the ones the frame pacer skipped. */
  private rafCalls = 0;
  private hitchMarks = 0;
  private hitchesUnmarked = 0;
  private long25 = 0;
  private long50 = 0;
  private playedMs = 0;
  private readonly buckets: Bucket[] = [];
  private bucket: Bucket | null = null;

  // timeline
  private readonly timeline: TimelineEvent[] = [];
  private droppedTimeline = 0;
  private lastAudio: string | null = null;
  private govEnabled = true;
  private govInitial = -1;
  private govLast = -1;
  private govMin = 1;
  /** Played ms at each governor step down (for the soak verdict). */
  private readonly govDownAtMs: number[] = [];

  // world tracking
  private world: TelemetryWorld | null = null;
  private unsub: (() => void)[] = [];
  private loopIndex = 0;
  private loopsCleared = 0;
  private loopsDied = 0;
  private swapCount = 0;
  private swapTotalMs = 0;
  private swapMaxMs = 0;
  private readonly waves: WaveLog[] = [];
  private cur: WaveLog | null = null;
  private curBase = { damageTaken: 0, potionsUsed: 0, dodges: 0 };
  private readonly deaths: DeathLog[] = [];
  private readonly sources = new Map<string, SourceLog>();
  private readonly ripostes = { ready: 0, landed: 0, expired: 0 };
  private readonly nearMisses = { early: 0, late: 0 };
  /** Director time the open wave was first down to TAIL_FOES foes (−1 = not yet). */
  private curTailFrom = -1;
  /** World time of the last Grave Step start and of the last telegraphed hit not yet matched by a late roll. */
  private lastDodgeAt = Number.NEGATIVE_INFINITY;
  private lastTeleHitAt = Number.NEGATIVE_INFINITY;
  private wavesReached = 0;
  private totalWaves = 10;
  private gameSec = 0;
  /** Stats of worlds already finished (soak loops), added to the live world's. */
  private readonly statsCarry: RunStatsLine = { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 };
  private statusValue: RunStatus = 'in progress';
  private endedAt: number | null = null;
  /** M2 transition bucket (SPEC §2.5): frames tagged 'transition' never reach frame(). */
  private transitionCount = 0;
  private transitionMax = 0;
  private afterFadeMax = -1;
  private afterFadePending = false;
  private fadesTracked = false;
  /** M2 report v3 collector (courtyard / expedition recorders only; the shell sets it). */
  m2: M2Telemetry | null = null;

  // telegraph ring: the last TELEGRAPH_RING telegraphs seen (id, owner, end time, heavy)
  private readonly tgId = new Int32Array(TELEGRAPH_RING).fill(-1);
  private readonly tgOwner = new Int32Array(TELEGRAPH_RING);
  private readonly tgEnd = new Float64Array(TELEGRAPH_RING);
  private readonly tgHeavy = new Uint8Array(TELEGRAPH_RING);
  private tgHead = 0;

  constructor(meta: RunMeta, opts: { bucketMs?: number; now?: () => number } = {}) {
    this.meta = meta;
    this.bucketMs = opts.bucketMs ?? (meta.soakPlannedMs !== undefined && meta.soakPlannedMs <= 120_000 ? 10_000 : 60_000);
    this.now = opts.now ?? Date.now;
  }

  get status(): RunStatus { return this.statusValue; }
  get played(): number { return this.playedMs; }
  get loops(): number { return this.loopIndex; }
  /** Recorded gameplay frames. */
  get frameCount(): number { return this.frames.count; }

  // ───────────────────────── world ─────────────────────────

  /**
   * Follow `w` (subscribes to its GameEvents). A soak calls it once per loop (a new world each time),
   * passing `swapMs`: what the shell's world swap cost (logged on the loop's timeline entry and
   * summarised in the report; the frame that paid it is recorded as a normal, long frame).
   */
  attach(w: TelemetryWorld, swapMs?: number): void {
    if (this.world) {
      this.finishWorld(this.world, true);
      this.loopIndex++;
    }
    this.detach();
    this.world = w;
    this.cur = null;
    this.tgId.fill(-1);
    this.tgHead = 0;
    this.totalWaves = w.director.totalWaves || this.totalWaves;
    const ev = w.events;
    this.lastDodgeAt = Number.NEGATIVE_INFINITY;
    this.lastTeleHitAt = Number.NEGATIVE_INFINITY;
    this.unsub.push(ev.on('damageTaken', this.onDamage), ev.on('killed', this.onKilled), ev.on('dodged', this.onDodged));
    let swap = '';
    if (swapMs !== undefined && swapMs >= 0 && Number.isFinite(swapMs)) {
      this.swapCount++;
      this.swapTotalMs += swapMs;
      this.swapMaxMs = Math.max(this.swapMaxMs, swapMs);
      swap = ` · swap ${Math.round(swapMs)} ms`;
    }
    if (this.meta.kind === 'soak' && this.loopIndex > 0) this.mark('loop', `loop ${this.loopIndex + 1}${swap}`);
  }

  /** Stop listening to the current world's events. */
  detach(): void {
    for (const u of this.unsub.splice(0)) u();
  }

  /**
   * Per rendered gameplay frame, after the simulation steps: waves and telegraphs (no allocation).
   * Wave logs are lab-only (`director.mode === 'lab'`); a dungeon world (M2) records telegraphs only
   * until report v3 (stream F) adds its room logs.
   */
  observe(w: TelemetryWorld): void {
    const d = w.director;
    this.gameSec = d.elapsed;
    if (d.mode === 'lab') this.observeWaves(w, d);
    else if (this.m2) this.m2.observe(w);
    const tgs = w.telegraphs;
    for (let i = 0; i < tgs.length; i++) this.noteTelegraph(tgs[i]);
  }

  private observeWaves(w: TelemetryWorld, d: DirectorState): void {
    if (d.wave > this.wavesReached) this.wavesReached = d.wave;
    if (d.phase === 'fighting' && (this.cur === null || this.cur.wave !== d.wave)) this.openWave(w);
    const c = this.cur;
    if (c && c.result === 'open') {
      if (this.curTailFrom < 0 && d.phase === 'fighting' && d.enemiesRemainingInWave > 0 && d.enemiesRemainingInWave <= TAIL_FOES) {
        this.curTailFrom = d.elapsed;
      }
      if (d.phase === 'intermission' || d.phase === 'victory') this.closeWave(w, 'cleared');
      else if (d.phase === 'defeat') this.closeWave(w, 'died');
    }
  }

  /** FX of one frame: perfect dodges (Riposte) of the player. */
  handleFx(events: readonly FxEvent[], playerId: number): void {
    if (this.m2 && this.endedAt === null) this.m2.handleFx(events, playerId, this.world?.time);
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type !== 'riposte' || e.entityId !== playerId) continue;
      if (e.phase === 'ready') {
        this.ripostes.ready++;
        if (this.cur && this.cur.result === 'open') this.cur.ripostes++;
      } else if (e.phase === 'spent') {
        this.ripostes.landed++;
        if (this.cur && this.cur.result === 'open') this.cur.ripostesLanded++;
      } else this.ripostes.expired++;
    }
  }

  // ───────────────────────── frames ─────────────────────────

  /**
   * One rendered gameplay frame. `draws` < 0 when draw calls are not counted; `workMs` (the shell's
   * CPU time for the frame: sim + render submission) < 0 when not measured. Never allocates except
   * when a new bucket of played time begins or a hitch is logged.
   */
  frame(intervalMs: number, simMs: number, draws: number, workMs = -1): void {
    if (!(intervalMs >= 0) || !Number.isFinite(intervalMs)) return;
    if (this.afterFadePending) {
      this.afterFadePending = false;
      this.afterFadeMax = Math.max(this.afterFadeMax, intervalMs);
    }
    this.frames.add(intervalMs);
    this.sim.add(simMs);
    if (workMs >= 0) this.work.add(workMs);
    if (draws >= 0) this.draws.add(draws);
    const l25 = intervalMs > LONG_FRAME_MS, l50 = intervalMs > VERY_LONG_FRAME_MS;
    if (l25) this.long25++;
    if (l50) this.long50++;
    if (intervalMs >= HITCH_MS) {
      if (this.hitchMarks < MAX_HITCH_MARKS) {
        this.hitchMarks++;
        this.mark('hitch', `${Math.round(intervalMs)} ms${workMs >= 0 ? `, cpu ${Math.round(workMs)} ms` : ''}`);
      } else this.hitchesUnmarked++;
    }
    const start = this.playedMs;
    this.playedMs += intervalMs;
    const idx = Math.min(MAX_BUCKETS - 1, Math.floor(start / this.bucketMs));
    let b = this.bucket;
    if (!b || b.index !== idx) {
      b = new Bucket(idx);
      this.buckets.push(b);
      this.bucket = b;
    }
    b.frames.add(intervalMs);
    b.sim.add(simMs);
    if (workMs >= 0) b.work.add(workMs);
    b.playedMs += intervalMs;
    if (l25) b.long25++;
    if (l50) b.long50++;
  }

  /**
   * M2 (SPEC §2.5, §9): one frame tagged 'transition' (the swap frame of a chamber / floor transition). It is kept
   * out of the frame histograms, long-frame counters, hitch markers and buckets; the next ordinary frame is
   * recorded as "the first frame after the fade-in" too.
   */
  transitionFrame(intervalMs: number): void {
    if (!(intervalMs >= 0) || !Number.isFinite(intervalMs)) return;
    this.transitionCount++;
    this.transitionMax = Math.max(this.transitionMax, intervalMs);
    if (!this.fadesTracked) this.afterFadePending = true;
  }

  /**
   * Inc 2 (SPEC §9 "the first frame after the fade-in"): the session announces when each fade-in ENDS (`fadeInEnded`),
   * so the frame recorded apart is the first ordinary frame after it, not the first one inside the 220 ms fade-in.
   * Without this call (no fades known) the first ordinary frame after a transition frame is taken.
   */
  trackFades(): void { this.fadesTracked = true; }

  /** The fade-in after a swap has ended: the next ordinary frame is "the frame after fade-in" (`trackFades`). */
  fadeInEnded(): void {
    if (this.endedAt === null && this.transitionCount > 0) this.afterFadePending = true;
  }

  /**
   * One requestAnimationFrame callback while playing, before the frame pacer decides whether to
   * render it. Calls ÷ played time is the browser's callback rate: ~60 on a 60 Hz display, ~120
   * when a 120 Hz display (ProMotion) runs the page at full rate and the 60 fps cap skips every other.
   */
  rafCall(): void { this.rafCalls++; }

  // ───────────────────────── timeline ─────────────────────────

  /** Wall-clock seconds since the run started. */
  wallSec(): number {
    return Math.max(0, (this.now() - this.meta.startedAt) / 1000);
  }

  /** Add a timeline entry (ignored once the record is finished). */
  mark(kind: TimelineKind, detail = ''): void {
    if (this.endedAt !== null) return;
    if (this.timeline.length >= MAX_EVENTS) { this.droppedTimeline++; return; }
    this.timeline.push({ t: r1(this.wallSec()), kind, detail });
  }

  /** AudioContext state (call every frame; logs changes only). */
  audioState(state: string): void {
    if (state === this.lastAudio) return;
    const first = this.lastAudio === null;
    this.lastAudio = state;
    this.mark('audio', first ? `${state} at start` : state);
  }

  /**
   * Resolution-governor scale (call ~1×/s; logs changes only). `undone`: the latest change undid a
   * step down that did not reduce missed frames (the governor then never goes below that level).
   */
  governor(scale: number, enabled: boolean, undone = false): void {
    this.govEnabled = enabled;
    if (this.govInitial < 0) {
      this.govInitial = this.govLast = scale;
      this.govMin = scale;
      return;
    }
    if (scale === this.govLast) return;
    if (scale < this.govLast) this.govDownAtMs.push(this.playedMs);
    this.mark('governor', `×${this.govLast.toFixed(2)} → ×${scale.toFixed(2)}${undone && scale > this.govLast ? ', undo: lower resolution did not reduce stutter' : ''}`);
    this.govLast = scale;
    if (scale < this.govMin) this.govMin = scale;
  }

  // ───────────────────────── end ─────────────────────────

  /** The run (or one soak loop) ended. Ordinary runs: final status; soaks: counts the loop. */
  endLoop(w: TelemetryWorld): void {
    const d = w.director;
    if (d.phase === 'victory') this.loopsCleared++;
    else if (d.phase === 'defeat') this.loopsDied++;
    this.observe(w);
  }

  /** Close the record: status, end time, open wave. Further frames are ignored by callers. */
  finish(status: RunStatus): void {
    if (this.endedAt !== null) return;
    if (this.world && this.m2) this.m2.finish(this.world);
    if (this.world) this.finishWorld(this.world, false);
    this.detach();
    this.statusValue = status;
    this.endedAt = this.now();
  }

  get finished(): boolean { return this.endedAt !== null; }

  // ───────────────────────── report ─────────────────────────

  /** Plain snapshot for formatting and storage (allocates; call on demand). */
  report(): TelemetryReport {
    const w = this.world;
    const stats: RunStatsLine = { ...this.statsCarry };
    const live = w?.player()?.player?.stats;
    if (live) {
      stats.kills += live.kills;
      stats.damageDealt += live.damageDealt;
      stats.damageTaken += live.damageTaken;
      stats.highestHit = Math.max(stats.highestHit, live.highestHit);
      stats.potionsUsed += live.potionsUsed;
      stats.dodges += live.dodges;
    }
    const wall = this.endedAt !== null ? (this.endedAt - this.meta.startedAt) / 1000 : this.wallSec();
    const whole = frameWindow(this.frames, this.sim, this.long25, this.long50, this.playedMs, this.work);
    const victory = this.statusValue === 'victory';
    return {
      meta: this.meta,
      status: this.statusValue,
      wallSec: r1(Math.max(0, wall)),
      gameSec: r1(this.gameSec),
      wavesReached: victory ? this.totalWaves : this.wavesReached,
      totalWaves: this.totalWaves,
      loops: this.loopIndex + 1,
      loopsCleared: this.loopsCleared,
      loopsDied: this.loopsDied,
      ...(this.swapCount > 0 ? {
        loopSwap: { count: this.swapCount, maxMs: r1(this.swapMaxMs), meanMs: r1(this.swapTotalMs / this.swapCount) },
      } : {}),
      frames: {
        ...whole,
        simMax: r2(this.sim.count ? this.sim.max : 0),
        drawP95: this.draws.count ? this.draws.percentile(0.95) : null,
        drawMax: this.draws.count ? this.draws.max : null,
        cpuMax: r2(this.work.count ? this.work.max : 0),
        rafPerSec: this.playedMs > 0 && this.rafCalls > 0 ? r1((this.rafCalls * 1000) / this.playedMs) : null,
        hitchesUnmarked: this.hitchesUnmarked,
      },
      bucketSec: this.bucketMs / 1000,
      buckets: this.buckets.map((b) => ({
        ...frameWindow(b.frames, b.sim, b.long25, b.long50, b.playedMs, b.work),
        index: b.index,
        startSec: (b.index * this.bucketMs) / 1000,
        complete: b.playedMs >= this.bucketMs * 0.5,
      })),
      timeline: this.timeline.slice(),
      droppedTimeline: this.droppedTimeline,
      waves: this.waves.map((x) => ({ ...x })),
      deaths: this.deaths.map((x) => ({ ...x, telegraph: x.telegraph ? { ...x.telegraph } : null })),
      sources: [...this.sources.values()].map((x) => ({ ...x })).sort((a, b) => b.damage - a.damage),
      stats: { ...stats, damageDealt: Math.round(stats.damageDealt), damageTaken: Math.round(stats.damageTaken), highestHit: Math.round(stats.highestHit) },
      ripostes: { ...this.ripostes },
      nearMisses: { ...this.nearMisses },
      governor: {
        enabled: this.govEnabled,
        initial: this.govInitial < 0 ? 1 : this.govInitial,
        final: this.govLast < 0 ? 1 : this.govLast,
        min: this.govInitial < 0 ? 1 : this.govMin,
      },
      thermal: this.meta.kind === 'soak' ? this.thermalWindows() : null,
      ...(this.transitionCount > 0 ? {
        transitions: { count: this.transitionCount, maxMs: r1(this.transitionMax), afterFadeMaxMs: this.afterFadeMax >= 0 ? r1(this.afterFadeMax) : null },
      } : {}),
      ...(this.m2 ? { m2: this.m2.report() } : {}),
    };
  }

  /**
   * First vs last window of played time for the soak's thermal verdict: each window is 5 min, or
   * half of the complete buckets when the soak is shorter than 10 min (at least one bucket each).
   */
  thermalWindows(): ThermalWindows | null {
    const complete = this.buckets.filter((b) => b.playedMs >= this.bucketMs * 0.5);
    if (complete.length < 2) return null;
    const per = Math.max(1, Math.min(Math.round(300_000 / this.bucketMs), Math.floor(complete.length / 2)));
    const win = (list: Bucket[]): FrameWindow & { fromSec: number; toSec: number } => {
      const f = frameHistogram(), s = simHistogram(), wk = simHistogram();
      let l25 = 0, l50 = 0, played = 0;
      for (const b of list) { f.merge(b.frames); s.merge(b.sim); wk.merge(b.work); l25 += b.long25; l50 += b.long50; played += b.playedMs; }
      return {
        ...frameWindow(f, s, l25, l50, played, wk),
        fromSec: (list[0].index * this.bucketMs) / 1000,
        toSec: ((list[list.length - 1].index + 1) * this.bucketMs) / 1000,
      };
    };
    const half = this.playedMs / 2;
    return {
      first: win(complete.slice(0, per)),
      last: win(complete.slice(complete.length - per)),
      governorDownLate: this.govDownAtMs.some((t) => t >= half),
    };
  }

  // ───────────────────────── internals ─────────────────────────

  /**
   * A world is being left: close its open wave; with `carry` (soak loop) bank its player's stats and
   * forget it (without, it stays attached so report() reads its stats live).
   */
  private finishWorld(w: TelemetryWorld, carry: boolean): void {
    this.m2?.worldEnded(w.time);
    if (this.cur && this.cur.result === 'open') this.closeWave(w, w.director.phase === 'defeat' ? 'died' : 'abandoned');
    if (!carry) return;
    const s = w.player()?.player?.stats;
    if (s) {
      this.statsCarry.kills += s.kills;
      this.statsCarry.damageDealt += s.damageDealt;
      this.statsCarry.damageTaken += s.damageTaken;
      this.statsCarry.highestHit = Math.max(this.statsCarry.highestHit, s.highestHit);
      this.statsCarry.potionsUsed += s.potionsUsed;
      this.statsCarry.dodges += s.dodges;
    }
    this.world = null;
  }

  private openWave(w: TelemetryWorld): void {
    if (this.cur && this.cur.result === 'open') this.closeWave(w, 'abandoned');
    if (this.waves.length >= MAX_WAVES) { this.cur = null; return; }
    const s = w.player()?.player?.stats;
    this.curBase.damageTaken = s?.damageTaken ?? 0;
    this.curBase.potionsUsed = s?.potionsUsed ?? 0;
    this.curBase.dodges = s?.dodges ?? 0;
    const log: WaveLog = {
      wave: w.director.wave, loop: this.loopIndex, startT: r2(w.director.elapsed), clearSec: null, result: 'open',
      damageTaken: 0, flasks: 0, dodges: 0, ripostes: 0, ripostesLanded: 0, tailSec: null,
    };
    this.curTailFrom = -1;
    this.waves.push(log);
    this.cur = log;
  }

  private closeWave(w: TelemetryWorld, result: WaveLog['result']): void {
    const c = this.cur;
    if (!c) return;
    const s = w.player()?.player?.stats;
    c.result = result;
    c.damageTaken = Math.round((s?.damageTaken ?? 0) - this.curBase.damageTaken);
    c.flasks = (s?.potionsUsed ?? 0) - this.curBase.potionsUsed;
    c.dodges = (s?.dodges ?? 0) - this.curBase.dodges;
    if (result === 'cleared') {
      c.clearSec = r1(Math.max(0, w.director.elapsed - c.startT));
      if (this.curTailFrom >= 0) c.tailSec = r1(Math.max(0, w.director.elapsed - this.curTailFrom));
    }
  }

  private noteTelegraph(t: Telegraph): void {
    const end = t.start + t.duration;
    for (let i = 0; i < TELEGRAPH_RING; i++) {
      if (this.tgId[i] === t.id) { this.tgEnd[i] = end; return; }
    }
    const i = this.tgHead;
    this.tgId[i] = t.id;
    this.tgOwner[i] = t.ownerId;
    this.tgEnd[i] = end;
    this.tgHeavy[i] = t.danger === 'heavy' ? 1 : 0;
    this.tgHead = (i + 1) % TELEGRAPH_RING;
  }

  /** Did a telegraph of `ownerId` finish within the window before `time`? */
  telegraphFor(w: TelemetryWorld, ownerId: number, time: number): TelegraphCheck {
    let best = Number.NEGATIVE_INFINITY;
    let heavy = false;
    const consider = (end: number, isHeavy: boolean): void => {
      if (end > time + TELEGRAPH_EPS || end < time - TELEGRAPH_WINDOW_SEC) return;
      if (end > best) { best = end; heavy = isHeavy; }
    };
    for (let i = 0; i < TELEGRAPH_RING; i++) {
      if (this.tgId[i] >= 0 && this.tgOwner[i] === ownerId) consider(this.tgEnd[i], this.tgHeavy[i] === 1);
    }
    for (const t of w.telegraphs) if (t.ownerId === ownerId) consider(t.start + t.duration, t.danger === 'heavy');
    if (best === Number.NEGATIVE_INFINITY) return { telegraphed: false, endedAgo: null, danger: null };
    return { telegraphed: true, endedAgo: r2(Math.max(0, time - best)), danger: heavy ? 'heavy' : 'normal' };
  }

  private readonly onDamage = (e: GameEvents['damageTaken']): void => {
    const w = this.world;
    const target = e.target;
    if (!w || target.kind !== 'player') return;
    const r = e.result;
    if (!(r.total > 0) && !r.killed) return;
    const src = e.source;
    const spec = e.spec;
    const dot = spec.tags.includes('dot');
    const ability = spec.abilityId ?? null;
    const defId = src ? (src.ai?.defId ?? src.kind) : null;
    const tele = dot || !src ? null : this.telegraphFor(w, src.id, w.time);
    const key = `${defId ?? 'unknown'}|${ability ?? '-'}`;
    let s = this.sources.get(key);
    if (!s) {
      s = { attacker: src ? src.name : 'unknown', defId, ability, hits: 0, damage: 0, telegraphed: 0, untelegraphable: 0 };
      this.sources.set(key, s);
    }
    s.hits++;
    s.damage = r1(s.damage + r.total);
    if (tele === null) s.untelegraphable++;
    else if (tele.telegraphed) {
      s.telegraphed++;
      if (r.total >= 1) {
        if (w.time - this.lastDodgeAt <= NEAR_MISS_EARLY) this.nearMisses.early++;
        else this.lastTeleHitAt = w.time;
      }
    }
    if (r.killed) this.recordDeath(w, target, src, ability, dot, r.total, r.overkill, tele);
  };

  /** A Grave Step started: a telegraphed hit that landed just before it was a late riposte attempt. */
  private readonly onDodged = (e: GameEvents['dodged']): void => {
    const w = this.world;
    if (!w || e.entity.kind !== 'player') return;
    if (w.time - this.lastTeleHitAt <= NEAR_MISS_LATE) {
      this.nearMisses.late++;
      this.lastTeleHitAt = Number.NEGATIVE_INFINITY;
    }
    this.lastDodgeAt = w.time;
  };

  /** Fallback for deaths without a damage event (e.g. scripted kills). */
  private readonly onKilled = (e: GameEvents['killed']): void => {
    const w = this.world;
    if (!w || e.target.kind !== 'player') return;
    const last = this.deaths[this.deaths.length - 1];
    if (last && last.loop === this.loopIndex) return;
    const ability = e.spec?.abilityId ?? null;
    const dot = !!e.spec?.tags.includes('dot');
    this.recordDeath(w, e.target, e.killer, ability, dot, 0, 0, dot || !e.killer ? null : this.telegraphFor(w, e.killer.id, w.time));
  };

  private recordDeath(
    w: TelemetryWorld, target: Entity, src: Entity | null, ability: string | null, dot: boolean, total: number, overkill: number, tele: TelegraphCheck | null,
  ): void {
    if (this.deaths.length >= MAX_DEATHS) return;
    const st = target.player;
    this.deaths.push({
      gameT: r1(w.director.elapsed),
      wave: w.director.wave,
      loop: this.loopIndex,
      attacker: src ? src.name : 'unknown',
      defId: src ? (src.ai?.defId ?? src.kind) : null,
      elite: !!src?.vis.elite,
      ability,
      dot,
      damage: r1(total),
      lifeBefore: r1(Math.max(0, total - overkill)),
      maxLife: Math.round(target.health?.max ?? 0),
      telegraph: tele,
      dodgeCharges: st?.dodgeCharges ?? 0,
      dodgeMax: st?.dodgeMax ?? 0,
      flasks: st?.potionCharges ?? 0,
    });
  }
}
