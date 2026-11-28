/**
 * Game — the app shell. Owns the frame loop and wires the simulation to every presentation module.
 *
 *   Renderer (PixiJS canvas in #game) · InputManager (touch controls in #controls, keyboard, gamepad)
 *   AudioEngine + Haptics · UiManager (HUD in #hud, menus in #ui) · persisted settings and records.
 *
 * Frame (requestAnimationFrame, paced by Settings.frameRateCap):
 *   1. Gamepads are polled (every frame, so taps during hit-stop are kept). FixedStepper turns real
 *      time (clamped to 0.25 s) into fixed SIM_DT steps; hit-stop drains real time instead of
 *      stepping. Input is sampled once, lazily, right before the frame's first step;
 *      later steps of the same frame see the held state with edge presses cleared. Frames that run
 *      no step (120 Hz, hit-stop) leave presses buffered inside the InputManager.
 *   2. world.drainFx() once → renderer, audio, haptics, HUD.
 *   3. Render with the interpolation alpha; push player anchor / screen position and the controls
 *      view to the input layer; audio listener and combat intensity; HUD.
 *   4. Victory / defeat: the run is recorded on the frame it ends (so quitting, restarting or the app
 *      being killed during the banner never loses it); results appear RESULTS_DELAY_MS later.
 *
 * Modes: 'title' (animated arena backdrop behind the menu), 'playing', 'paused' (pause menu over a
 * frozen frame), 'results'. The run pauses when the pause menu opens, when the page is hidden and
 * when the portrait overlay covers it; it resumes only from the menu. Menus disable game input.
 *
 * Lifecycle (iOS): visibilitychange→hidden and pagehide pause the run, suspend the AudioContext and
 * pause audio baking; on return the context is resumed (AudioEngine also retries after OS
 * interruptions, and every gesture re-runs the unlock). Every window / document listener the shell
 * adds is installed once per Game and removed by destroy(); runs themselves subscribe to nothing
 * outside their World, so run → quit → run cycles do not accumulate listeners.
 *
 * Haptics: on-screen control presses call Haptics.press() synchronously inside the pointerdown
 * handler (the only place iOS reliably plays the switch-haptic); combat-event haptics from the frame
 * loop are best-effort. See Haptics.ts.
 *
 * Perf overlay (perfOverlay.ts): `?perf=1` / `?perf=0`, otherwise Settings.showFps.
 *
 * Playtest tooling (M1 criteria 8–10 need a human on an iPhone):
 *  - Run telemetry (telemetry/RunTelemetry.ts) records every run: frame-time histograms (whole run and
 *    per minute of play), long frames, sim ms, draw calls (one shared GlDrawCounter, always attached
 *    during play), governor steps, AudioContext states, pause / background / context-loss events,
 *    per-wave clears and every hit and death with its cause. "Copy playtest report" (pause, results)
 *    formats it as Markdown (telemetry/report.ts); the report is also kept in persist/reports when
 *    the run ends, pauses or the page is hidden, so it survives an app kill.
 *  - Performance soak (soak.ts): Settings → Device tests (or `?soak=1`, `?soakMinutes=N`). The autoplay
 *    bot (autoplay.ts) drives The Ascendant on wave 10 in a loop for the chosen minutes of play, a
 *    screen wake lock keeps the display on, a pill shows time and fps, and the soak report (thermal
 *    verdict, 60 fps check) opens at the end. Soak runs never touch the lab records.
 *  - Riposte (perfect dodge): its FxEvents arm the attack button's gold glow (riposteGlow.ts).
 *
 * Sessions (M2, SPEC §2.5): the shell holds at most one GameSession (src/app/session/types.ts). The lab run
 * (session/LabSession.ts) and the soak (session/SoakSession.ts) were moved out of this file in M2 W0 with no
 * behaviour change; the shell implements SessionHost (launchWorld, telemetry, results / title) and calls the
 * session's hooks at the M1 points: `intent` per fixed step, `afterFrame` at the end of a played frame (the M1
 * run-end check), `afterStats` after the frame statistics (the M1 soak clock). New modes are new session files.
 */
import { AudioEngine } from '../audio/AudioEngine';
import { Haptics } from '../audio/Haptics';
import { combatIntensity } from '../audio/policy/intensity';
import { InputManager } from '../input/InputManager';
import { loadRecords } from '../persist/records';
import { describeSettingsLoad, loadSettings } from '../persist/settings';
import { Renderer } from '../render/Renderer';
import { spawnNearPlayer } from '../sim/arena';
import { SIM_DT, stepWorld } from '../sim/step';
import { saveReportEntry } from '../persist/reports';
import type { PowerTierId } from '../sim/types';
import type { World } from '../sim/world';
import { m2CallbackStubs } from '../ui/callbackStubs';
import { UiManager, type UiCallbacks } from '../ui/UiManager';
import { buildId } from './buildInfo';
import type { Settings } from './contracts';
import { ControlsViewBuilder } from './controlsView';
import { Features } from './features';
import { FrameIntent } from './intentEdges';
import { FixedStepper, FramePacer } from './loop';
import { FrameStats, type FrameSummary } from './perf';
import { onEveryGesture, watchPageLifecycle } from './platform';
import { GlDrawCounter, jsHeapBytes, PerfOverlay, perfFromQuery, type PerfSample } from './perfOverlay';
import type { ProfileService } from './profile/types';
import { RiposteGlow } from './riposteGlow';
import { createBackdropWorld, startWaveFromQuery } from './run';
import { LabSession } from './session/LabSession';
import { SoakSession } from './session/SoakSession';
import type { GameSession, LaunchOpts, SessionHost, TelemetryEnd, TelemetryMeta } from './session/types';
import { soakFromQuery, type SoakQuery } from './soak';
import { readDeviceInfo } from './telemetry/device';
import { formatReport, reportTitle } from './telemetry/report';
import { RunTelemetry, type TelemetryReport } from './telemetry/RunTelemetry';
import type { ButtonKind } from '../input/types';

export type GameMode = 'title' | 'playing' | 'paused' | 'results';

/** The four stacked layer roots of index.html. */
export interface GameRoots { game: HTMLElement; controls: HTMLElement; hud: HTMLElement; ui: HTMLElement }

/** Longest real frame that is simulated (s); longer stalls are dropped, not replayed. */
const MAX_FRAME = 0.25;
/** Render rate of the animated backdrop behind the title and results screens. */
const MENU_FPS = 30;
/** Redraw rate of the frozen frame behind the pause menu (keeps it correct across resizes). */
const PAUSED_FPS = 4;
/** Slow telemetry polls (governor scale, context restores) at most this often (ms). */
const SLOW_POLL_MS = 1000;
/** Runs shorter than this (ms of play) are not kept in the recent reports unless they ended. */
const REPORT_MIN_PLAY_MS = 15_000;

export class Game {
  readonly renderer: Renderer;
  readonly input: InputManager;
  readonly audio: AudioEngine;
  readonly haptics: Haptics;
  readonly ui: UiManager;

  private modeValue: GameMode = 'title';
  private world: World | null = null;
  private readonly backdrop: World;
  private tier: PowerTierId;
  private settings: Settings;
  private readonly stepper = new FixedStepper(SIM_DT, MAX_FRAME);
  private readonly pacer = new FramePacer();
  private readonly stats = new FrameStats(600);
  private readonly controls = new ControlsViewBuilder();
  private readonly frameIntent = new FrameIntent();
  private lastFrameAt = -1;
  private menuDrawnAt = Number.NEGATIVE_INFINITY;
  private lastAlpha = 1;
  private raf = 0;
  private readonly disposers: (() => void)[] = [];
  private readonly perfOverlay: PerfOverlay;
  /** `?perf=` override (null = follow Settings.showFps). */
  private readonly perfForced: boolean | null;
  private readonly perfSample: PerfSample = { now: 0, intervalMs: 0, simMs: 0, workMs: 0, steps: 0, entities: 0 };
  private lastSimMs = 0;
  /** `?startWave=N` debug hook (runs open on wave N and are not recorded). */
  private readonly debugStartWave: number | undefined;
  /** Draw calls of gameplay frames (shared by the run telemetry and the perf overlay). */
  private readonly drawCounter = new GlDrawCounter();
  private readonly gameRoot: HTMLElement;
  /** Telemetry of the current (or last finished) run or soak. */
  private telemetry: RunTelemetry | null = null;
  private slowPollAt = Number.NEGATIVE_INFINITY;
  private lastContextRestores = 0;
  private readonly riposteGlow = new RiposteGlow();
  /** The running mode (lab run, soak; M2 courtyard / expedition). Null on the title, results and report screens. */
  private session: GameSession | null = null;
  private readonly soakQuery: SoakQuery;
  /** M2 feature flags with this device's preview opt-ins (SPEC §2.6). */
  private readonly features = new Features();
  /** M2 profile (stream C's ProfileService); null until wired (the lab and the soak never use one). */
  private readonly profile: ProfileService | null = null;
  /** The next rendered frame follows a 'transition' swap: it is kept out of the frame statistics (SPEC §2.5). */
  private transitionFrame = false;

  /** Create the renderer (async GPU init), then every other module, and show the title screen. */
  static async create(roots: GameRoots, win: Window = window): Promise<Game> {
    const settings = loadSettings();
    const renderer = new Renderer(roots.game, settings);
    try {
      await renderer.init();
    } catch (err) {
      renderer.destroy();
      throw err;
    }
    return new Game(roots, settings, renderer, win);
  }

  private constructor(roots: GameRoots, settings: Settings, renderer: Renderer, private readonly win: Window) {
    this.renderer = renderer;
    this.audio = new AudioEngine(settings);
    this.haptics = new Haptics(settings);

    this.input = new InputManager(roots.controls, settings);
    this.input.setCamera(renderer);
    // The camera keeps the Revenant's body clear of the real touch controls (D1).
    this.input.onLayout = (layout) => {
      this.renderer.setControlLayout(layout);
      this.ui?.hud.setControlLayout(layout);
    };
    renderer.setControlLayout(this.input.controlLayout);
    this.input.onAimPreview = (p) => this.renderer.setAimPreview(p);
    this.input.onPause = () => this.pause('menu');
    this.input.onButton = this.onControlPressed;
    // A lost WebGL context (iOS memory pressure) pauses the run instead of simulating blind.
    renderer.onContextLost = () => {
      this.telemetry?.mark('contextLost');
      this.pause('context lost');
    };
    this.gameRoot = roots.game;
    this.input.setEnabled(false);

    this.ui = new UiManager(roots.ui, roots.hud, settings, this.callbacks);
    // Off-screen enemy arrows project through the renderer's camera (D6) and avoid the same controls.
    this.ui.hud.setCamera(renderer);
    this.ui.hud.setControlLayout(this.input.controlLayout);
    this.settings = this.ui.settings;
    this.tier = this.settings.lastTier;
    this.ui.setRecords(loadRecords());

    this.backdrop = createBackdropWorld();
    renderer.setWorld(this.backdrop);

    this.perfOverlay = new PerfOverlay(roots.game.ownerDocument, () => roots.game.querySelector('canvas'), {
      renderer: () => this.renderer.debugStats(),
      audioState: () => `${this.audio.contextState}${this.audio.pendingBakes > 0 ? ` (${this.audio.pendingBakes} baking)` : ''}`,
      heapBytes: jsHeapBytes,
      sharedDraws: this.drawCounter,
    });
    this.perfForced = perfFromQuery(win.location?.search ?? '');
    this.debugStartWave = startWaveFromQuery(win.location?.search ?? '');
    this.soakQuery = soakFromQuery(win.location?.search ?? '');
    this.syncPerfOverlay();

    this.disposers.push(
      onEveryGesture(win, this.unlockAudio),
      watchPageLifecycle(win, { hidden: () => this.onHidden(), shown: () => this.onShown() }),
    );
    roots.ui.addEventListener('click', this.onUiClick);
    this.disposers.push(() => roots.ui.removeEventListener('click', this.onUiClick));

    this.audio.setBakePace('menu');
    this.ui.showTitle();
    this.raf = win.requestAnimationFrame(this.frame);
    if (this.soakQuery.autoStart) this.startSoak(this.soakQuery.minutes ?? 5);
  }

  // ───────────────────────── public (diagnostics / automated tests) ─────────────────────────

  get mode(): GameMode { return this.modeValue; }
  /** The world of the current run (null on the title screen). */
  get currentWorld(): World | null { return this.world; }
  get powerTier(): PowerTierId { return this.tier; }

  /** Frame-time statistics of gameplay frames since the run started, plus renderer counters. */
  perf(): FrameSummary & { fps: number; sprites: number; particles: number } {
    const r = this.renderer.debugStats();
    return { ...this.stats.summary(), fps: Math.round(this.stats.fps), sprites: r.sprites, particles: r.particles };
  }

  /** The perf overlay (diagnostics / automated tests). */
  get perfPanel(): PerfOverlay { return this.perfOverlay; }

  /** Telemetry of the current or last run / soak (diagnostics / automated tests). */
  get runTelemetry(): RunTelemetry | null { return this.telemetry; }

  /** True while a performance soak runs (also while it is paused). */
  get soakActive(): boolean { return this.session instanceof SoakSession; }

  /** The current run's playtest report as Markdown (null before the first run). Also stores it. */
  reportText(): string | null {
    return this.currentReport()?.text ?? null;
  }

  destroy(): void {
    const s = this.session;
    this.session = null;
    if (s instanceof SoakSession) s.dispose();
    this.telemetry?.detach();
    this.drawCounter.detach();
    this.win.cancelAnimationFrame(this.raf);
    for (const d of this.disposers.splice(0)) d();
    this.perfOverlay.dispose();
    this.input.destroy();
    this.ui.destroy();
    this.audio.dispose();
    this.haptics.dispose();
    this.renderer.destroy();
    this.world = null;
  }

  // ───────────────────────── run lifecycle ─────────────────────────

  private startRun(tier: PowerTierId): void {
    this.beginSession(new LabSession({ tier, ...(this.debugStartWave !== undefined ? { startWave: this.debugStartWave } : {}) }));
  }

  /**
   * Start `session` (M1 order): end the running one ('abandoned') and close any open recorder, unlock audio,
   * bake what is left (inside the screen transition rather than as stalls during the fight), reset the perf
   * overlay, then the session launches its world and begins its telemetry; finally play, ambience, input.
   */
  private beginSession(session: GameSession): void {
    const prev = this.session;
    if (prev) {
      this.session = null;
      prev.end('abandoned');
    }
    this.closeTelemetry('abandoned');
    this.audio.unlock();
    // Normally a no-op: bakes started at boot. A player who starts within the first seconds pays the
    // remainder here, inside the screen transition, rather than as stalls during the fight.
    this.perfOverlay.runStartBakeMs = this.audio.prepareForRun();
    this.audio.setBakePace('play');
    this.perfOverlay.reset();
    this.tier = session instanceof LabSession ? session.tier : 'ascendant';
    this.session = session;
    session.start(this.host);
    this.modeValue = 'playing';
    this.audio.startAmbience();
    this.syncInput();
  }

  /**
   * Show `world` as the running world (SessionHost.launchWorld). 'reset': fresh timing and frame statistics;
   * 'keep': the frame clock is kept so the swap frame counts (soak loops) and the open recorder is re-attached
   * with the swap time; 'transition': fresh timing (the next frame runs one SIM_DT), the next frame is kept out
   * of the frame statistics, and the recorder is re-attached.
   */
  private launchWorld(world: World, opts: LaunchOpts): number {
    const t0 = opts.startedAt ?? performance.now();
    const lastFrameAt = this.lastFrameAt;
    this.world = world;
    this.renderer.setAimPreview(null);
    this.renderer.setWorld(world);
    this.stepper.reset();
    this.riposteGlow.reset();
    this.lastFrameAt = -1;
    this.lastAlpha = 1;
    this.ui.hud.reset();
    if (opts.clock === 'keep') this.lastFrameAt = lastFrameAt;
    else if (opts.clock === 'reset') this.stats.clear();
    else this.transitionFrame = true;
    const swapMs = performance.now() - t0;
    if (opts.clock !== 'reset') this.telemetry?.attach(world, swapMs);
    return swapMs;
  }

  private pause(reason = 'menu'): void {
    if (this.modeValue !== 'playing') return;
    this.modeValue = 'paused';
    this.telemetry?.mark('pause', reason);
    if (this.session?.pause(reason) === 'pill') {
      this.syncInput();
      return;
    }
    this.ui.showPause();
    this.syncInput();
    this.audio.playUi('ui_open');
    // Backgrounding stores the report itself (onHidden, once for every mode); a menu pause stores here.
    if (reason !== 'background') this.storeReport(false);
  }

  private resume(): void {
    if (this.modeValue !== 'paused' || !this.world) return;
    this.modeValue = 'playing';
    this.lastFrameAt = -1;
    this.telemetry?.mark('resume');
    this.session?.resume();
    this.syncInput();
  }

  private quitToTitle(): void {
    const s = this.session;
    if (s) {
      this.session = null;
      s.end('abandoned');
    }
    if (this.telemetry && !this.telemetry.finished) this.closeTelemetry('abandoned');
    this.world = null;
    this.modeValue = 'title';
    this.renderer.setAimPreview(null);
    this.renderer.setWorld(this.backdrop);
    this.audio.stopAmbience();
    this.audio.setBakePace('menu');
    this.syncInput();
  }

  /** The shell's side of the session contract (SPEC §2.5). */
  private readonly host: SessionHost = this.makeHost();

  private makeHost(): SessionHost {
    const game = this; // the getters below read live shell state
    return {
      launchWorld: (world, opts) => this.launchWorld(world, opts),
      beginTelemetry: (meta) => this.beginTelemetry(meta),
      closeTelemetry: (status) => this.closeTelemetry(status),
      get telemetry() { return game.telemetry; },
      report: () => this.currentReport(),
      enterResults: () => {
        this.modeValue = 'results';
        this.syncInput();
      },
      quitToTitle: () => this.quitToTitle(),
      detach: (session) => { if (this.session === session) this.session = null; },
      get ui() { return game.ui; },
      get renderer() { return game.renderer; },
      get audio() { return game.audio; },
      get stats() { return game.stats; },
      get features() { return game.features; },
      get profile() { return game.profile; },
      now: () => performance.now(),
    };
  }

  // ───────────────────────── telemetry / reports ─────────────────────────

  private beginTelemetry(m: TelemetryMeta): RunTelemetry {
    const startedAt = Date.now();
    const t = new RunTelemetry({
      kind: m.kind,
      id: `${m.kind}-${startedAt.toString(36)}-${(m.seed >>> 0).toString(16)}`,
      tier: m.tier,
      seed: m.seed,
      build: buildId(),
      startedAt,
      ...(m.startWave !== undefined ? { startWave: m.startWave } : {}),
      settings: { ...this.settings },
      settingsSource: describeSettingsLoad(),
      device: readDeviceInfo(this.win),
      ...(m.soakPlannedMs !== undefined ? { soakPlannedMs: m.soakPlannedMs } : {}),
      ...(m.heroId !== undefined ? { heroId: m.heroId } : {}),
      ...(m.debugDrops ? { debugDrops: true } : {}),
    });
    const world = this.world;
    if (world) t.attach(world);
    t.audioState(this.audio.contextState);
    const ds = this.renderer.debugStats();
    t.governor(ds.resolutionScale, ds.governor, ds.governorUndone);
    this.lastContextRestores = ds.contextRestores;
    this.slowPollAt = Number.NEGATIVE_INFINITY;
    this.telemetry = t;
    return t;
  }

  /** Finish the current telemetry (if still open) with `status` and store its report. */
  private closeTelemetry(status: TelemetryEnd): void {
    const t = this.telemetry;
    if (!t || t.finished) return;
    t.finish(status);
    if (t.played >= REPORT_MIN_PLAY_MS || status === 'victory' || status === 'defeat' || t.meta.kind === 'soak') this.storeReport(true);
  }

  /** Format the current report (allocates; on demand only). */
  private currentReport(): { report: TelemetryReport; title: string; text: string } | null {
    const t = this.telemetry;
    if (!t) return null;
    const report = t.report();
    return { report, title: reportTitle(report), text: formatReport(report) };
  }

  /**
   * Keep the current report in the recent-reports store (survives an app kill). Unless `force`,
   * runs with less than REPORT_MIN_PLAY_MS of play are skipped (a start-and-quit is not a session).
   */
  private storeReport(force: boolean): { title: string; text: string } | null {
    const t = this.telemetry;
    if (!t || (!force && t.played < REPORT_MIN_PLAY_MS)) return null;
    const r = this.currentReport();
    if (!r) return null;
    try {
      saveReportEntry({ id: t.meta.id, kind: t.meta.kind === 'soak' ? 'soak' : 'run', title: r.title, savedAt: Date.now(), text: r.text });
    } catch (err) {
      console.warn('[hc] could not store the playtest report', err);
    }
    return r;
  }

  /** Telemetry polls that run every frame in any mode: AudioContext state; ≤ 1 Hz: governor, context restores. */
  private pollTelemetry(now: number): void {
    const t = this.telemetry;
    if (!t || t.finished) return;
    t.audioState(this.audio.contextState);
    if (now - this.slowPollAt < SLOW_POLL_MS) return;
    this.slowPollAt = now;
    const ds = this.renderer.debugStats();
    t.governor(ds.resolutionScale, ds.governor, ds.governorUndone);
    if (ds.contextRestores !== this.lastContextRestores) {
      this.lastContextRestores = ds.contextRestores;
      t.mark('contextRestored');
    }
  }

  // ───────────────────────── performance soak ─────────────────────────

  /**
   * Start a performance soak of `minutes` of play (`?soakMinutes` overrides). Called inside the
   * Settings tap where possible (wake lock and audio unlock need the gesture). Abandons a running run.
   */
  startSoak(minutes: number): void {
    const planned = (this.soakQuery.minutes ?? minutes) * 60_000;
    this.beginSession(new SoakSession(planned, this.win.navigator));
  }

  /** Stop the soak now and show its report (soak pill Stop). */
  stopSoak(): void {
    const s = this.session;
    if (s instanceof SoakSession) s.finish('stopped');
  }

  /**
   * Game input is live only while playing with no menu open; behind menus the canvas also drops its
   * combat readouts (health bars, nameplates, numbers) so they do not show through the scrims.
   */
  private syncInput(): void {
    const enabled = this.modeValue === 'playing' && !this.ui.isMenuOpen();
    if (!enabled) this.renderer.setAimPreview(null);
    this.renderer.setReadoutsVisible(enabled);
    this.input.setEnabled(enabled);
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    this.renderer.applySettings(s);
    this.input.applySettings(s);
    this.audio.applySettings(s);
    this.haptics.applySettings(s);
    this.syncPerfOverlay();
  }

  private syncPerfOverlay(): void {
    const on = this.perfForced ?? this.settings.showFps;
    this.perfOverlay.setVisible(on);
    this.ui.hud.setFpsSuppressed(on);
  }

  /**
   * An on-screen control went down (called synchronously from the pointerdown handler, i.e. inside
   * the user gesture — the reliable path for iOS haptics). A flask press that the simulation will
   * refuse (full life / no charge) gets no tick, matching its dimmed look.
   */
  private readonly onControlPressed = (kind: ButtonKind): void => {
    if (kind === 'potion' && this.controls.view.potion.usable === false) return;
    this.haptics.press(kind);
  };

  private readonly callbacks: UiCallbacks = {
    // M2 callbacks are documented no-ops until stream F wires them (ui/callbackStubs.ts).
    ...m2CallbackStubs(),
    getPreviewFeatures: () => this.features.rows(),
    setPreviewFeature: (id, on) => { this.features.setPreview(id, on); },
    onStart: (tier) => this.startRun(tier),
    onResume: () => this.resume(),
    onRestart: () => this.startRun(this.tier),
    onQuit: () => this.quitToTitle(),
    onSettingsChanged: (s) => this.applySettings(s),
    onSpawn: (defId, elite) => { if (this.world) spawnNearPlayer(this.world, defId, elite); },
    onFirstGesture: () => this.audio.unlock(),
    onRotateOverlay: (visible) => { if (visible) this.pause('portrait'); },
    getReport: () => this.storeReport(true),
    onStartSoak: (minutes) => this.startSoak(minutes),
    onStopSoak: () => this.stopSoak(),
    onResumeSoak: () => {
      this.audio.unlock();
      this.resume();
    },
  };

  // ───────────────────────── platform events ─────────────────────────

  private readonly unlockAudio = (e?: Event): void => {
    this.audio.unlock();
    // A soak started from the URL (?soak=1) had no gesture, so its wake lock request was refused:
    // retry inside the soak's next taps (SoakSession.retryWakeOnGesture).
    const s = this.session;
    if (s instanceof SoakSession && this.modeValue === 'playing') s.retryWakeOnGesture(e);
  };

  private onHidden(): void {
    const t = this.telemetry;
    if (t && !t.finished) t.mark('hidden');
    this.pause('background');
    this.audio.suspend();
    this.lastFrameAt = -1;
    // The OS may kill a backgrounded app: keep the report of the run so far.
    this.storeReport(false);
    this.session?.onHidden();
  }

  private onShown(): void {
    const t = this.telemetry;
    if (t && !t.finished) t.mark('shown');
    this.audio.resume();
    this.lastFrameAt = -1;
  }

  private readonly onUiClick = (e: MouseEvent): void => {
    const el = e.target instanceof Element ? e.target.closest('button') : null;
    if (!el || el.disabled) return;
    this.audio.playUi(el.classList.contains('hc-back') ? 'ui_back' : 'ui_click');
  };

  // ───────────────────────── frame loop ─────────────────────────

  private readonly frame = (now: number): void => {
    this.raf = this.win.requestAnimationFrame(this.frame);
    if (this.modeValue === 'playing') {
      const tc = this.telemetry;
      if (tc && !tc.finished) tc.rafCall();
    }
    if (!this.pacer.shouldRender(now, this.settings.frameRateCap)) return;
    const intervalMs = this.lastFrameAt < 0 ? SIM_DT * 1000 : now - this.lastFrameAt;
    this.lastFrameAt = now;
    const realDt = Math.min(MAX_FRAME, Math.max(0, intervalMs / 1000));
    const world = this.world;
    if (this.modeValue === 'playing' && world) {
      // A frame right after a 'transition' swap is not a gameplay frame statistic (SPEC §2.5; stream F
      // reports it in report v3's transition bucket).
      const transition = this.transitionFrame;
      this.transitionFrame = false;
      const t0 = performance.now();
      this.playFrame(world, realDt, now, intervalMs);
      const work = performance.now() - t0;
      if (!transition) this.stats.record(intervalMs, work, this.stepper.stepsThisFrame);
      if (!this.drawCounter.attached) this.drawCounter.attach(this.gameRoot.querySelector('canvas'));
      const draws = this.drawCounter.attached ? this.drawCounter.take() : -1;
      const t = this.telemetry;
      if (t && !t.finished && !transition) t.frame(intervalMs, this.lastSimMs, draws, work);
      if (this.perfOverlay.shown) {
        const ps = this.perfSample;
        ps.now = now;
        ps.intervalMs = intervalMs;
        ps.simMs = this.lastSimMs;
        ps.workMs = work;
        ps.steps = this.stepper.stepsThisFrame;
        ps.entities = world.entities.length;
        ps.draws = draws < 0 ? 0 : draws;
        this.perfOverlay.frame(ps);
      }
      const s = this.session;
      if (s && s.afterStats && this.modeValue === 'playing' && s.afterStats(now, intervalMs) === 'end' && this.session === s) this.session = null;
    } else {
      this.menuFrame(now);
      this.drawCounter.take();
      this.perfOverlay.idle();
    }
    this.pollTelemetry(now);
  };

  private playFrame(w: World, realDt: number, now: number, intervalMs: number): void {
    this.frameIntent.beginFrame();
    // Gamepads are polled every frame (also frames with no sim step), so edges are never missed.
    this.input.pollDevices();
    // Start on a pad may have opened the pause menu just now: leave this frame unstepped.
    if (this.modeValue !== 'playing') return;
    const s0 = performance.now();
    const alpha = this.stepper.advance(realDt, w, this.settings.hitStop, this.stepOnce);
    this.lastSimMs = performance.now() - s0;
    this.lastAlpha = alpha;

    const fx = w.drainFx();
    this.renderer.handleFx(fx);
    this.audio.handleFx(fx);
    this.haptics.handleFx(fx);
    this.riposteGlow.handleFx(fx, w.playerId, w.time);
    const t = this.telemetry;
    if (t && !t.finished) t.handleFx(fx, w.playerId);
    this.renderer.render(w, alpha, realDt);

    const p = w.player();
    if (p) {
      this.input.setPlayerAnchor(p.pos);
      this.input.setPlayerScreenPos(this.renderer.getPlayerScreenPos());
      const view = this.controls.build(p);
      view.riposte = p.alive ? this.riposteGlow.fraction(w.time) : 0;
      this.input.updateControls(view);
      this.audio.setListener(p.pos);
    }
    this.audio.setCombatIntensity(combatIntensity(w.director));
    this.ui.hud.update(w, realDt);
    this.ui.hud.handleFx(fx);
    this.ui.hud.setFps(this.stats.fps);
    if (t && !t.finished) t.observe(w);

    // Run end (lab: record on the first over-frame, results after the banner; soak: next loop).
    const s = this.session;
    if (s && s.afterFrame(now, intervalMs, fx) === 'end' && this.session === s) this.session = null;
  }

  /** One fixed simulation step with this frame's input (a session may decide each step itself: the soak bot). */
  private readonly stepOnce = (): void => {
    const w = this.world;
    if (!w) return;
    const intent = this.frameIntent.next(this.sampleInput);
    const s = this.session;
    stepWorld(w, s && s.intent ? s.intent(w, intent) : intent, SIM_DT);
  };

  private readonly sampleInput = () => this.input.sample();

  /**
   * Title / results: the arena (or the finished run) keeps its fire, fog and embers alive at
   * MENU_FPS while the simulation stands still. Paused: the frozen frame is redrawn at PAUSED_FPS
   * with no time passing. Events raised meanwhile (sandbox spawns) wait for the next played frame.
   */
  private menuFrame(now: number): void {
    const paused = this.modeValue === 'paused';
    const fps = paused ? PAUSED_FPS : MENU_FPS;
    if (now - this.menuDrawnAt < 1000 / fps - 2) return;
    const dt = paused ? 0 : Math.min(MAX_FRAME, (now - this.menuDrawnAt) / 1000);
    this.menuDrawnAt = now;
    this.renderer.render(this.world ?? this.backdrop, paused ? this.lastAlpha : 1, dt);
  }
}
