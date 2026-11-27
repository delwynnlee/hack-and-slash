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
 */
import { AudioEngine } from '../audio/AudioEngine';
import { Haptics } from '../audio/Haptics';
import { combatIntensity } from '../audio/policy/intensity';
import { InputManager } from '../input/InputManager';
import { loadRecords, recordRun } from '../persist/records';
import { loadSettings } from '../persist/settings';
import { Renderer } from '../render/Renderer';
import { spawnNearPlayer } from '../sim/arena';
import { SIM_DT, stepWorld } from '../sim/step';
import type { InputIntent, PowerTierId } from '../sim/types';
import type { World } from '../sim/world';
import { UiManager, type UiCallbacks } from '../ui/UiManager';
import type { Settings } from './contracts';
import { ControlsViewBuilder } from './controlsView';
import { FixedStepper, FramePacer } from './loop';
import { FrameStats, type FrameSummary } from './perf';
import { onEveryGesture, watchPageLifecycle } from './platform';
import { jsHeapBytes, PerfOverlay, perfFromQuery, type PerfSample } from './perfOverlay';
import { createBackdropWorld, createLabWorld, RunEndTracker, runRecord, runSummary, startWaveFromQuery } from './run';
import type { ButtonKind } from '../input/types';

export type GameMode = 'title' | 'playing' | 'paused' | 'results';

/** The four stacked layer roots of index.html. */
export interface GameRoots { game: HTMLElement; controls: HTMLElement; hud: HTMLElement; ui: HTMLElement }

/** Longest real frame that is simulated (s); longer stalls are dropped, not replayed. */
const MAX_FRAME = 0.25;
/** Delay between the victory / defeat banner and the results screen (ms). */
const RESULTS_DELAY_MS = 1750;
/** Render rate of the animated backdrop behind the title and results screens. */
const MENU_FPS = 30;
/** Redraw rate of the frozen frame behind the pause menu (keeps it correct across resizes). */
const PAUSED_FPS = 4;

/** Clear the edge-triggered fields of an intent that has already been simulated once. */
function clearEdges(intent: InputIntent): void {
  intent.attackPressed = false;
  intent.dodgePressed = false;
  intent.potionPressed = false;
  intent.selectAt = null;
  for (let i = 0; i < 3; i++) {
    intent.abilityPressed[i] = false;
    intent.abilityAim[i] = null;
  }
}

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
  private intent: InputIntent | null = null;
  private lastFrameAt = -1;
  private menuDrawnAt = Number.NEGATIVE_INFINITY;
  private lastAlpha = 1;
  private readonly runEnd = new RunEndTracker(RESULTS_DELAY_MS);
  private runNewRecord = false;
  private raf = 0;
  private readonly disposers: (() => void)[] = [];
  private readonly perfOverlay: PerfOverlay;
  /** `?perf=` override (null = follow Settings.showFps). */
  private readonly perfForced: boolean | null;
  private readonly perfSample: PerfSample = { now: 0, intervalMs: 0, simMs: 0, workMs: 0, steps: 0, entities: 0 };
  private lastSimMs = 0;
  /** `?startWave=N` debug hook (runs open on wave N and are not recorded). */
  private readonly debugStartWave: number | undefined;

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
    this.input.onAimPreview = (p) => this.renderer.setAimPreview(p);
    this.input.onPause = () => this.pause();
    this.input.onButton = this.onControlPressed;
    // A lost WebGL context (iOS memory pressure) pauses the run instead of simulating blind.
    renderer.onContextLost = () => this.pause();
    this.input.setEnabled(false);

    this.ui = new UiManager(roots.ui, roots.hud, settings, this.callbacks);
    this.settings = this.ui.settings;
    this.tier = this.settings.lastTier;
    this.ui.setRecords(loadRecords());

    this.backdrop = createBackdropWorld();
    renderer.setWorld(this.backdrop);

    this.perfOverlay = new PerfOverlay(roots.game.ownerDocument, () => roots.game.querySelector('canvas'), {
      renderer: () => this.renderer.debugStats(),
      audioState: () => `${this.audio.contextState}${this.audio.pendingBakes > 0 ? ` (${this.audio.pendingBakes} baking)` : ''}`,
      heapBytes: jsHeapBytes,
    });
    this.perfForced = perfFromQuery(win.location?.search ?? '');
    this.debugStartWave = startWaveFromQuery(win.location?.search ?? '');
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

  destroy(): void {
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
    this.audio.unlock();
    // Normally a no-op: bakes started at boot. A player who starts within the first seconds pays the
    // remainder here, inside the screen transition, rather than as stalls during the fight.
    this.perfOverlay.runStartBakeMs = this.audio.prepareForRun();
    this.audio.setBakePace('play');
    this.perfOverlay.reset();
    this.tier = tier;
    const world = createLabWorld(tier, undefined, this.debugStartWave);
    this.world = world;
    this.renderer.setAimPreview(null);
    this.renderer.setWorld(world);
    this.stepper.reset();
    this.stats.clear();
    this.runEnd.reset();
    this.runNewRecord = false;
    this.lastFrameAt = -1;
    this.lastAlpha = 1;
    this.modeValue = 'playing';
    this.audio.startAmbience();
    this.syncInput();
  }

  private pause(): void {
    if (this.modeValue !== 'playing') return;
    this.modeValue = 'paused';
    this.ui.showPause();
    this.syncInput();
    this.audio.playUi('ui_open');
  }

  private resume(): void {
    if (this.modeValue !== 'paused' || !this.world) return;
    this.modeValue = 'playing';
    this.lastFrameAt = -1;
    this.syncInput();
  }

  private quitToTitle(): void {
    this.world = null;
    this.modeValue = 'title';
    this.renderer.setAimPreview(null);
    this.renderer.setWorld(this.backdrop);
    this.audio.stopAmbience();
    this.audio.setBakePace('menu');
    this.syncInput();
  }

  /** The run just ended: persist it at once (the results screen follows after the banner). */
  private recordFinishedRun(world: World): void {
    if (this.debugStartWave !== undefined) return; // debug runs that skipped waves are not records
    const update = recordRun(runRecord(world, this.tier));
    this.runNewRecord = update.newRecord;
    this.ui.setRecords(update.records);
  }

  private showResults(world: World): void {
    this.ui.showResults(runSummary(world, this.tier, this.runNewRecord));
    this.modeValue = 'results';
    this.syncInput();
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
    onStart: (tier) => this.startRun(tier),
    onResume: () => this.resume(),
    onRestart: () => this.startRun(this.tier),
    onQuit: () => this.quitToTitle(),
    onSettingsChanged: (s) => this.applySettings(s),
    onSpawn: (defId, elite) => { if (this.world) spawnNearPlayer(this.world, defId, elite); },
    onFirstGesture: () => this.audio.unlock(),
    onRotateOverlay: (visible) => { if (visible) this.pause(); },
  };

  // ───────────────────────── platform events ─────────────────────────

  private readonly unlockAudio = (): void => { this.audio.unlock(); };

  private onHidden(): void {
    this.pause();
    this.audio.suspend();
    this.lastFrameAt = -1;
  }

  private onShown(): void {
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
    if (!this.pacer.shouldRender(now, this.settings.frameRateCap)) return;
    const intervalMs = this.lastFrameAt < 0 ? SIM_DT * 1000 : now - this.lastFrameAt;
    this.lastFrameAt = now;
    const realDt = Math.min(MAX_FRAME, Math.max(0, intervalMs / 1000));
    const world = this.world;
    if (this.modeValue === 'playing' && world) {
      const t0 = performance.now();
      this.playFrame(world, realDt, now);
      const work = performance.now() - t0;
      this.stats.record(intervalMs, work, this.stepper.stepsThisFrame);
      if (this.perfOverlay.shown) {
        const ps = this.perfSample;
        ps.now = now;
        ps.intervalMs = intervalMs;
        ps.simMs = this.lastSimMs;
        ps.workMs = work;
        ps.steps = this.stepper.stepsThisFrame;
        ps.entities = world.entities.length;
        this.perfOverlay.frame(ps);
      }
    } else {
      this.menuFrame(now);
      this.perfOverlay.idle();
    }
  };

  private playFrame(w: World, realDt: number, now: number): void {
    this.intent = null;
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
    this.renderer.render(w, alpha, realDt);

    const p = w.player();
    if (p) {
      this.input.setPlayerAnchor(p.pos);
      this.input.setPlayerScreenPos(this.renderer.getPlayerScreenPos());
      this.input.updateControls(this.controls.build(p));
      this.audio.setListener(p.pos);
    }
    this.audio.setCombatIntensity(combatIntensity(w.director));
    this.ui.hud.update(w, realDt);
    this.ui.hud.handleFx(fx);
    this.ui.hud.setFps(this.stats.fps);

    const end = this.runEnd.update(w.director, now);
    if (end === 'record') this.recordFinishedRun(w);
    else if (end === 'results') this.showResults(w);
  }

  /** One fixed simulation step with this frame's input. */
  private readonly stepOnce = (): void => {
    const w = this.world;
    if (!w) return;
    if (this.intent === null) this.intent = this.input.sample();
    else clearEdges(this.intent);
    stepWorld(w, this.intent, SIM_DT);
  };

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
