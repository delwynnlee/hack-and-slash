/**
 * Menu flows (pure, no DOM; tests/ui-flows.test.ts): the routing of the M2 / Inc 2 menu actions that move between the
 * screens and the shell — title → courtyard / Chapel, Chapel → Descend / Continue / Title, the stairs ("Leave it?",
 * Descend, Rest), pause → Abandon, the results' Again / Rest — and the R18 arm rule of the title's courtyard card.
 * The UiManager owns one `MenuFlows` and gives it its screen operations (`FlowUi`) and the shell callbacks; every
 * order that matters to the shell (F) is fixed here and tested:
 *
 *  - Results **Again** after an expedition = a new expedition into the SAME Descent as the one just finished
 *    (`RunSummary.expedition.descent`, R21), clamped into the hero's unlocked range (`Settings.lastDescent` is a
 *    device-wide key, progress is per hero). After a courtyard run: a new courtyard run.
 *  - Results **Rest** = `onQuit`, then the Chapel with the Forge highlighted (R21) — after an expedition, and after a
 *    courtyard run while `ossuary` is enabled (the Chapel is the hub from Inc 2); otherwise the title.
 *  - `Settings.lastDescent` is written on Descend only (src/app/contracts.ts): the Chapel's picker keeps its choice
 *    locally until then.
 *  - Pause → **Abandon**: `onAbandonExpedition`, then the Chapel for an expedition (R21), else the title.
 *  - Stairs: Go back = NavigationLog, menus hidden, THEN `onLeaveIt('goBack')`; Leave it = NavigationLog and
 *    `onLeaveIt('leave')` (the screen then shows the summary itself); Descend = NavigationLog, menus hidden, THEN
 *    `onStairsDescend`; Rest = NavigationLog, `onRest`, THEN the Chapel with the Forge highlighted.
 *  - Title → Descend into the Ossuary: `onEnterChapel` FIRST (the shell loads or creates the hero), then the Chapel.
 */
import type { Settings } from '../../app/contracts';
import { DESCENT_COUNT } from '../../content/dungeons/ossuary/descents';
import type { ChapelOpenOpts, RunSummary, StairsSummary, UiCallbacks } from '../types';
import { navDetail } from './stairs';

export type RunKind = 'lab' | 'courtyard' | 'expedition';

/** The shell callbacks the flows call (a subset of UiCallbacks). */
export type FlowCallbacks = Pick<UiCallbacks,
  'onEnterCourtyard' | 'onEnterChapel' | 'onDescend' | 'onContinueExpedition' | 'onRest' | 'onAbandonExpedition' | 'onQuit'
  | 'onStairsDescend' | 'onLeaveIt' | 'onLeaveChapel' | 'onUiMetric'>;

/** The UiManager's side: screen switches, the hidden settings keys, the features and the profile's progress. */
export interface FlowUi {
  /** Close every menu and show the HUD (gameplay). */
  hideMenus(): void;
  /** Clear the HUD's per-run state (a new run, or the run ended). */
  resetHud(): void;
  showTitle(): void;
  showChapel(opts: ChapelOpenOpts): void;
  /** Persist hidden keys at once (validated; no-op when unchanged). */
  writeSettings(patch: Partial<Pick<Settings, 'lastDescent' | 'lastMode'>>): void;
  lastMode(): Settings['lastMode'];
  lastDescent(): number;
  /** Ask once for persistent storage (the first run start). */
  requestPersist(): void;
  /** The `ossuary` feature is enabled on this device. */
  ossuaryEnabled(): boolean;
  /** The hero's unlocked Descents, clamped to 1..5 (chapel.ts `unlockedDescents` of the current ProfileView). */
  unlockedDescents(): number;
  /** playSec for the NavigationLog (−1 outside a run). */
  playSec(): number;
}

/** Floor `d` into 1..unlocked (a non-number reads as 1). */
export function clampDescent(d: number, unlocked: number): number {
  const top = Math.min(DESCENT_COUNT, Math.max(1, Math.floor(Number.isFinite(unlocked) ? unlocked : 1)));
  const n = Math.floor(Number(d));
  return Math.min(top, Math.max(1, Number.isFinite(n) ? n : 1));
}

/**
 * The Descent results → Again starts (R21): the finished expedition's Descent (else, only when the summary carries
 * none, the last one descended into), clamped into the hero's unlocked range.
 */
export function againDescent(finished: number | null | undefined, lastDescent: number, unlocked: number): number {
  return clampDescent(finished ?? lastDescent, unlocked);
}

/** R18: the title's courtyard card needs a second press while `ossuary` is enabled and an expedition is saved. */
export function courtyardNeedsConfirm(ossuaryEnabled: boolean, savedExpedition: boolean): boolean {
  return ossuaryEnabled && savedExpedition;
}

/** Where results → Rest goes: the Chapel after an expedition, and after a courtyard run while `ossuary` is enabled. */
export function restTarget(kind: RunKind, ossuaryEnabled: boolean): 'chapel' | 'title' {
  if (kind === 'expedition') return 'chapel';
  return kind === 'courtyard' && ossuaryEnabled ? 'chapel' : 'title';
}

export class MenuFlows {
  /** What the running (or last) run is: decides the pause menu's mode and where Abandon lands. */
  runKind: RunKind = 'lab';
  /** The results on screen: their kind and, for an expedition, its Descent (Again / Rest route by them). */
  private resultsKind: RunKind = 'lab';
  private resultsDescent: number | null = null;

  constructor(private readonly ui: FlowUi, private readonly cb: FlowCallbacks) {}

  /** Title → Courtyard Spoils (after the R18 confirm), results → Again after a courtyard run. */
  enterCourtyard(): void {
    if (this.ui.lastMode() !== 'courtyard') this.ui.writeSettings({ lastMode: 'courtyard' });
    this.ui.requestPersist();
    this.runKind = 'courtyard';
    this.ui.resetHud();
    this.ui.hideMenus();
    this.cb.onEnterCourtyard();
  }

  /** Pause → Abandon (armed): the shell ends the run; an expedition lands on the Chapel (R21), anything else on the title. */
  abandon(): void {
    const expedition = this.runKind === 'expedition';
    this.cb.onAbandonExpedition();
    this.ui.resetHud();
    if (expedition) this.ui.showChapel({});
    else this.ui.showTitle();
  }

  /** Title → Descend into the Ossuary: the shell loads (or creates) the hero first, then the Chapel reads the view. */
  openChapelFromTitle(): void {
    this.ui.requestPersist();
    this.cb.onEnterChapel();
    this.ui.showChapel({});
  }

  /** Chapel → Descend into `d` (and results → Again): the only place `Settings.lastDescent` is written. */
  descend(d: number): void {
    this.ui.writeSettings({ lastDescent: d, lastMode: 'ossuary' });
    this.ui.requestPersist();
    this.runKind = 'expedition';
    this.ui.resetHud();
    this.ui.hideMenus();
    this.cb.onDescend(d);
  }

  /** Title / Chapel → Continue the saved expedition. */
  continueExpedition(): void {
    if (this.ui.lastMode() !== 'ossuary') this.ui.writeSettings({ lastMode: 'ossuary' });
    this.ui.requestPersist();
    this.runKind = 'expedition';
    this.ui.resetHud();
    this.ui.hideMenus();
    this.cb.onContinueExpedition();
  }

  /** Chapel → Title. */
  leaveChapel(): void {
    this.cb.onLeaveChapel?.();
    this.ui.showTitle();
  }

  /** Abandon the run (pause Quit, results Title / Change tier) and show the title. */
  leaveRun(): void {
    this.cb.onQuit();
    this.ui.resetHud();
    this.ui.showTitle();
  }

  // ───────── stairs (SPEC §1.4, §7.2): every choice is a report v3 NavigationLog, never a C7 decision ─────────

  private logNav(choice: 'stairsDescend' | 'stairsRest' | 'leaveIt' | 'goBack', s: StairsSummary): void {
    this.cb.onUiMetric({ kind: 'navigation', choice: { at: this.ui.playSec(), choice, detail: navDetail(s) } });
  }

  stairsGoBack(s: StairsSummary): void {
    this.logNav('goBack', s);
    this.ui.hideMenus();
    this.cb.onLeaveIt('goBack');
  }

  /**
   * "Leave it": the stairs screen shows its summary itself; the shell does nothing. Inc 3 (R5): at a floor-3 run end
   * (`s.runEnd`) the screen shows no summary — the shell answers `onLeaveIt('leave')` with the expedition results.
   */
  stairsLeaveIt(s: StairsSummary): void {
    this.logNav('leaveIt', s);
    this.cb.onLeaveIt('leave');
  }

  stairsDescend(s: StairsSummary): void {
    this.logNav('stairsDescend', s);
    this.ui.hideMenus();
    this.cb.onStairsDescend();
  }

  /** Rest: the shell checkpoints at the next floor's entry and leaves the world; the Chapel opens with Forge highlighted. */
  stairsRest(s: StairsSummary): void {
    this.logNav('stairsRest', s);
    this.cb.onRest();
    this.ui.showChapel({ highlightForge: true });
  }

  // ───────── results (SPEC §7.11, R21) ─────────

  /** The results screen opened with `summary` (remember what Again / Rest refer to). */
  resultsShown(summary: RunSummary): void {
    this.resultsKind = summary.kind ?? 'lab';
    this.resultsDescent = this.resultsKind === 'expedition' ? summary.expedition?.descent ?? null : null;
  }

  /** Results → Again: a new courtyard run, or a new expedition into the Descent just finished (R21). */
  resultsAgain(): void {
    if (this.resultsKind === 'expedition') this.descend(againDescent(this.resultsDescent, this.ui.lastDescent(), this.ui.unlockedDescents()));
    else this.enterCourtyard();
  }

  /** Results → Rest: the Chapel with the Forge highlighted (see `restTarget`), else the title. */
  resultsRest(): void {
    if (restTarget(this.resultsKind, this.ui.ossuaryEnabled()) === 'title') {
      this.leaveRun();
      return;
    }
    this.cb.onQuit();
    this.ui.resetHud();
    this.ui.showChapel({ highlightForge: true });
  }
}
