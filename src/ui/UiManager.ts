/**
 * UiManager — the DOM menu shell and HUD owner.
 *
 * Wiring (app shell):
 *   const ui = new UiManager(document.getElementById('ui')!, document.getElementById('hud')!, loadSettings(), callbacks);
 *   ui.setRecords(loadRecords());  ui.showTitle();
 *   each frame in a run: ui.hud.update(world, dt); ui.hud.handleFx(fx); ui.hud.setFps(fps);
 *   pause button / Esc: ui.showPause();   run over: ui.showResults(summary);   input.setEnabled(!ui.isMenuOpen()).
 *
 * Screens: Title, Pause (with the enemy sandbox), Settings (with the Device tests tab: performance
 * soak, recent playtest reports, build), How to Play, Results and Report (a playtest report as
 * selectable text — also the clipboard fallback), one open at a time; plus the portrait "turn your
 * iPhone" overlay, the iOS install hint and the performance-soak pill. The manager switches
 * its own screens before invoking a callback (Resume hides the menus, then calls onResume), so the
 * shell only drives the game. Settings changes are validated, persisted (debounced) and reported via
 * onSettingsChanged; slider drags are coalesced to one report per animation frame.
 *
 * Input: every menu control is a real <button> / <input>; arrow keys and gamepads move focus
 * spatially, Escape / B go back (MenuNavigator). The first user-activating input anywhere calls
 * onFirstGesture once (FirstGesture; on touch that is the finger lift, see gesture.ts).
 *
 * M2 (SPEC §7; stream E). Shell (F) entry points, all additive:
 *   ui.setFeatures(features)          the FeatureView: the title shows Courtyard Spoils while `courtyard` is enabled
 *   ui.setItemIcons(provider)         render/icons provider; the UI paints its own canvases from it (IconHub)
 *   ui.showInventory('bag')           the bag control's press (inside the tap); the shell pauses the sim. The pause
 *                                     menu's Inventory opens it itself and then calls onOpenInventory. Closing (✕ /
 *                                     Escape) returns to where it came from, THEN calls onCloseInventory: the shell
 *                                     resumes only if !ui.isMenuOpen() (closing back into the pause menu keeps it paused)
 *   ui.setSaveHealth(h)               "Not saved" seals (HUD, inventory) and disabled irreversible actions (§7.13)
 *   ui.setPlaySecSource(fn)           playSec stamped on C7 decision metrics
 *   ui.setRunKind('courtyard')        only if the shell starts a courtyard run itself (the title / Again set it)
 * Inc 2 W0 delta (STUBS E replaces; F codes against them):
 *   ui.setRunKind('expedition')       the running mode is an expedition (the pause menu's dungeon mode; E adds Floor map)
 *   ui.showChapel(opts)               open the Chapel (Rest, a failed Continue, the expedition's end). W0: the title
 *   ui.showStairsSummary(summary)     the stairs: "Leave it?" first when Rare+ is left, then Descend / Rest. W0: no-op
 * Inc 3 (SPEC §6.12, §7.5, §7.7, §7.11; docs/M2_INC3_HANDOFF.md R5, R14):
 *   HUD                               the BossBar replaces the room label while `director.dungeon.boss` is set (nothing
 *                                     to call); the reveal banner follows FxEvent 'loot' 'reveal' (the item is looked up
 *                                     in getProfileView() by uid, wired here)
 *   Device tests → "Try a reveal"     Legendary / Mythic: the menus close, the HUD resets, the run kind becomes
 *                                     'courtyard' (dungeon pause menu: Abandon → onAbandonExpedition → the title), THEN
 *                                     onTryReveal(rarity). Disabled while a run is paused under Settings
 *   ui.showStairsSummary({ …, runEnd }) floor 3's end with Rare+ left (R5): only "Leave it?". Leave →
 *                                     onLeaveIt('leave') (the screen stays, its buttons locked, until the shell shows the
 *                                     results); Go back → menus hidden, then onLeaveIt('goBack')
 *   results                           `expedition.end === 'victory'`: "The Ashen Vigil is broken" (VIGIL_BROKEN_TEXT); the
 *                                     best find is resolved from the profile when it is not among this session's spoils
 * Selector contract (fixed at W0 for F's smoke "ossuary" pass; docs/M2_INC2_HANDOFF.md): .hc-title__descend,
 * .hc-title__continue, .hc-screen--chapel, .hc-chapel__descend, .hc-chapel__continue, .hc-descent[data-descent="1..5"],
 * .hc-chapel__forge, .hc-screen--forge, .hc-forge__tab[data-tab="salvage|enhance"], .hc-screen--stairs,
 * .hc-leaveit__leave, .hc-leaveit__back, .hc-stairs__descend, .hc-stairs__rest, .hc-pause__map, .hc-screen--floorMap.
 * The title's Descend card exists only while `ossuary` is enabled (FeatureView), as the courtyard card follows `courtyard`.
 * Title → Courtyard Spoils and results → Again call onEnterCourtyard (menus already hidden); results → Title calls
 * onQuit; pause → Abandon (armed) calls onAbandonExpedition (the shell ends the run like onQuit); the results prompt
 * calls onResultsPrompt once per results screen; inventory taps / decisions go to onUiMetric. The routing of these
 * flows and the Inc 2 ones (title → Chapel, Descend / Continue, the stairs, results Again = the Descent just finished,
 * Rest = onQuit then the Chapel after an expedition, or after a courtyard run while `ossuary` is on; Abandon in an
 * expedition → the Chapel) lives in the pure `expedition/flows.ts` MenuFlows (tests/ui-flows.test.ts).
 */
import { buildLabel } from '../app/buildInfo';
import type { FeatureId, FeatureView, ItemIconProvider, Settings } from '../app/contracts';
import type { ProfileView, SaveHealth } from '../meta/types';
import { BAG_SIZE } from '../meta/types';
import { itemTitle } from '../sim/items/describe';
import type { ItemInstance } from '../sim/items/types';
import { DEFAULT_SETTINGS } from '../app/contracts';
import { soakFromQuery } from '../app/soak';
import { requestPersistentStorage } from '../persist/persistentStorage';
import type { LabRecords } from '../persist/records';
import { loadReports, type ReportEntry } from '../persist/reports';
import { isStorageDurable } from '../persist/storage';
import { saveSettings } from '../persist/settings';
import { sanitizeSettings, settingsEqual } from '../persist/settingsSchema';
import type { PowerTierId } from '../sim/types';
import type { ChapelOpenOpts, StairsSummary } from './types';
import { copyText, flashLabel } from './clipboard';
import { h } from './dom';
import { FirstGesture } from './gesture';
import { Hud } from './Hud';
import { bagCount, locate } from './items/grid';
import { IconHub } from './items/icons';
import { MenuNavigator } from './nav/MenuNavigator';
import { InstallHint } from './overlays/InstallHint';
import { RotateOverlay } from './overlays/RotateOverlay';
import { SoakOverlay } from './overlays/SoakOverlay';
import { HowToScreen } from './screens/HowToScreen';
import { ChapelScreen } from './screens/ChapelScreen';
import { ForgeScreen } from './screens/ForgeScreen';
import { StairsScreen } from './screens/StairsScreen';
import { FloorMapScreen } from './screens/FloorMapScreen';
import { continueLine, savedExpedition, unlockedDescents } from './expedition/chapel';
import { MenuFlows, type RunKind } from './expedition/flows';
import { InventoryScreen, type InventoryVia } from './screens/InventoryScreen';
import { PauseScreen } from './screens/PauseScreen';
import { ReportScreen, type ReportView } from './screens/ReportScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import type { Screen, ScreenId } from './screens/Screen';
import { SettingsScreen } from './screens/SettingsScreen';
import { TitleScreen } from './screens/TitleScreen';
import { DeviceTestsPanel } from './settings/DeviceTestsPanel';
import type { RunSummary, UiCallbacks } from './types';

export type { RunSummary, UiCallbacks } from './types';
export type { ReportView } from './screens/ReportScreen';
export type { LabRecords } from '../persist/records';

/** Debounce for persisting slider drags (toggles and releases save at once). */
const SAVE_DEBOUNCE_MS = 400;
const BOOT_FADE_MS = 450;

export class UiManager {
  readonly hud: Hud;
  private readonly el: HTMLElement;
  private readonly win: Window;
  private readonly doc: Document;
  private readonly title: TitleScreen;
  private readonly pause: PauseScreen;
  private readonly settingsScreen: SettingsScreen;
  private readonly howTo: HowToScreen;
  private readonly results: ResultsScreen;
  private readonly report: ReportScreen;
  private readonly devTests: DeviceTestsPanel;
  /** Performance-soak pill (driven by the shell). */
  readonly soak: SoakOverlay;
  /** Built screens by id (M2 screens are added by stream E as they land; a missing id falls back to the title). */
  private readonly screens: Partial<Record<ScreenId, Screen>>;
  private readonly rotate: RotateOverlay;
  private readonly installHint: InstallHint;
  private readonly nav: MenuNavigator;
  private readonly gesture: FirstGesture;
  private current: Screen | null = null;
  private returnFromSettings: ScreenId = 'title';
  private returnFromHowTo: ScreenId = 'title';
  /** What Back on the report screen does. */
  private reportBack: () => void = () => this.showTitle();
  private value: Settings;
  private records: LabRecords | null = null;
  private keyboardMode = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private notifyRaf = 0;
  private persistRequested = false;
  private bootDismissed = false;
  /** M2 item icons (SPEC §2.4, §11.1), injected by the app; null until then (cells draw category silhouettes). */
  private icons: ItemIconProvider | null = null;
  /** Paints every UI icon canvas from the provider in frame slices (never inside an open). */
  readonly iconHub: IconHub;
  private readonly inventory: InventoryScreen;
  private readonly chapel: ChapelScreen;
  private readonly forge: ForgeScreen;
  private readonly stairs: StairsScreen;
  private readonly floorMap: FloorMapScreen;
  /** The routing of the M2 / Inc 2 menu actions (pure, tests/ui-flows.test.ts); it also holds the run kind. */
  private readonly flows: MenuFlows;
  /** Where the inventory returns to on close. */
  private inventoryFrom: 'pause' | 'game' | 'other' = 'game';
  private inventoryReturn: Screen | null = null;
  private features: FeatureView | null = null;
  private playSecSource: (() => number) | null = null;
  /** Results screens opened so far (`showResults`), and its value when the running pause → Abandon began (else null). */
  private resultsOpened = 0;
  private abandonMark: number | null = null;

  private readonly onPointerDown = (): void => {
    this.keyboardMode = false;
  };

  private readonly onHidden = (): void => {
    if (this.doc.visibilityState === 'hidden') this.flushSave();
  };

  constructor(root: HTMLElement, hudRoot: HTMLElement, settings: Settings, private readonly callbacks: UiCallbacks) {
    this.doc = root.ownerDocument;
    this.win = this.doc.defaultView ?? window;
    this.value = sanitizeSettings(settings);
    this.hud = new Hud(hudRoot, this.value);
    this.hud.setVisible(false);
    this.iconHub = new IconHub(this.win);
    this.hud.setToastLookup((uid) => this.toastInfo(uid));
    this.hud.setItemLookup((uid) => this.findItem(uid));
    this.flows = new MenuFlows({
      hideMenus: () => this.hideMenus(),
      resetHud: () => this.hud.reset(),
      showTitle: () => this.showTitle(),
      // Pause → Abandon of an expedition opens the Chapel after the shell ended it, unless the shell showed the results
      // instead (the floor-3 gate had already ended it: `abandonRun`); every other flow opens it as asked.
      showChapel: (opts) => { if (this.abandonMark === null || this.abandonMark === this.resultsOpened) this.showChapel(opts); },
      writeSettings: (patch) => this.change(patch, true),
      lastMode: () => this.value.lastMode,
      lastDescent: () => this.value.lastDescent,
      requestPersist: () => this.requestPersist(),
      ossuaryEnabled: () => this.featureEnabled('ossuary'),
      unlockedDescents: () => unlockedDescents(this.profileView()),
      playSec: () => this.playSecSource?.() ?? -1,
    }, callbacks);

    this.title = new TitleScreen({
      enter: (tier) => this.start(tier),
      settings: () => this.openSettings('title'),
      howTo: () => this.openHowTo('title'),
      tierChanged: (tier) => this.change({ lastTier: tier }, true),
      courtyard: () => this.flows.enterCourtyard(),
      descend: () => this.flows.openChapelFromTitle(),
      cont: () => this.flows.continueExpedition(),
    }, this.value.lastTier);
    this.pause = new PauseScreen({
      resume: () => this.resume(),
      restart: () => this.restart(),
      settings: () => this.openSettings('pause'),
      howTo: () => this.openHowTo('pause'),
      quit: () => this.quit(),
      spawn: (id, elite) => this.callbacks.onSpawn(id, elite),
      copyReport: (btn) => this.copyReport(btn, 'pause'),
      inventory: () => this.openInventoryFromPause(),
      abandon: () => this.abandonRun(),
      floorMap: () => this.openFloorMap(),
    });
    this.devTests = new DeviceTestsPanel({
      startSoak: (minutes) => this.callbacks.onStartSoak?.(minutes),
      viewReport: (entry, failed) => this.viewStoredReport(entry, failed),
      bakeProbe: () => this.callbacks.onBakeProbe(),
      previewFeatures: () => this.callbacks.getPreviewFeatures(),
      setPreviewFeature: (id, on) => { this.callbacks.setPreviewFeature(id, on); this.refreshTitle(); },
      storageUsage: () => this.callbacks.getStorageUsage(),
      deleteOldReports: (keep) => this.callbacks.deleteOldReports(keep),
      tryReveal: (rarity) => this.tryReveal(rarity),
    }, this.win);
    this.settingsScreen = new SettingsScreen({
      change: (patch, commit) => this.change(patch, commit),
      restoreDefaults: () => this.restoreDefaults(),
      back: () => this.open(this.screens[this.returnFromSettings] ?? this.title),
      heroLevel: () => this.profileView()?.hero.level ?? null,
    }, this.value, [{
      label: 'Device tests',
      el: this.devTests.el,
      onShow: () => this.refreshDeviceTests(),
      onHide: () => this.devTests.disarm(),
    }]);
    this.howTo = new HowToScreen({ back: () => this.open(this.screens[this.returnFromHowTo] ?? this.title) }, this.win);
    this.results = new ResultsScreen({
      retry: (tier) => this.start(tier),
      changeTier: () => {
        this.flows.leaveRun();
        this.title.focusTiers();
      },
      title: () => this.flows.leaveRun(),
      copyReport: (btn) => this.copyReport(btn, 'results'),
      again: () => this.flows.resultsAgain(),
      rest: () => this.flows.resultsRest(),
      prompt: (a) => this.callbacks.onResultsPrompt(a),
      resolveItem: (uid) => this.findItem(uid),
      leftHanded: () => this.value.leftHanded,
    }, this.iconHub);
    this.inventory = new InventoryScreen({
      view: () => this.profileView(),
      actions: this.callbacks.inventory,
      close: () => this.closeInventory(),
      metric: (ev) => this.callbacks.onUiMetric(ev),
      playSec: () => this.playSecSource?.() ?? -1,
      icons: this.iconHub,
      leftHanded: () => this.value.leftHanded,
    }, this.win);
    this.chapel = new ChapelScreen({
      view: () => this.profileView(),
      lastDescent: () => this.value.lastDescent,
      leftHanded: () => this.value.leftHanded,
      forgeEnabled: () => this.featureEnabled('forge'),
      descend: (d) => this.flows.descend(d),
      cont: () => this.flows.continueExpedition(),
      inventory: () => this.openInventoryFromChapel(),
      forge: () => this.openForge(),
      leave: () => this.flows.leaveChapel(),
      metric: (ev) => this.callbacks.onUiMetric(ev),
    }, this.win);
    this.forge = new ForgeScreen({
      view: () => this.profileView(),
      actions: this.callbacks.inventory,
      leftHanded: () => this.value.leftHanded,
      icons: this.iconHub,
      close: () => this.closeForge(),
      metric: (ev) => this.callbacks.onUiMetric(ev),
      playSec: () => this.playSecSource?.() ?? -1,
    }, this.win);
    this.stairs = new StairsScreen({
      leftHanded: () => this.value.leftHanded,
      goBack: (st) => this.flows.stairsGoBack(st),
      leaveIt: (st) => this.flows.stairsLeaveIt(st),
      descend: (st) => this.flows.stairsDescend(st),
      rest: (st) => this.flows.stairsRest(st),
      metric: (ev) => this.callbacks.onUiMetric(ev),
    }, this.win);
    this.floorMap = new FloorMapScreen({
      leftHanded: () => this.value.leftHanded,
      close: () => this.closeFloorMap(),
      metric: (ev) => this.callbacks.onUiMetric(ev),
    }, this.win);
    this.report = new ReportScreen({ back: () => this.reportBack() }, this.win);
    this.soak = new SoakOverlay({
      stop: () => this.callbacks.onStopSoak?.(),
      resume: () => this.callbacks.onResumeSoak?.(),
    });
    this.screens = {
      title: this.title, pause: this.pause, settings: this.settingsScreen, howto: this.howTo, results: this.results, report: this.report,
      inventory: this.inventory, chapel: this.chapel, forge: this.forge, stairs: this.stairs, floorMap: this.floorMap,
    };

    this.installHint = new InstallHint(this.win);
    this.title.footer.appendChild(this.installHint.el);
    this.rotate = new RotateOverlay(this.win, (visible) => this.callbacks.onRotateOverlay?.(visible));

    this.el = h('div', { class: 'hc-ui' }, [
      this.soak.el, this.title.el, this.pause.el, this.settingsScreen.el, this.howTo.el, this.results.el, this.report.el, this.inventory.el, this.chapel.el,
      this.forge.el, this.stairs.el, this.floorMap.el, this.rotate.el,
    ]);
    root.appendChild(this.el);

    this.nav = new MenuNavigator(this.win, this.doc, {
      activeRoot: () => this.current?.el ?? null,
      back: () => this.current?.back(),
      resume: () => { if (this.current === this.pause) this.resume(); },
      keyboardUsed: () => this.keyboardUsed(),
    });
    this.gesture = new FirstGesture(this.win, () => this.callbacks.onFirstGesture());
    this.win.addEventListener('pointerdown', this.onPointerDown, true);
    this.doc.addEventListener('visibilitychange', this.onHidden);
    this.win.addEventListener('pagehide', this.flushSave);
  }

  // ───────── public API ─────────

  /**
   * M2: the item icon provider (render/icons ProceduralIcons or ManifestIcons), injected by the app so the UI
   * never imports render. Stream E's inventory, tooltip and toasts read it through `itemIcons`.
   */
  setItemIcons(provider: ItemIconProvider | null): void {
    this.icons = provider;
    this.iconHub.setProvider(provider);
  }

  get itemIcons(): ItemIconProvider | null { return this.icons; }

  /** M2: the app's FeatureView (title cards follow it; SPEC §2.6). */
  setFeatures(features: FeatureView | null): void {
    this.features = features;
    this.refreshTitle();
  }

  /** M2: playSec for decision metrics (report v3 C7 log). */
  setPlaySecSource(fn: (() => number) | null): void {
    this.playSecSource = fn;
  }

  /** M2: what the current run is (the title and Again set it; the shell only needs this for its own starts). */
  setRunKind(kind: RunKind): void {
    this.flows.runKind = kind;
  }

  get currentRunKind(): RunKind { return this.flows.runKind; }

  /**
   * Inc 2 (SPEC §7.2): open the Chapel — Descend / Continue with the Descent picker, Inventory, Forge — after a Rest,
   * a failed Continue (`opts.notice`) or the expedition's end; `opts.highlightForge` when a Forge action is available.
   * Without the `ossuary` feature it shows the title (nothing of the Ossuary is reachable then). Safe to call again
   * while the Chapel is open (it re-reads the ProfileView).
   */
  showChapel(opts: ChapelOpenOpts = {}): void {
    if (!this.featureEnabled('ossuary')) {
      this.showTitle();
      return;
    }
    this.hud.setVisible(false);
    this.soak.hide();
    this.chapel.show(opts);
    this.open(this.chapel);
  }

  get chapelOpen(): boolean { return this.current === this.chapel; }

  /**
   * Inc 2 (SPEC §1.4, §7.2): the hero reached the stairs (the shell has suspended the sim). E's 'stairs' screen shows
   * "Leave it?" first when `s.leftBehind` is non-empty, then the floor summary with Descend (→ onStairsDescend) and
   * Rest at the Chapel (→ onRest, then the Chapel with the Forge highlighted when a Forge action is available).
   * "Leave it?" → Go back hides the menus and calls onLeaveIt('goBack'); Leave it calls onLeaveIt('leave') and shows
   * the summary. Each choice is logged as a report v3 NavigationLog (never a C7 decision).
   * Inc 3 (R5): with `s.runEnd` (floor 3's end, Rare+ left) only "Leave it?": Leave → onLeaveIt('leave') and the shell shows
   * the expedition results (the screen keeps its buttons locked until then); Go back as above.
   */
  showStairsSummary(s: StairsSummary): void {
    this.hud.setVisible(false);
    this.stairs.show(s);
    this.open(this.stairs);
  }

  get stairsOpen(): boolean { return this.current === this.stairs; }

  /** M2 (SPEC §7.13): the profile's save health ("Not saved" seals; irreversible actions disabled while failing). */
  setSaveHealth(h: SaveHealth): void {
    this.hud.setSaveHealth(h);
    if (this.current === this.inventory) this.inventory.refresh();
    if (this.current === this.chapel) this.chapel.refresh();
    if (this.current === this.forge) this.forge.refresh();
  }

  /**
   * M2: open the inventory (the bag control's press, inside the tap). The newest unseen Magic+ item is preselected
   * when `via` is 'bag'. Returns to the screen that was open (or gameplay) on close; see the module doc.
   */
  showInventory(via: InventoryVia = 'bag'): void {
    const from = this.current;
    this.inventoryFrom = from === this.pause ? 'pause' : from === null ? 'game' : 'other';
    this.inventoryReturn = from && from !== this.inventory ? from : null;
    this.inventory.prepare(via);
    this.hud.setVisible(false);
    this.open(this.inventory);
    this.callbacks.onUiMetric({ kind: 'inventoryOpen', via, at: this.nowMs() });
  }

  /** M2: the inventory's last open duration in ms (report v3 "first open"). */
  get inventoryOpenMs(): number { return this.inventory.lastOpenMs; }

  get inventoryOpen(): boolean { return this.current === this.inventory; }

  showTitle(): void {
    this.hud.setVisible(false);
    this.soak.hide();
    this.refreshTitle();
    this.open(this.title);
  }

  showPause(): void {
    this.hud.setVisible(true);
    this.pause.setMode(this.flows.runKind === 'lab' ? 'lab' : 'dungeon');
    this.pause.setFloorMap(this.flows.runKind === 'expedition');
    this.pause.el.classList.toggle('is-lh', this.value.leftHanded);
    this.open(this.pause);
  }

  hideMenus(): void {
    this.open(null);
    this.hud.setVisible(true);
  }

  showResults(summary: RunSummary): void {
    this.resultsOpened++;
    this.flows.resultsShown(summary);
    this.hud.setVisible(false);
    this.results.show(summary, this.records);
    this.open(this.results);
  }

  isMenuOpen(): boolean {
    return this.current !== null;
  }

  /**
   * Show a report (soak result, stored report). `back` runs when the player leaves it (default:
   * return to the screen that was open, or the title).
   */
  showReport(view: ReportView, back?: () => void): void {
    const from = this.current;
    this.reportBack = back ?? (() => (from && from !== this.report ? this.open(from) : this.showTitle()));
    this.report.show(view);
    this.hud.setVisible(false);
    this.open(this.report);
  }

  /** A performance soak starts: menus away, HUD and the soak pill on. */
  beginSoak(): void {
    this.hud.reset();
    this.hideMenus();
    this.soak.show();
  }

  /** The soak ended: pill away, its report shown; Back returns to the title through onQuit. */
  endSoak(view: ReportView): void {
    this.soak.hide();
    this.showReport({ ...view, backLabel: 'Title' }, () => this.flows.leaveRun());
  }

  setRecords(records: LabRecords): void {
    this.records = records;
    this.title.setRecords(records);
  }

  /** Current (validated) settings. */
  get settings(): Settings {
    return this.value;
  }

  /** Apply settings changed outside the menus (no callback, no save). */
  setSettings(s: Settings): void {
    this.value = sanitizeSettings(s);
    this.settingsScreen.sync(this.value);
    this.title.selectTier(this.value.lastTier, false);
    this.hud.setSettings(this.value);
  }

  /** Whether the portrait overlay is covering the game. */
  get rotateOverlayVisible(): boolean {
    return this.rotate.visible;
  }

  destroy(): void {
    this.flushSave();
    this.iconHub.dispose();
    this.inventory.destroy();
    this.chapel.destroy();
    this.forge.destroy();
    this.stairs.destroy();
    this.floorMap.destroy();
    if (this.notifyRaf) this.win.cancelAnimationFrame(this.notifyRaf);
    this.nav.destroy();
    this.gesture.dispose();
    this.rotate.destroy();
    this.win.removeEventListener('pointerdown', this.onPointerDown, true);
    this.doc.removeEventListener('visibilitychange', this.onHidden);
    this.win.removeEventListener('pagehide', this.flushSave);
    this.el.remove();
    this.hud.destroy();
  }

  // ───────── navigation ─────────

  private open(next: Screen | null): void {
    this.dismissBoot();
    const prev = this.current;
    if (prev === next) {
      if (next) this.focusScreen(next);
      return;
    }
    if (prev) {
      const active = this.doc.activeElement as HTMLElement | null;
      if (active && prev.el.contains(active)) active.blur();
      prev.setOpen(false);
    }
    this.current = next;
    if (next) {
      next.setOpen(true);
      this.focusScreen(next);
    }
    this.nav.setActive(next !== null);
  }

  private focusScreen(s: Screen): void {
    const target = this.keyboardMode ? s.initialFocus() : null;
    (target ?? s.el).focus({ preventScroll: true });
  }

  /** Keyboard / gamepad input arrived: focus the screen's primary control if focus is not on a control yet. */
  private keyboardUsed(): boolean {
    this.keyboardMode = true;
    const cur = this.current;
    const active = this.doc.activeElement;
    if (!cur || (active !== cur.el && cur.el.contains(active))) return false;
    const target = cur.initialFocus();
    if (!target) return false;
    target.focus({ preventScroll: true });
    return true;
  }

  private openSettings(from: ScreenId): void {
    this.returnFromSettings = from;
    this.settingsScreen.sync(this.value);
    this.open(this.settingsScreen);
  }

  /** Open Settings directly on its Device tests tab (automated tests, deep links). */
  openDeviceTests(): void {
    this.openSettings(this.current === this.pause ? 'pause' : 'title');
    this.settingsScreen.showTab(this.settingsScreen.tabCount - 1);
  }

  private refreshDeviceTests(): void {
    let entries: ReportEntry[] = [];
    try { entries = loadReports().entries; } catch { entries = []; }
    this.devTests.refresh({
      build: buildLabel(),
      storageDurable: isStorageDurable(),
      effects: this.value.effects,
      minutesOverride: soakFromQuery(this.win.location?.search ?? '').minutes,
    }, entries, this.returnFromSettings === 'pause');
  }

  /** Copy the current run's report from `from` (inside the tap); falls back to the selectable report screen. */
  private copyReport(btn: HTMLButtonElement, from: ScreenId): void {
    const r = this.callbacks.getReport?.() ?? null;
    if (!r) {
      flashLabel(btn, 'No report yet');
      return;
    }
    void copyText(r.text, this.win).then((ok) => {
      if (ok) {
        flashLabel(btn, 'Copied');
        return;
      }
      this.showReport({ eyebrow: 'Playtest report', title: r.title, text: r.text, copyFailed: true }, () => this.open(this.screens[from] ?? this.title));
    });
  }

  private viewStoredReport(entry: ReportEntry, copyFailed: boolean): void {
    this.showReport(
      { eyebrow: entry.kind === 'soak' ? 'Performance soak' : 'Playtest report', title: entry.title || 'Report', text: entry.text, copyFailed },
      () => this.open(this.settingsScreen),
    );
  }

  private openHowTo(from: ScreenId): void {
    this.returnFromHowTo = from;
    this.open(this.howTo);
  }

  private start(tier: PowerTierId): void {
    if (tier !== this.value.lastTier) this.change({ lastTier: tier }, true);
    // The title highlight remembers the mode only when there is a choice (the courtyard card is shown).
    if (this.title.courtyardShown && this.value.lastMode !== 'lab') this.change({ lastMode: 'lab' }, true);
    this.flows.runKind = 'lab';
    this.requestPersist();
    this.hud.reset();
    this.hideMenus();
    this.callbacks.onStart(tier);
  }

  /**
   * Inc 3 (SPEC §7.7): Device tests → "Try a reveal (not saved)". The panel only offers it outside a run. The menus close
   * and the HUD resets first (the UiManager switches its own screens before a callback), then the shell starts the
   * throwaway world; leaving it (pause → Abandon) returns to the title.
   */
  private tryReveal(rarity: 'legendary' | 'mythic'): void {
    this.flows.runKind = 'courtyard';
    this.hud.reset();
    this.hideMenus();
    this.callbacks.onTryReveal(rarity);
  }

  private resume(): void {
    this.hideMenus();
    this.callbacks.onResume();
  }

  private restart(): void {
    this.hud.reset();
    this.hideMenus();
    this.callbacks.onRestart();
  }

  private quit(): void {
    this.flows.leaveRun();
  }

  /**
   * Pause → Abandon (armed; MenuFlows.abandon: onAbandonExpedition, then the Chapel for an expedition, R21). When the
   * expedition had already ended at the floor-3 gate (the pause opened during its results banner), the shell answers by
   * showing those results at once (`ExpeditionSession.abandon()` → 'results'): the Chapel must not then cover them — the
   * player would lose the expedition's results and the 3-tap prompt (F × E integration).
   */
  private abandonRun(): void {
    this.abandonMark = this.resultsOpened;
    try {
      this.flows.abandon();
    } finally {
      this.abandonMark = null;
    }
  }

  // ───────── M2 / Inc 2 flows (routing in `expedition/flows.ts` MenuFlows; the screens' own steps here) ─────────

  private openInventoryFromChapel(): void {
    this.showInventory('chapel');
    this.callbacks.onOpenInventory();
  }

  /** Chapel → Forge (flag `forge`; the Chapel hides the button otherwise). */
  private openForge(): void {
    if (!this.featureEnabled('forge')) return;
    this.forge.show('salvage');
    this.open(this.forge);
  }

  /** Forge ✕ / Escape → the Chapel (re-read: the wallet and items changed). */
  private closeForge(): void {
    if (this.current !== this.forge) return;
    this.open(this.chapel);
  }

  get forgeOpen(): boolean { return this.current === this.forge; }

  /** Pause → Floor map (expeditions; read-only). */
  private openFloorMap(): void {
    let input = null;
    try { input = this.callbacks.getFloorMap(); } catch { input = null; }
    this.floorMap.show(input);
    this.hud.setVisible(false);
    this.open(this.floorMap);
  }

  /** Floor map ✕ / Escape → the pause menu. */
  private closeFloorMap(): void {
    if (this.current !== this.floorMap) return;
    this.hud.setVisible(true);
    this.open(this.pause);
  }

  get floorMapOpen(): boolean { return this.current === this.floorMap; }

  private requestPersist(): void {
    if (this.persistRequested) return;
    this.persistRequested = true;
    void requestPersistentStorage();
  }

  private openInventoryFromPause(): void {
    this.showInventory('pause');
    this.callbacks.onOpenInventory();
  }

  private closeInventory(): void {
    if (this.current !== this.inventory) return;
    if (this.inventoryFrom === 'pause') this.open(this.pause);
    else if (this.inventoryFrom === 'other' && this.inventoryReturn) this.open(this.inventoryReturn);
    else this.hideMenus();
    if (this.current === this.pause || this.current === null) this.hud.setVisible(true);
    this.inventoryReturn = null;
    this.callbacks.onCloseInventory();
  }

  /** Title card state from the features and the profile (no hero: the card invites a first run). */
  private refreshTitle(): void {
    const enabled = this.courtyardEnabled();
    const ossuary = this.featureEnabled('ossuary');
    const v = enabled || ossuary ? this.profileView() : null;
    const exp = ossuary ? savedExpedition(v) : null;
    this.title.setOssuary({ enabled: ossuary, cont: exp ? continueLine(exp) : null, highlight: this.value.lastMode === 'ossuary' });
    this.title.setCourtyard({
      enabled,
      hero: v ? { level: v.hero.level, xp: v.hero.xp, xpToNext: v.hero.xpToNext, bag: bagCount(v), bagSize: BAG_SIZE } : null,
      highlight: this.value.lastMode === 'courtyard',
    });
  }

  private courtyardEnabled(): boolean {
    return this.featureEnabled('courtyard');
  }

  /** A feature's state on this device (the FeatureView, else the Device tests rows). */
  private featureEnabled(id: FeatureId): boolean {
    if (this.features) return this.features.enabled(id);
    try {
      return this.callbacks.getPreviewFeatures().some((r) => r.id === id && r.enabled);
    } catch {
      return false;
    }
  }

  private profileView(): ProfileView | null {
    try {
      return this.callbacks.getProfileView();
    } catch {
      return null;
    }
  }

  private findItem(uid: string): ItemInstance | null {
    const v = this.profileView();
    return v ? locate(v, uid)?.item ?? null : null;
  }

  /** Pickup toast words: the item's title and its compare marker. */
  private toastInfo(uid: string): { name: string; mark: '' | '▲' | '▲▼' } | null {
    const v = this.profileView();
    const loc = v ? locate(v, uid) : null;
    if (!v || !loc) return null;
    const m = v.markers(uid);
    return { name: itemTitle(loc.item), mark: m?.compare === 'upgrade' ? '▲' : m?.compare === 'mixed' ? '▲▼' : '' };
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  private dismissBoot(): void {
    if (this.bootDismissed) return;
    this.bootDismissed = true;
    const boot = this.doc.getElementById('boot');
    if (!boot) return;
    boot.classList.add('is-leaving');
    this.win.setTimeout(() => boot.remove(), BOOT_FADE_MS);
  }

  // ───────── settings ─────────

  private change(patch: Partial<Settings>, commit: boolean): void {
    const next = sanitizeSettings({ ...this.value, ...patch });
    if (settingsEqual(next, this.value)) {
      if (commit) this.flushSave();
      return;
    }
    this.value = next;
    this.hud.setSettings(next);
    if (patch.lastTier !== undefined) {
      this.title.selectTier(next.lastTier, false);
      this.settingsScreen.sync(next);
    }
    this.scheduleSave(commit);
    this.notify(commit);
  }

  private restoreDefaults(): void {
    this.value = sanitizeSettings(DEFAULT_SETTINGS);
    this.settingsScreen.sync(this.value);
    this.title.selectTier(this.value.lastTier, false);
    this.hud.setSettings(this.value);
    this.scheduleSave(true);
    this.notify(true);
  }

  private notify(now: boolean): void {
    if (now) {
      if (this.notifyRaf) this.win.cancelAnimationFrame(this.notifyRaf);
      this.notifyRaf = 0;
      this.callbacks.onSettingsChanged(this.value);
      return;
    }
    if (this.notifyRaf) return;
    this.notifyRaf = this.win.requestAnimationFrame(() => {
      this.notifyRaf = 0;
      this.callbacks.onSettingsChanged(this.value);
    });
  }

  private scheduleSave(now: boolean): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (now) {
      saveSettings(this.value);
      return;
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      saveSettings(this.value);
    }, SAVE_DEBOUNCE_MS);
  }

  private readonly flushSave = (): void => {
    if (this.saveTimer === null) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    saveSettings(this.value);
  };
}
