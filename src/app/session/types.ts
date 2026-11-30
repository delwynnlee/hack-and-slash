/**
 * Session interface (SPEC §2.5). Owner: the lead (contract file; additive changes only, M2_PLAN §1.3).
 *
 * The shell (Game.ts) keeps the frame loop, input, pause, context loss, telemetry frame statistics and
 * screens, and holds AT MOST ONE GameSession. A session owns one mode's lifecycle: its world(s), its run
 * recorder, its run-end detection and its end screen. Each mode is its own file (LabSession, SoakSession;
 * stream F adds CourtyardSession, ExpeditionSession), so integrating a mode never serialises on Game.ts.
 *
 * Frame order for the session (exactly M1's): the shell samples input → steps the world (`intent` once per
 * fixed step) → drains FX → renders → HUD → telemetry observe → `afterFrame` → records the frame statistics
 * (FrameStats, RunTelemetry.frame, perf overlay) → `afterStats` (only while still playing).
 *
 * Ending: a session that ends itself drives its own end screen through `host.ui` (results, the soak report via
 * `ui.endSoak`, or the title) and returns 'end' (or calls `host.detach(this)` first when it ends outside a
 * frame hook); the shell then drops it. The shell ends a session from outside with `end(status)` (title, a new
 * session, Stop soak, context loss) after it has already dropped its reference.
 */
import type { AudioEngine } from '../../audio/AudioEngine';
import type { Renderer } from '../../render/Renderer';
import type { FxEvent, InputIntent, PowerTierId } from '../../sim/types';
import type { World } from '../../sim/world';
import type { UiManager } from '../../ui/UiManager';
import type { ChapelOpenOpts, RunSummary } from '../../ui/types';
import type { FeatureView } from '../contracts';
import type { FrameStats } from '../perf';
import type { ProfileService } from '../profile/types';
import type { RunStatus, RunTelemetry, TelemetryReport } from '../telemetry/RunTelemetry';

export type SessionKind = 'lab' | 'soak' | 'courtyard' | 'expedition';
export type SessionEnd = 'victory' | 'defeat' | 'abandoned' | 'completed' | 'stopped' | 'rest';

export interface LaunchOpts {
  /**
   * 'reset': fresh timing (a new run: the stepper and frame clock restart, frame statistics are cleared).
   * 'keep': keep the frame clock so the swap frame counts in the frame stats (the M1 `nextSoakLoop` behaviour,
   * soak loops only); the open telemetry is re-attached to the new world with the swap time.
   * 'transition': chamber / floor swap (SPEC §6.1): the stepper accumulator is reset so the next frame runs
   * exactly one SIM_DT (no 0.25 s catch-up burst), the next frame is tagged 'transition' (excluded from the frame
   * statistics; stream F adds report v3's transition bucket and the governor exclusion), and the telemetry is
   * re-attached.
   */
  clock: 'reset' | 'keep' | 'transition';
  /** Free text for logs and the timeline. */
  reason: string;
  /**
   * W0 addition: `performance.now()` when the swap began (default: when launchWorld was called). The soak passes
   * the time before it built the new world, so the reported swap time covers world creation as in M1.
   */
  startedAt?: number;
}

/** The run recorder's metadata a session chooses (the shell adds id, build, settings, device, start time). */
export interface TelemetryMeta {
  kind: 'run' | 'soak' | 'courtyard' | 'expedition';
  tier: PowerTierId;
  seed: number;
  startWave?: number;
  soakPlannedMs?: number;
  heroId?: string;
  debugDrops: boolean;
}

/** End status of a run recorder (RunTelemetry.finish). */
export type TelemetryEnd = Exclude<RunStatus, 'in progress'>;

/** What the shell offers a session. */
export interface SessionHost {
  /**
   * Show `world` as the running world: renderer world, stepper / riposte glow reset, `hud.reset()`, the frame
   * clock per `opts.clock`, telemetry re-attach for 'keep' / 'transition'. Returns the swap time (ms).
   */
  launchWorld(world: World, opts: LaunchOpts): number;
  /** Starts a run recorder attached to the current world; the SESSION owns and closes it (one per run or soak). */
  beginTelemetry(meta: TelemetryMeta): RunTelemetry;
  /**
   * W0 addition: finish the open recorder with `status` and store its report under the M1 rules (≥ 15 s of
   * play, a victory / defeat, or any soak). No-op when it is already finished.
   */
  closeTelemetry(status: TelemetryEnd): void;
  /** W0 addition: the current recorder (the one begun last), also after it finished; null before the first. */
  readonly telemetry: RunTelemetry | null;
  /** W0 addition: the current report, formatted (allocates; on demand only). */
  report(): { report: TelemetryReport; title: string; text: string } | null;
  /** W0 addition: the shell enters its 'results' mode (game input off); the session has shown its end screen. */
  enterResults(): void;
  /** W0 addition: the shell returns to the title state (world dropped, backdrop, ambience off). */
  quitToTitle(): void;
  /** W0 addition: the shell forgets `session` now (it is ending itself outside a frame hook). */
  detach(session: GameSession): void;
  readonly ui: UiManager;
  readonly renderer: Renderer;
  readonly audio: AudioEngine;
  readonly stats: FrameStats;
  readonly features: FeatureView;
  /** null for the lab and the soak. */
  readonly profile: ProfileService | null;
  /** performance.now() (ms). */
  now(): number;

  // ── Inc 2 W0 delta (OPTIONAL so older fakes compile; F implements them in Game.ts for the ExpeditionSession) ──
  /**
   * Drive the `#fade .hc-fade` overlay (SPEC §2.5, §6.1: fade out 160 ms → `launchWorld(…, { clock: 'transition' })`
   * inside the black → fade in 220 ms; CSS opacity only, so it keeps running through a synchronous bake).
   */
  fade?(black: boolean, ms: number): void;
  /** The overlay is (fading to) black. */
  readonly fadeBlack?: boolean;
  /**
   * Hold the sim WITHOUT the pause menu (the stairs summary, "Leave it?", the fade's black frames, the death rise): the
   * shell keeps rendering and pumping saves, played time does not advance, input is off. `unsuspend` returns to play.
   */
  suspend?(reason: 'stairs' | 'leaveIt' | 'transition' | 'rise'): void;
  unsuspend?(): void;
  /** End the session's world and open the Chapel (Rest, a failed Continue, the expedition's end; ambience off). */
  enterChapel?(opts?: ChapelOpenOpts): void;
}

export interface GameSession {
  readonly kind: SessionKind;
  /** The world being played (a soak replaces it every loop). */
  readonly world: World;
  /** Launch the first world and begin telemetry. Called once, after the shell's run prelude (audio unlock, bake). */
  start(host: SessionHost): void;
  /**
   * The intent for one fixed step. Absent = the shell's sampled intent (lab, courtyard, expedition). The soak
   * returns `bot.decide(w)` (M1 stepOnce behaviour). Called once per step, after clearEdges on catch-up steps.
   */
  intent?(w: World, sampled: InputIntent): InputIntent;
  /**
   * Once per rendered gameplay frame, after stepping, drainFx, render and HUD (M1: the run-end check). `fx` is
   * this frame's drained list (read only). 'end' = the session has already driven its own end screen through
   * host.ui (results, the soak report via ui.endSoak, or the title) and the shell drops it.
   */
  afterFrame(now: number, intervalMs: number, fx: readonly FxEvent[]): 'continue' | 'end';
  /**
   * W0 addition (exact M1 order): optional, once per rendered gameplay frame AFTER the shell recorded the frame
   * statistics, only while still playing. The soak's 30-min clock, pill and loop restarts run here (M1 soakFrame).
   */
  afterStats?(now: number, intervalMs: number): 'continue' | 'end';
  /** What the shell shows: 'menu' = the pause menu; 'pill' = the soak pill only (M1 soak pause). */
  pause(reason: string): 'menu' | 'pill';
  resume(): void;
  /** Safe-point save (pagehide / visibilitychange), synchronous. */
  onHidden(): void;
  /** Abandon / stop from outside (title, a new session, Stop soak, context loss). Idempotent. */
  end(status: SessionEnd): void;
  /** null for the soak (it ends on its report, not on results). */
  summary(): RunSummary | null;
}
