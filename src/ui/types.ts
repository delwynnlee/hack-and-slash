/**
 * Public types of the UI layer (re-exported by UiManager.ts). Owner: the lead (contract file; changes are
 * written requests, additive only, M2_PLAN §1.3).
 *
 * M2 (SPEC §2.4, §2.9): every M2 callback is REQUIRED so the shell must wire each one; until stream F does,
 * Game.ts and ui/preview.ts spread `m2CallbackStubs()` (ui/callbackStubs.ts), whose documented defaults do
 * nothing. Type-only imports of src/meta/types.ts and src/sim/items/types.ts are allowed in ui (SPEC §2.1).
 */
import type { BakeProbeResult, FeatureId, PreviewFeatureRow, Settings } from '../app/contracts';
import type { ProfileView } from '../meta/types';
import type { CurrencyId, EquipSlot, GlyphId, VerseId } from '../sim/items/types';
import type { PowerTierId, Rarity } from '../sim/types';
import type { ScreenId } from './screens/Screen';

export type { FeatureId, PreviewFeatureRow, ProfileView, ScreenId };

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

  // ───────── M2 (SPEC §2.4). Required; stubbed by m2CallbackStubs() until the shell wires them. ─────────
  /** Title → Courtyard Spoils (Inc 1). */
  onEnterCourtyard(): void;
  /** Title → Chapel (Inc 2). */
  onEnterChapel(): void;
  /** Chapel → Descend into Descent `descent` (1..5, Inc 2). */
  onDescend(descent: number): void;
  /** Title / Chapel "Continue" (Inc 2). */
  onContinueExpedition(): void;
  /** Stairs summary → Rest at the Chapel (Inc 2). */
  onRest(): void;
  /** Bag control, pause menu or Chapel → inventory (the sim pauses while it is open). */
  onOpenInventory(): void;
  onCloseInventory(): void;
  /** Pause → Abandon (armed). */
  onAbandonExpedition(): void;
  /** Inventory operations; each returns OpResult and the UI then re-reads getProfileView(). */
  inventory: InventoryActions;
  /** The current profile snapshot, or null (no hero yet / lab). */
  getProfileView(): ProfileView | null;
  /** The results screen's optional 3-tap prompt was answered (SPEC §7.11). */
  onResultsPrompt(a: PromptAnswer): void;
  /** Settings → Device tests → Preview features: opt this device in / out (localStorage `hc.preview`, SPEC §2.6). */
  setPreviewFeature(id: FeatureId, on: boolean): void;
  /** The rows Device tests → Preview features shows (W0 addition to SPEC §2.4: E needs the list and states). */
  getPreviewFeatures(): readonly PreviewFeatureRow[];
  /** Device tests → Dungeon bake probe (SPEC §9); F wires it, D measures. Menu only, never during play. */
  onBakeProbe(): Promise<BakeProbeResult>;
  /** Device tests → Storage: chars per key, plus navigator.storage.estimate() when available. */
  getStorageUsage(): StorageUsage;
  /** Device tests → "Delete old playtest reports": keeps the newest `keepNewest`; returns reports removed. */
  deleteOldReports(keepNewest: number): number;
  /** Report v3 UX metrics (taps, dead taps, decisions, navigation), SPEC §9. Must be cheap (no allocation beyond the event). */
  onUiMetric(ev: UiMetric): void;
  /** Inc 4 tester profiles only: the verbatim free-text answer (≤ 500 chars, SPEC §9). */
  onTesterFreeText?(text: string): void;
}

/** Result of every InventoryActions call. `reason` is shown to the player ("Bag full", "Requires Lv 6", "Could not save …"). */
export interface OpResult { ok: boolean; reason?: string }

/** Inventory operations (C's ProfileService.actions implements them; equip rules come from A's sim/items/equip.ts). */
export interface InventoryActions {
  /** Equip a bag / recovered item; rings: `slot` 'ring1' | 'ring2' (default: the weaker ring). */
  equip(uid: string, slot?: EquipSlot): OpResult;
  /** Unequip to the bag (never the weapon: the weapon slot is never empty). */
  unequip(slot: EquipSlot): OpResult;
  /** Salvage bag items (never favourites or equipped items). */
  salvage(uids: readonly string[]): OpResult;
  markJunk(uid: string, on: boolean): OpResult;
  favourite(uid: string, on: boolean): OpResult;
  /**
   * Clear the "unseen" state (ItemInstance.flags.seen = true) of items the player has looked at: the preselected
   * item when the inventory opens, a tapped cell, an opened tooltip. Drives CellMarkers.unseen (ember dot) and the
   * bag badge (unseen Magic+ count, SPEC §7.3). Unknown uids are ignored; saved at the next safe point.
   */
  markSeen(uids: readonly string[]): OpResult;
  sort(): OpResult;
  /** Move a recovered item into the bag. */
  takeRecovered(uid: string): OpResult;
  /** Forge Enhance +1 (Inc 2). */
  enhance(uid: string): OpResult;
  /** Socket a glyph into socket `index` / remove it (Inc 4). */
  socket(uid: string, glyph: GlyphId, index: number): OpResult;
  unsocket(uid: string, index: number): OpResult;
  /** Seal a Verse (Inc 4; irreversible in M2). */
  seal(uid: string, verse: VerseId): OpResult;
  /** Stash moves (Inc 4, Chapel only). */
  toStash(uid: string, tab: number): OpResult;
  toBag(uid: string): OpResult;
}

/**
 * C7 decision (SPEC §9 r2 definition): an item or Forge choice with a real alternative. Deltas are fractions.
 * (a) 'mixed': equip / keep / salvage after viewing a compare with mixed deltas (one axis ≥ +1 %, the other ≤ −1 %);
 * (b) 'competing': two upgrades for one slot found on the same floor; (c) 'rareVsLegendary' with mixed deltas;
 * (d) 'forge': a Forge spend with an alternative. A clear upgrade (no axis below −1 %) is never a decision.
 */
export interface DecisionLog {
  /** playSec of the decision. */
  at: number;
  kind: 'mixed' | 'competing' | 'rareVsLegendary' | 'forge';
  action: 'equip' | 'keep' | 'salvage' | 'enhance' | 'socket';
  uid: string;
  /** The alternative (the equipped item, the competing find, the other enhance candidate). */
  otherUid: string | null;
  slot: EquipSlot | null;
  strikeDelta: number;
  toughnessDelta: number;
  /** One report line, e.g. "equipped Magic Kettle Hat (ilvl 5) over Rare Hollow Hood (ilvl 4)". */
  text: string;
}

/** Navigation choice (logged apart from C7, never counted): SPEC §9. */
export interface NavigationLog {
  at: number;
  choice: 'branch' | 'stairsDescend' | 'stairsRest' | 'secretDetour' | 'leaveIt' | 'goBack';
  detail: string;
}

/** Report v3 UX metrics (SPEC §9). `at` = performance.now() ms. */
export type UiMetric =
  | { kind: 'tap'; screen: ScreenId; target: string | null; at: number }   // target null = dead tap
  | { kind: 'inventoryOpen'; via: 'bag' | 'pause' | 'chapel'; at: number }
  | { kind: 'decision'; decision: DecisionLog }
  | { kind: 'navigation'; choice: NavigationLog };

/** Device tests → Storage (SPEC §2.4). Chars are UTF-16 code units of localStorage values. */
export interface StorageUsage { keys: { key: string; chars: number }[]; totalChars: number; estimateBytes: number | null; quotaBytes: number | null }

/** Device tests → Dungeon bake probe result: declared in app/contracts.ts (render produces it), re-exported here. */
export type { BakeProbeResult };

/** Courtyard / expedition spoils on the results screen (SPEC §2.9, §7.11). */
export interface SpoilsSummary {
  items: { uid: string; rarity: Rarity; name: string; upgrade: boolean }[];
  currency: Partial<Record<CurrencyId, number>>;
  xp: number; levelsGained: number; bestFindUid: string | null;
}

/** The optional 3-tap prompt (SPEC §7.11); null = skipped. Stored in report v3 as is. */
export interface PromptAnswer { runId: string; again: boolean | null; bestFindUid: string | null; excitement: 1 | 2 | 3 | 4 | 5 | null }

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
  // ── M2 (SPEC §2.4). Absent = a laboratory run (every M1 summary). ──
  kind?: 'lab' | 'courtyard' | 'expedition';
  spoils?: SpoilsSummary;
  /** Telemetry run id (PromptAnswer.runId). W0 addition: the prompt needs it. */
  runId?: string;
  /** The courtyard / floor area level (the results screen names it, SPEC §6.11). W0 addition. */
  areaLevel?: number;
  /**
   * Courtyard / expedition: encounters cleared (also when the hero dies after a clear, between encounters or at
   * the reliquary, where `wave - 1` is one short). Absent: the results screen uses `wave - 1`. Fix 2, QA LIFE-1.
   */
  encountersCleared?: number;
}
