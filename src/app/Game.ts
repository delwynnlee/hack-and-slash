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
 *
 * M2 Inc 1 (stream F; SPEC §2.4–§2.6, §4.10, §7.3, §7.4, §9):
 *  - Courtyard Spoils (session/CourtyardSession.ts) from the title card (flag `courtyard`) and results → Again.
 *    The profile (C's createProfileService) is created at boot and loaded lazily; debug URL parameters select an
 *    in-memory hero or the `hc.dev.` namespace (debugQuery.ts). SessionHost.profile is the profile only while a
 *    courtyard session runs (null for the lab and the soak).
 *  - Bag control: ControlsView.bag comes from the session (null in the lab, so the lab's controls, camera and
 *    arrows are unchanged); its visibility is fed to Renderer.setBagShown / Hud.setBagShown whenever it changes.
 *    Its tap (or I / gamepad Back) pauses the sim and opens the inventory; closing resumes only when no other
 *    menu is open. Every menu open / close is a 'menu' safe point. Mid-run equips re-apply the hero's loadout.
 *  - Loot input: Renderer.hitLoot behind the touch layer's select hit-test, tap-through outside encounters,
 *    G / gamepad D-pad down.
 *  - Icons: ProceduralIcons, or ManifestIcons behind `manifestIcons` (never in the single-file build), injected
 *    into the renderer and the UI; painted in ≤ 4 ms slices on menu frames and ≤ 1 ms slices on gameplay frames
 *    whose CPU work was < 6 ms (SPEC §11.1).
 *  - Report v3: the courtyard recorder carries telemetry/m2.ts; UI metrics, loot taps, the prompt and the bake
 *    probe feed it; transition-tagged frames go to their own bucket.
 *
 * M2 Inc 2 (stream F; SPEC §1.1, §2.5, §6.1, §7.2, §8.4–§8.5):
 *  - The Ossuary (flag `ossuary`): title → Chapel (`onEnterChapel`, E's screen) → Descend (`onDescend`) / Continue
 *    (`onContinueExpedition`) start an ExpeditionSession (session/ExpeditionSession.ts) with the profile's expedition
 *    ops (session/expeditionOps.ts: C's nine ProfileService expedition members, required). The stairs
 *    summary's Descend / Rest / "Leave it?" and the pause menu's Floor map and Abandon are routed to the session; Rest,
 *    Abandon and a failed Continue open the Chapel (`SessionHost.enterChapel`). The routes are DOM-free
 *    (session/expeditionRoutes.ts) and inert while `ossuary` is not enabled on the device.
 *  - "Loot sessions" (courtyard or expedition) share the bag control, loot taps, tap-through, inventory wraps and the
 *    'menu' safe points. A Chapel Forge op (no session) is a 'chapel' safe point. Starting Courtyard Spoils or a new
 *    expedition (Descend) while a VALIDATED expedition is saved (ProfileView.expedition) abandons it first (R18, R21; E
 *    arms both confirms; `abandonSavedExpedition`); a stale RunDoc is left for C's rescue. A decision logged after the recorder closed (the Chapel's Forge after Rest) re-stores the
 *    report, so it reaches the C7 line.
 *  - Transitions: `SessionHost.fade` drives the `#fade` overlay (fade.ts); `suspend` holds the sim without the pause
 *    menu (fade blacks, the stairs, the rise): frames keep rendering and pumping saves, input is off, the world is not
 *    stepped. `launchWorld(…, { clock: 'transition' })` → SwapTiming (loop.ts): the next frame steps exactly one
 *    SIM_DT; the swap frame and the next are tagged (frame statistics, telemetry and the governor skip them,
 *    `Renderer.markTransitionFrame`). Held frames (suspended at the frame start) are no gameplay frames either: no
 *    FrameStats, no recorder frame or played time, no governor sample; at the stairs and the gate banner the frozen
 *    world is redrawn at MENU_FPS. Every frame is booked by `SwapTiming.book`. The floor view streams chunks with
 *    `Renderer.streamChunks(work)` each untagged frame.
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
import { FixedStepper, FramePacer, SwapTiming } from './loop';
import { FrameStats, type FrameSummary } from './perf';
import { onEveryGesture, watchPageLifecycle } from './platform';
import { GlDrawCounter, jsHeapBytes, PerfOverlay, perfFromQuery, type PerfSample } from './perfOverlay';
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
import { deleteOldReports } from '../persist/reports';
import { defaultStorage } from '../persist/storage';
import { storageUsage } from '../persist/quota';
import { allTierOneRequests } from '../render/icons/iconRequest';
import { createItemIcons, type AppItemIcons } from './icons';
import type { InventoryActions, OpResult, StorageUsage } from '../ui/types';
import type { BakeProbeResult } from './contracts';
import { RevealSession } from './session/RevealSession';
import { debugFromQuery, type DebugQuery } from './debugQuery';
import { createProfileService, type RealProfileService } from './profile/ProfileService';
import type { ProfileLoadReport } from './profile/types';
import type { SaveHealth } from '../meta/types';
import { CourtyardSession } from './session/CourtyardSession';
import { ExpeditionSession, NoExpeditionToResume } from './session/ExpeditionSession';
import { expeditionOps, type ExpeditionOps } from './session/expeditionOps';
import { abandonSavedExpedition, expeditionCallbacks } from './session/expeditionRoutes';
import { Fade } from './fade';
import { expeditionPresentation, streamFloorChunks } from './floorView';
import type { ChapelOpenOpts } from '../ui/types';
import { lootStats, lootView } from '../sim/loot/runtime';
import { probeReportText } from './telemetry/report';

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
/** Icon painting slices (SPEC §10, §11.1): menu frames, and gameplay frames whose CPU work stayed under the cap. */
const ICON_MENU_SLICE_MS = 4;
const ICON_PLAY_SLICE_MS = 1;
const ICON_PLAY_WORK_CAP_MS = 6;
/** An inventory action that cannot run (no profile: the lab). */
const NO_PROFILE: OpResult = { ok: false, reason: 'No hero in this mode' };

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
  /** M2 debug URL parameters (SPEC §8.7). */
  private readonly debugQuery: DebugQuery;
  /** M2 profile (stream C's ProfileService). Loaded lazily; only courtyard sessions see it through the host. */
  private readonly savedProfile: RealProfileService;
  private get profile(): RealProfileService {
    return this.session instanceof RevealSession ? this.session.memoryProfile : this.savedProfile;
  }
  private profileLoad: ProfileLoadReport | null = null;
  /** A courtyard run started since boot (the title's hero chip shows a hero from then on). */
  private runStarted = false;
  private lastSaveHealth: SaveHealth = 'ok';
  /** M2 item icons (SPEC §11.1), shared by the renderer (gather flights) and the UI. */
  private readonly icons: AppItemIcons;
  /** The bag control is shown (last value given to Renderer / Hud setBagShown). */
  private bagShown = false;
  /** The latest Device tests bake probe result of this app session (report v3 "Render"). */
  private probeResult: BakeProbeResult | null = null;
  private storageEstimate: { usage: number | null; quota: number | null } | null = null;
  /** Frame clock around world swaps (SPEC §2.5; loop.ts SwapTiming). */
  private readonly timing = new SwapTiming(SIM_DT, MAX_FRAME);
  /** Inc 2: the transition overlay (`#fade .hc-fade`). */
  private readonly fade: Fade;
  /** Inc 2: the sim is held without the pause menu (SessionHost.suspend), or null. */
  private suspended: string | null = null;
  /** Inc 2: the profile's expedition ops (one per profile: the pre-integration fallback keeps its RunDoc here). */
  private expOps: ExpeditionOps | null = null;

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
    this.debugQuery = debugFromQuery(win.location?.search ?? '');
    this.savedProfile = createProfileService({
      mode: this.debugQuery.mode,
      ...(this.debugQuery.heroLevel !== undefined ? { debugHeroLevel: this.debugQuery.heroLevel } : {}),
    });
    this.icons = createItemIcons(this.features);
    renderer.setItemIcons(this.icons);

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
    // M2 loot input and the bag control (SPEC §4.10, §7.3).
    this.input.onBag = () => this.openInventoryFromBag();
    this.input.lootHitTest = (x, y) => (this.modeValue === 'playing' && !this.suspended && this.lootSession ? this.renderer.hitLoot(x, y) : null);
    this.input.tapThroughAllowed = () => this.modeValue === 'playing' && !this.suspended && !!this.lootSession && this.lootSession.tapThroughAllowed();
    this.input.onLootTap = (how, gid) => this.lootSession?.report?.lootTap(how, gid);
    // A lost WebGL context (iOS memory pressure) pauses the run instead of simulating blind.
    renderer.onContextLost = () => {
      this.telemetry?.mark('contextLost');
      this.pause('context lost');
    };
    this.gameRoot = roots.game;
    this.fade = new Fade(roots.game.ownerDocument);
    this.input.setEnabled(false);

    this.ui = new UiManager(roots.ui, roots.hud, settings, this.callbacks);
    // Off-screen enemy arrows project through the renderer's camera (D6) and avoid the same controls.
    this.ui.hud.setCamera(renderer);
    this.ui.hud.setControlLayout(this.input.controlLayout);
    this.settings = this.ui.settings;
    this.tier = this.settings.lastTier;
    this.ui.setRecords(loadRecords());
    this.ui.setItemIcons(this.icons);
    this.ui.setFeatures(this.features);
    this.ui.setPlaySecSource(() => this.livePlaySec());
    // Menu frames warm the 46 tier-I base icons in slices (SPEC §11.1) while Courtyard Spoils is reachable.
    if (this.features.enabled('courtyard')) this.icons.warm(allTierOneRequests(), 'idle');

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
    this.refreshStorageEstimate();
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

  /** M2: the running Courtyard Spoils session (diagnostics / smoke), or null. */
  get courtyard(): CourtyardSession | null { return this.session instanceof CourtyardSession ? this.session : null; }

  /** Inc 2: the running expedition (diagnostics / smoke: state, room, resumeMs, transitions), or null. */
  get expedition(): ExpeditionSession | null { return this.session instanceof ExpeditionSession ? this.session : null; }

  /** The running session that has a profile, a loot runtime and the bag control (courtyard or expedition), or null. */
  private get lootSession(): CourtyardSession | ExpeditionSession | null {
    const s = this.session;
    return s instanceof CourtyardSession || s instanceof ExpeditionSession ? s : null;
  }

  /** Inc 2 diagnostics (smoke "ossuary"): the expedition's room, state and timings, or null. */
  expeditionDiag(): { state: string; floor: number; roomId: number; role: string; transitions: number; lastSwapMs: number; resumeMs: number | null; suspended: string | null; fadeBlack: boolean; bakeKey: string; presentation: string } | null {
    const e = this.expedition;
    if (!e) return null;
    const hud = e.world.director.dungeon;
    const roomId = hud?.roomId ?? e.doc.current.roomId;
    return {
      state: e.state, floor: e.floor, roomId, role: e.layout.rooms.find((r) => r.id === roomId)?.role ?? '?',
      transitions: e.transitions, lastSwapMs: e.lastSwapMs, resumeMs: e.resumeMs, suspended: this.suspended, fadeBlack: this.fade.black,
      bakeKey: this.renderer.bakeStats().key, presentation: e.presentation,
    };
  }

  /** M2: the profile service (diagnostics / smoke: `profileService.view()`). */
  get profileService(): RealProfileService { return this.profile; }

  /** M2: the item icon provider. */
  get itemIcons(): AppItemIcons { return this.icons; }

  /**
   * M2 diagnostics for the smoke spoils pass: the ground items of the current world with their screen point and
   * drawn label rect (canvas points = client points: the canvas fills the viewport), and the loot counters.
   */
  lootDiag(): { ground: { gid: number; uid: string; rarity: string; source: string; hidden: boolean; landed: boolean; state: string; roomId: number; x: number; y: number; screen: { x: number; y: number } | null; label: { x: number; y: number; w: number; h: number; faded: boolean } | null }[]; stats: ReturnType<typeof lootStats> } | null {
    const w = this.world;
    const v = w ? lootView(w) : null;
    if (!w || !v) return null;
    return {
      ground: v.ground.map((g) => ({
        gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, source: g.item.acquired.source, hidden: g.hidden, landed: w.time >= g.landAt, state: g.state, roomId: g.roomId,
        x: g.pos.x, y: g.pos.y, screen: this.renderer.lootScreenPoint(g.gid), label: this.renderer.lootLabelRect(g.gid),
      })),
      stats: lootStats(w),
    };
  }

  /** The current run's playtest report as Markdown (null before the first run). Also stores it. */
  reportText(): string | null {
    return this.currentReport()?.text ?? null;
  }

  destroy(): void {
    const s = this.session;
    this.session = null;
    if (s instanceof SoakSession) s.dispose();
    if (this.profileLoad) this.profile.flushNow('pagehide');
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

  /** Title → Courtyard Spoils, results → Again (SPEC §6.11). Only while the `courtyard` feature is enabled. */
  private startCourtyardRun(): void {
    if (!this.features.enabled('courtyard')) return;
    this.ensureProfile();
    const prev = this.session;
    if (prev) {
      // The previous session ends first, so its last writes land before the new run's ledger advance.
      this.session = null;
      prev.end('abandoned');
    }
    // R18: a saved expedition would go stale under the courtyard's run advance; while `ossuary` is enabled and the
    // profile shows a VALIDATED one (the value E's armed confirm on the courtyard card keys on), it is abandoned first
    // (its ground is lost, as items left behind). A stale RunDoc is left for C's rescue (R19: ground → recovered).
    abandonSavedExpedition(this.features.enabled('ossuary'), this.profileViewForUi(), this.ops());
    this.runStarted = true;
    const q = this.debugQuery;
    // Unlock / bake as every run start does (beginSession repeats it cheaply); the session's profile.beginRun and
    // world creation follow, inside the same screen change.
    this.audio.unlock();
    const prepareMs = this.audio.prepareForRun();
    const session = new CourtyardSession({
      profile: this.profile,
      settings: this.settings,
      namedEnabled: this.features.enabled('named'),
      ...(q.courtyardSeed !== undefined ? { runSeed: q.courtyardSeed } : {}),
      ...(q.forceDrop !== undefined ? { debugForce: q.forceDrop } : {}),
      debugDrops: q.debugDrops,
      report: { storage: () => this.storageUsage(), prepareMs, probe: () => this.probeResult },
    });
    this.beginSession(session);
    this.perfOverlay.runStartBakeMs = prepareMs;
  }

  /** Load the profile once (SPEC §8.4 reconcile runs inside). */
  private ensureProfile(): ProfileLoadReport {
    if (this.session instanceof RevealSession) return this.session.loadReport;
    if (!this.profileLoad) {
      try {
        this.profileLoad = this.profile.load();
      } catch (err) {
        console.warn('[hc] profile load failed', err);
        this.profileLoad = { source: 'new', heroId: '', reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 }, saveHealth: 'failing', notes: [String(err)] };
      }
    }
    return this.profileLoad;
  }

  /**
   * The profile view for the UI: null until a hero exists (stored, or a run started this session). With `ossuary`
   * enabled the Chapel needs the hero before any run, so the profile is loaded (the hero created on first entry).
   */
  private profileViewForUi(): ReturnType<RealProfileService['view']> | null {
    if (this.features.enabled('ossuary')) {
      this.ensureProfile();
      return this.profile.view();
    }
    if (!this.features.enabled('courtyard')) return null;
    const load = this.ensureProfile();
    if (load.source !== 'stored' && !this.runStarted) return null;
    return this.profile.view();
  }

  /** The profile's expedition ops (created once the profile is loaded). */
  private ops(): ExpeditionOps {
    this.ensureProfile();
    if (!this.expOps) this.expOps = expeditionOps(this.profile);
    return this.expOps;
  }

  /**
   * Open the Chapel (title → Chapel, Rest, Abandon, a failed Continue, results → Rest; SessionHost.enterChapel). A
   * running session ends first (the world is dropped, ambience off); the hero is loaded before E's screen reads it.
   */
  private enterChapel(opts: ChapelOpenOpts = {}): void {
    // The preview switched off mid-expedition (Device tests): Rest / Abandon of that expedition land on the title.
    if (!this.features.enabled('ossuary')) { this.quitToTitle(); return; }
    const s = this.session;
    if (s) {
      this.session = null;
      s.end('abandoned');
    }
    if (this.world || this.modeValue !== 'title') this.quitToTitle();
    this.ensureProfile();
    this.ui.showChapel(opts);
  }

  /**
   * Chapel → Descend (a new expedition into `descent`) or Continue (the saved RunDoc). A Continue that finds nothing
   * (none saved, or a stale one rescued to `recovered`) returns to the Chapel with a notice.
   */
  private startExpedition(start: { kind: 'new'; descent: number } | { kind: 'continue' }): void {
    if (!this.features.enabled('ossuary')) return;
    const tapAt = performance.now();
    this.ensureProfile();
    const prev = this.session;
    if (prev) {
      this.session = null;
      prev.end('abandoned');
    }
    // E's armed Descend while an expedition is saved ("Tap again: your saved expedition ends", R18 / R21): the saved one
    // ends ('abandoned') BEFORE C's beginExpedition, whose own fallback would rescue its ground instead.
    if (start.kind === 'new') abandonSavedExpedition(this.features.enabled('ossuary'), this.profileViewForUi(), this.ops());
    this.runStarted = true;
    const q = this.debugQuery;
    this.audio.unlock();
    const prepareMs = this.audio.prepareForRun();
    let session: ExpeditionSession;
    try {
      session = new ExpeditionSession({
        profile: this.profile,
        settings: this.settings,
        start,
        presentation: expeditionPresentation(this.features),
        vigilEnabled: this.features.enabled('vigil'),
        namedEnabled: this.features.enabled('named'),
        ...(q.dungeonSeed !== undefined ? { runSeed: q.dungeonSeed } : {}),
        ...(q.forceDrop !== undefined ? { debugForce: q.forceDrop } : {}),
        debugDrops: q.debugDrops,
        debug: { ...(q.bossPhase ? { bossPhase: q.bossPhase } : {}), ...(q.floor !== undefined ? { floor: q.floor } : {}), ...(q.revealSecret ? { revealSecret: true } : {}) },
        report: { storage: () => this.storageUsage(), prepareMs, probe: () => this.probeResult },
        ops: this.ops(),
        tapAt,
      });
    } catch (err) {
      if (!(err instanceof NoExpeditionToResume)) console.warn('[hc] expedition start failed', err);
      this.ui.showChapel({ notice: 'Your last expedition could not be resumed.' });
      return;
    }
    this.ui.setRunKind('expedition');
    this.beginSession(session);
    this.perfOverlay.runStartBakeMs = prepareMs;
  }

  /** Live playSec (the profile's, while a courtyard world runs it advances per frame). */
  private livePlaySec(): number {
    return this.session instanceof RevealSession || this.profileLoad ? this.profile.playSec() : -1;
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
    if (session instanceof LabSession) this.tier = session.tier;
    else if (session instanceof SoakSession) this.tier = 'ascendant';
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
    this.timing.launched(opts.clock);
    if (opts.clock === 'keep') this.lastFrameAt = lastFrameAt;
    else if (opts.clock === 'reset') this.stats.clear();
    else {
      // 'transition' (SPEC §2.5): the real frame clock is kept so the long frame is measured (and tagged), the
      // stepper runs exactly one SIM_DT next frame (SwapTiming), and the governor skips the tagged frames.
      this.lastFrameAt = lastFrameAt;
      this.renderer.markTransitionFrame();
    }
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
    if (reason !== 'background') {
      this.storeReport(false);
      // M2 (SPEC §8.4): a menu open is a safe point (backgrounding flushes in onHidden instead).
      if (this.lootSession) this.profile.savePoint('menu');
    }
  }

  /**
   * M2: the bag control's tap (or I / gamepad Back): pause the sim and open the inventory with the newest unseen
   * Magic+ item preselected (SPEC §7.3, §7.4). Called from the pointerup of the tap.
   */
  private openInventoryFromBag(): void {
    const c = this.lootSession;
    if (this.modeValue !== 'playing' || this.suspended || !c) return;
    this.modeValue = 'paused';
    this.telemetry?.mark('pause', 'inventory');
    c.pause('inventory');
    this.ui.showInventory('bag');
    this.syncInput();
    this.audio.playUi('ui_open');
    c.report?.inventoryOpened(this.ui.inventoryOpenMs);
    this.profile.savePoint('menu');
  }

  /** M2: the inventory closed (✕ / Escape); resume only when it closed back into gameplay. */
  private inventoryClosed(): void {
    const c = this.lootSession;
    c?.report?.inventoryClosed(performance.now());
    c?.inventoryChanged(false);
    if (c) this.profile.savePoint('menu');
    if (!this.ui.isMenuOpen()) this.resume();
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
    this.suspended = null;
    this.fade.set(false, 0);
    this.setBagShown(false);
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
      get profile() { return game.lootSession ? game.profile : null; },
      now: () => performance.now(),
      // Inc 2 (SPEC §2.5, §6.1): the transition overlay, the sim hold without the pause menu, the Chapel.
      fade: (black, ms) => this.fade.set(black, ms),
      get fadeBlack() { return game.fade.black; },
      suspend: (reason) => {
        this.suspended = reason;
        this.telemetry?.mark('pause', `suspend: ${reason}`);
        this.syncInput();
      },
      unsuspend: () => {
        if (this.suspended === null) return;
        this.suspended = null;
        this.telemetry?.mark('resume');
        this.syncInput();
      },
      enterChapel: (opts) => this.enterChapel(opts),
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
    const enabled = this.modeValue === 'playing' && !this.suspended && !this.ui.isMenuOpen();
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
    this.lootSession?.applySettings(s);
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

  /**
   * M2 inventory actions: C's ProfileService.actions plus the shell's side effects — a mid-run equip re-applies
   * the hero's loadout (the sim never reads the profile), the bag control refreshes, `ui_equip` / `forge_salvage`
   * play, and report v3 counts equips and salvage.
   */
  private readonly inventoryActions: InventoryActions = this.makeInventoryActions();

  private makeInventoryActions(): InventoryActions {
    const actions = (): InventoryActions | null => (this.profileLoad || this.features.enabled('courtyard') || this.features.enabled('ossuary') ? this.profile.actions : null);
    const wrap = <A extends unknown[]>(op: (a: InventoryActions, ...args: A) => OpResult, after?: (r: OpResult, ...args: A) => void) =>
      (...args: A): OpResult => {
        const a = actions();
        if (!a) return NO_PROFILE;
        this.ensureProfile();
        const r = op(a, ...args);
        if (after) after(r, ...args);
        return r;
      };
    const loadout = (r: OpResult): void => {
      if (!r.ok) return;
      this.lootSession?.inventoryChanged(true);
    };
    // Inc 2: a Chapel op (the Forge, the Chapel's inventory) has no session to pump saves: a 'chapel' safe point.
    const chapel = (r: OpResult): void => {
      if (r.ok && !this.lootSession && this.profileLoad) this.profile.savePoint('chapel');
    };
    return {
      equip: wrap((a, uid: string, slot?: Parameters<InventoryActions['equip']>[1]) => a.equip(uid, slot), (r) => {
        loadout(r);
        chapel(r);
        if (!r.ok) return;
        this.audio.play('ui_equip', undefined);
        this.lootSession?.report?.equipped();
      }),
      unequip: wrap((a, slot: Parameters<InventoryActions['unequip']>[0]) => a.unequip(slot), (r) => {
        loadout(r);
        chapel(r);
        if (r.ok) this.audio.play('ui_equip', undefined, 0.8, 0.85);
      }),
      salvage: wrap((a, uids: readonly string[]) => {
        const before = this.profile.view().wallet.ash;
        const r = a.salvage(uids);
        if (r.ok) {
          this.lootSession?.report?.salvagedItems(uids.length, this.profile.view().wallet.ash - before);
          this.audio.play('forge_salvage', undefined);
          this.lootSession?.inventoryChanged(false);
        }
        chapel(r);
        return r;
      }),
      markJunk: wrap((a, uid: string, on: boolean) => a.markJunk(uid, on)),
      favourite: wrap((a, uid: string, on: boolean) => a.favourite(uid, on)),
      markSeen: wrap((a, uids: readonly string[]) => a.markSeen(uids), (r) => { if (r.ok) this.lootSession?.inventoryChanged(false); }),
      sort: wrap((a) => a.sort()),
      takeRecovered: wrap((a, uid: string) => a.takeRecovered(uid), (r) => { if (r.ok) this.lootSession?.inventoryChanged(false); chapel(r); }),
      enhance: wrap((a, uid: string) => a.enhance(uid), (r) => {
        if (!r.ok) return;
        this.audio.play('forge_enhance', undefined);
        this.lootSession?.inventoryChanged(true);
        chapel(r);
      }),
      socket: wrap((a, uid: string, glyph: Parameters<InventoryActions['socket']>[1], index: number) => a.socket(uid, glyph, index)),
      unsocket: wrap((a, uid: string, index: number) => a.unsocket(uid, index)),
      seal: wrap((a, uid: string, verse: Parameters<InventoryActions['seal']>[1]) => a.seal(uid, verse)),
      toStash: wrap((a, uid: string, tab: number) => a.toStash(uid, tab)),
      toBag: wrap((a, uid: string) => a.toBag(uid)),
    };
  }

  /** Device tests → Storage: chars per hc.* key and the last `navigator.storage.estimate()` (refreshed async). */
  private storageUsage(): StorageUsage {
    const u = storageUsage(defaultStorage());
    this.refreshStorageEstimate();
    return { keys: u.keys, totalChars: u.totalChars, estimateBytes: this.storageEstimate?.usage ?? null, quotaBytes: this.storageEstimate?.quota ?? null };
  }

  private refreshStorageEstimate(): void {
    const st = (this.win.navigator as Navigator & { storage?: { estimate?: () => Promise<{ usage?: number; quota?: number }> } }).storage;
    if (!st || typeof st.estimate !== 'function') return;
    try {
      void st.estimate().then((e) => {
        this.storageEstimate = { usage: typeof e.usage === 'number' ? e.usage : null, quota: typeof e.quota === 'number' ? e.quota : null };
      }, () => undefined);
    } catch { /* not available */ }
  }

  /** Device tests → Dungeon bake probe (menu only): D measures; the result also goes to the reports list. */
  private async runBakeProbe(): Promise<BakeProbeResult> {
    const r = await this.renderer.runBakeProbe();
    this.probeResult = r;
    try {
      const at = Date.now();
      saveReportEntry({ id: `probe-${at.toString(36)}`, kind: 'run', title: `Dungeon bake probe · peak ${r.peakRtMB.toFixed(1)} MB${r.capped ? ' · capped' : ''}`, savedAt: at, text: probeReportText(r, buildId(), at, readDeviceInfo(this.win)) });
    } catch (err) {
      console.warn('[hc] could not store the bake probe report', err);
    }
    return r;
  }

  private readonly callbacks: UiCallbacks = {
    ...m2CallbackStubs(),
    // M2 (SPEC §2.4): every courtyard-facing callback is wired; the Chapel / Ossuary ones come from expeditionCallbacks below (Inc 2).
    onTryReveal: (rarity) => this.beginSession(new RevealSession(rarity, this.settings)),
    onEnterCourtyard: () => this.startCourtyardRun(),
    onOpenInventory: () => {
      // The pause menu's Inventory: the sim is already paused.
      this.lootSession?.report?.inventoryOpened(this.ui.inventoryOpenMs);
      if (this.lootSession) this.profile.savePoint('menu');
    },
    onCloseInventory: () => this.inventoryClosed(),
    // Inc 2 (SPEC §7.2, R21): pause → Abandon; title → Chapel → Descend / Continue; the stairs summary; Rest; the pause
    // menu's Floor map. DOM-free routes (session/expeditionRoutes.ts), inert while `ossuary` is not enabled.
    ...expeditionCallbacks({
      ossuaryEnabled: () => this.features.enabled('ossuary'),
      expedition: () => this.expedition,
      enterChapel: (o) => this.enterChapel(o),
      startExpedition: (start) => this.startExpedition(start),
      debugDescent: () => this.debugQuery.descent,
      quitToTitle: () => this.quitToTitle(),
    }),
    onLeaveChapel: () => { if (this.profileLoad) this.profile.savePoint('chapel'); },
    inventory: this.inventoryActions,
    getProfileView: () => this.profileViewForUi(),
    onResultsPrompt: (a) => {
      const t = this.telemetry;
      if (t?.m2) {
        t.m2.setPrompt(a);
        this.storeReport(true);
      }
    },
    onBakeProbe: () => this.runBakeProbe(),
    getStorageUsage: () => this.storageUsage(),
    deleteOldReports: (keep) => deleteOldReports(keep),
    onUiMetric: (ev) => {
      const t = this.telemetry;
      if (!t?.m2) return;
      t.m2.uiMetric(ev);
      // SPEC §9 (d): a Forge or inventory decision in the Chapel after Rest (or on the results screen) arrives after the
      // expedition's recorder closed: store its report again so the decision reaches the C7 line (as the prompt does).
      if (t.finished && t.meta.kind === 'expedition' && (ev.kind === 'decision' || ev.kind === 'navigation')) this.storeReport(true);
    },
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
    // M2 (SPEC §8.4): pagehide / hidden flush every dirty profile doc synchronously (also on the results screen).
    if (this.profileLoad && !this.lootSession) this.profile.flushNow('hidden');
  }

  private onShown(): void {
    const t = this.telemetry;
    if (t && !t.finished) t.mark('shown');
    this.audio.resume();
    this.lastFrameAt = -1;
    // M2 (SPEC §8.8): another tab or build may have written while hidden: re-read the slot caches.
    if (this.profileLoad) this.profile.onVisible();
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
    // After a 'transition' swap the next frame simulates exactly one SIM_DT, whatever its real interval (SPEC §2.5).
    const swap = this.timing.begin(now);
    const realDt = this.timing.stepDt(swap, intervalMs);
    const world = this.world;
    if (this.modeValue === 'playing' && world) {
      // A held sim (SessionHost.suspend) at the frame start: the world does not step this frame.
      const held = this.suspended !== null;
      const t0 = performance.now();
      this.playFrame(world, realDt, now, intervalMs);
      const work = performance.now() - t0;
      // The frame after a 'transition' swap and the frame that swapped (its work holds the bake) go to report v3's
      // transition bucket; held frames (a fade-out, the stairs summary, the gate banner) are no gameplay frames at all
      // (SPEC §2.5, §9): neither is in the frame statistics, the recorder's frames or played time (loop.ts book).
      const booked = this.timing.book(swap, held, intervalMs, work);
      if (booked.kind === 'gameplay') this.stats.record(intervalMs, work, this.stepper.stepsThisFrame);
      if (!this.drawCounter.attached) this.drawCounter.attach(this.gameRoot.querySelector('canvas'));
      const draws = this.drawCounter.attached ? this.drawCounter.take() : -1;
      const t = this.telemetry;
      if (t && !t.finished) {
        if (booked.kind === 'transition') t.transitionFrame(booked.transitionMs);
        else if (booked.kind === 'gameplay') t.frame(intervalMs, this.lastSimMs, draws, work);
      }
      const tagged = booked.kind === 'transition';
      // Floor view: stream the current room's neighbour chunks on light frames (D's cap inside, SPEC §6.10).
      streamFloorChunks(this.renderer, this.expedition, tagged, work);
      // Icons queued by a pickup paint in ≤ 1 ms slices, only on frames whose CPU work was light (SPEC §11.1).
      if (work < ICON_PLAY_WORK_CAP_MS && this.icons.pending > 0) this.icons.slice(ICON_PLAY_SLICE_MS, 'gameplay');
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
      // Menu frames (title, pause, inventory, results) paint queued icons in ≤ 4 ms slices (SPEC §11.1).
      if (this.icons.pending > 0) this.icons.slice(ICON_MENU_SLICE_MS, 'menu');
    }
    this.pollTelemetry(now);
    this.pollSaveHealth();
  };

  /** "Not saved" seals follow the profile's save health (SPEC §7.13). */
  private pollSaveHealth(): void {
    if (!this.profileLoad) return;
    const h = this.profile.saveHealth;
    if (h === this.lastSaveHealth) return;
    this.lastSaveHealth = h;
    this.ui.setSaveHealth(h);
  }

  /** Feed the bag control's visibility to the camera keepouts and the HUD (never called by a lab-only session). */
  private setBagShown(on: boolean): void {
    if (on === this.bagShown) return;
    this.bagShown = on;
    this.renderer.setBagShown(on);
    this.ui.hud.setBagShown(on);
  }

  private playFrame(w: World, realDt: number, now: number, intervalMs: number): void {
    this.frameIntent.beginFrame();
    // Gamepads are polled every frame (also frames with no sim step), so edges are never missed.
    this.input.pollDevices();
    // Start on a pad may have opened the pause menu just now: leave this frame unstepped.
    if (this.modeValue !== 'playing') return;
    const s0 = performance.now();
    // Inc 2: a suspended session (fade blacks, the stairs, the rise) renders and pumps saves, but the world stands still.
    const alpha = this.suspended ? this.lastAlpha : this.stepper.advance(realDt, w, this.settings.hitStop, this.stepOnce);
    this.lastSimMs = performance.now() - s0;
    this.lastAlpha = alpha;

    const fx = w.drainFx();
    this.renderer.handleFx(fx);
    this.audio.handleFx(fx);
    this.haptics.handleFx(fx);
    this.riposteGlow.handleFx(fx, w.playerId, w.time);
    const t = this.telemetry;
    if (t && !t.finished) t.handleFx(fx, w.playerId);
    if (this.suspended === null) this.renderer.render(w, alpha, realDt);
    else if (this.suspended !== 'stairs' || now - this.menuDrawnAt >= 1000 / MENU_FPS - 2) {
      // Held (SessionHost.suspend): the frame stays out of the governor's window; at the stairs summary and the gate
      // banner the frozen world is redrawn at menu cadence (a full-screen menu covers it), the fades at full rate.
      this.menuDrawnAt = now;
      this.renderer.markTransitionFrame();
      this.renderer.render(w, alpha, realDt);
    }

    const p = w.player();
    if (p) {
      this.input.setPlayerAnchor(p.pos);
      this.input.setPlayerScreenPos(this.renderer.getPlayerScreenPos());
      const view = this.controls.build(p);
      view.riposte = p.alive ? this.riposteGlow.fraction(w.time) : 0;
      // M2 bag control (SPEC §7.3): only a loot session shows it; the lab's view keeps bag null.
      const c = this.lootSession;
      view.bag = c ? c.bagView() : null;
      this.setBagShown(view.bag !== null);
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
