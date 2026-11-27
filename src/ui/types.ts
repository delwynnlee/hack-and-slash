/**
 * Public types of the UI layer (re-exported by UiManager.ts).
 */
import type { Settings } from '../app/contracts';
import type { PowerTierId } from '../sim/types';

/**
 * Callbacks from the menus to the game shell. The UiManager already switches its own screens before
 * calling them (e.g. it hides the menus, then calls onStart), so handlers only drive the game.
 */
export interface UiCallbacks {
  /** Start a new run at `tier` (title "Enter the Laboratory", results "Retry"). */
  onStart(tier: PowerTierId): void;
  /** Leave the pause menu and continue the run. */
  onResume(): void;
  /** Restart the current run from wave 1 at the same tier (pause menu). */
  onRestart(): void;
  /** Abandon the run and return to the title (pause "Quit to title", results "Title" / "Change tier"). */
  onQuit(): void;
  /** A setting changed (already validated and persisted). Apply it live. */
  onSettingsChanged(s: Settings): void;
  /** Sandbox: spawn enemy `defId` (a key of ENEMIES) beside the player. */
  onSpawn(defId: string, elite: boolean): void;
  /** First user-activating input (audio unlock). Called exactly once. */
  onFirstGesture(): void;
  /** Optional: the portrait "turn your iPhone" overlay appeared (true) or went away (false). */
  onRotateOverlay?(visible: boolean): void;
  /**
   * Optional: the playtest report of the current or just-finished run (Markdown) and a short title,
   * or null when there is none. Called synchronously inside a tap (the clipboard needs the gesture).
   */
  getReport?(): { title: string; text: string } | null;
  /** Optional: start a performance soak of `minutes` of play (Settings → Device tests; inside the tap). */
  onStartSoak?(minutes: number): void;
  /** Optional: the soak overlay's Stop was confirmed. */
  onStopSoak?(): void;
  /** Optional: the soak overlay's Resume was tapped (inside the tap: wake lock, audio). */
  onResumeSoak?(): void;
}

/** End-of-run statistics shown on the results screen. */
export interface RunSummary {
  outcome: 'victory' | 'defeat';
  /** Wave reached (the wave being fought at death; totalWaves on victory). */
  wave: number;
  totalWaves: number;
  timeSec: number;
  kills: number;
  damageDealt: number;
  damageTaken: number;
  highestHit: number;
  potionsUsed: number;
  dodges: number;
  tier: PowerTierId;
  /** A personal record was set (see persist/records.ts applyRun / recordRun). */
  newRecord: boolean;
}
