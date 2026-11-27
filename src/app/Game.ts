/**
 * Game — the app shell. Owns the frame loop and wires the simulation to every presentation module.
 *
 *   Renderer (PixiJS canvas in #game) · InputManager (touch controls in #controls, keyboard, gamepad)
 *   AudioEngine + Haptics · UiManager (HUD in #hud, menus in #ui) · persisted settings and records.
 *
 * Frame (requestAnimationFrame, paced by Settings.frameRateCap):
 *   1. FixedStepper turns real time (clamped to 0.25 s) into fixed SIM_DT steps; hit-stop drains real
 *      time instead of stepping. Input is sampled once, lazily, right before the frame's first step;
 *      later steps of the same frame see the held state with edge presses cleared. Frames that run
 *      no step (120 Hz, hit-stop) leave presses buffered inside the InputManager.
 *   2. world.drainFx() once → renderer, audio, haptics, HUD.
 *   3. Render with the interpolation alpha; push player anchor / screen position and the controls
 *      view to the input layer; audio listener and combat intensity; HUD.
 *   4. Victory / defeat: results (and records) appear RESULTS_DELAY_MS after the banner.
 *
 * Modes: 'title' (animated arena backdrop behind the menu), 'playing', 'paused' (pause menu over a
 * frozen frame), 'results'. The run pauses when the pause menu opens, when the page is hidden and
 * when the portrait overlay covers it; it resumes only from the menu. Menus disable game input.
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
import { createBackdropWorld, createLabWorld, isRunOver, runRecord, runSummary } from './run';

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
  private runEndedAt = -1;
  private raf = 0;
  private readonly disposers: (() => void)[] = [];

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
    this.input.onButton = () => this.haptics.light();
    this.input.setEnabled(false);

    this.ui = new UiManager(roots.ui, roots.hud, settings, this.callbacks);
    this.settings = this.ui.settings;
    this.tier = this.settings.lastTier;
    this.ui.setRecords(loadRecords());

    this.backdrop = createBackdropWorld();
    renderer.setWorld(this.backdrop);

    this.disposers.push(
      onEveryGesture(win, this.unlockAudio),
      watchPageLifecycle(win, { hidden: () => this.onHidden(), shown: () => this.onShown() }),
    );
    roots.ui.addEventListener('click', this.onUiClick);
    this.disposers.push(() => roots.ui.removeEventListener('click', this.onUiClick));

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

  destroy(): void {
    this.win.cancelAnimationFrame(this.raf);
    for (const d of this.disposers.splice(0)) d();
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
    this.tier = tier;
    const world = createLabWorld(tier);
    this.world = world;
    this.renderer.setAimPreview(null);
    this.renderer.setWorld(world);
    this.stepper.reset();
    this.stats.clear();
    this.runEndedAt = -1;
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
    this.syncInput();
  }

  private finishRun(world: World): void {
    const update = recordRun(runRecord(world, this.tier));
    this.ui.setRecords(update.records);
    this.ui.showResults(runSummary(world, this.tier, update.newRecord));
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
  }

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
      this.stats.record(intervalMs, performance.now() - t0, this.stepper.stepsThisFrame);
    } else {
      this.menuFrame(now);
    }
  };

  private playFrame(w: World, realDt: number, now: number): void {
    this.intent = null;
    const alpha = this.stepper.advance(realDt, w, this.settings.hitStop, this.stepOnce);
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

    if (isRunOver(w.director)) {
      if (this.runEndedAt < 0) this.runEndedAt = now;
      else if (now - this.runEndedAt >= RESULTS_DELAY_MS) this.finishRun(w);
    }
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
