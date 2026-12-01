/**
 * Public types of the UI layer (re-exported by UiManager.ts). Owner: the lead (contract file; changes are
 * written requests, additive only, M2_PLAN §1.3).
 *
 * M2 (SPEC §2.4, §2.9): every M2 callback is REQUIRED so the shell must wire each one; until stream F does,
 * Game.ts and ui/preview.ts spread `m2CallbackStubs()` (ui/callbackStubs.ts), whose documented defaults do
 * nothing. Type-only imports of src/meta/types.ts and src/sim/items/types.ts are allowed in ui (SPEC §2.1).
 */
import type { BakeProbeResult, FeatureId, FloorGateResult, PreviewFeatureRow, Settings } from '../app/contracts';
import type { ExpeditionStats, ProfileView } from '../meta/types';
import type { DungeonLayout } from '../sim/dungeon/types';
import type { CurrencyId, EquipSlot, GlyphId, VerseId } from '../sim/items/types';
import type { PowerTierId, Rarity } from '../sim/types';
import type { ScreenId } from './screens/Screen';

export type { FeatureId, FloorGateResult, PreviewFeatureRow, ProfileView, ScreenId };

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

  // ───────── Inc 2 W0 delta (SPEC §1.4, §7.2). Required; stubbed by m2CallbackStubs() until F wires them. ─────────
  /**
   * Stairs summary → Descend: the NEXT floor of the current expedition (the UiManager has hidden the menus; the shell
   * fades and launches floor + 1's entry chamber). Not `onDescend` (a new expedition from the Chapel) and not
   * `onContinueExpedition` (resume a saved RunDoc). Stub: no-op.
   */
  onStairsDescend(): void;
  /**
   * "Leave it?" answered (Rare+ ground loot left on the floor, SPEC §1.4, §4.8). 'leave': E shows the stairs summary
   * itself (the shell does nothing); 'goBack': E hides the menus and the shell resumes play after clearing the stairs
   * exit (B's `cancelExit`, so it does not re-trigger at once). E logs the NavigationLog 'leaveIt' / 'goBack' through
   * onUiMetric itself. Stub: no-op.
   */
  onLeaveIt(choice: 'leave' | 'goBack'): void;
  /** Pause → Floor map (read-only, expeditions only): the inputs of E's floor-map model; null outside an expedition. Stub: null. */
  getFloorMap(): FloorMapInput | null;
  /** Optional: Chapel → back to the title (the shell may flush a 'chapel' safe point). */
  onLeaveChapel?(): void;

  // ───────── Inc 3 W0 delta (SPEC §7.7, §7.12; M2_PLAN §4.2). Required; stubbed by m2CallbackStubs() until F wires it. ─────────
  /**
   * Settings → Device tests → "Try a reveal (not saved)" (E's button, inside the tap): the player picked `rarity`. F starts
   * a throwaway world on an IN-MEMORY hero (nothing is ever written; SPEC §8.7) with one veiled drop of that rarity next to
   * the hero (`LootContext.debugForce`, which picks from the whole named catalogue whatever the pool), so the beam, the
   * reveal ceremony and the Mythic's halo can be seen; the report flags "debug drops: yes". Leaving it returns to the
   * title. Works whatever the `named` flag says (it is a device test). Stub: no-op.
   */
  onTryReveal(rarity: 'legendary' | 'mythic'): void;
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

/**
 * Inc 2 W0 delta: what the pause menu's Floor map draws from (SPEC §7.2), built by F's ExpeditionSession from its
 * layout, the RunDoc and the live world. E's pure floor-map model (ui/floormap, tested by `ui-floormap`) owns the
 * visibility rule: a room is drawn when visited or SEEN — a door-edge neighbour of a visited room (derived, not saved;
 * the secret only once revealed, then through its 'secretLink' edge); markers from `layout.rooms[].marker`; the
 * stairs once seen; the sealed Vigil gate on floor 3 (marker 'gate').
 */
export interface FloorMapInput {
  layout: DungeonLayout;
  /** OSSUARY_FLOORS[floor − 1].name (content/dungeons/ossuary/descents.ts). */
  floorName: string;
  currentRoomId: number;
  /** RunDoc.rooms.visited plus the current room. */
  visited: readonly number[];
  /** RunDoc.rooms.cleared (plus the current room once cleared). */
  cleared: readonly number[];
  secretRevealed: boolean;
  /** Rare+ ground items left per room (RunDoc.ground + the live world's, veiled ones as their rarity): the rarity dots. */
  groundRare: readonly { roomId: number; rarity: Rarity }[];
}

/**
 * Inc 2 W0 delta: the stairs summary (SPEC §1.4, §7.2), built by F when the director sets exit `{ kind: 'stairs' }`;
 * E's 'stairs' screen shows "Leave it?" first when `leftBehind` is non-empty, then the summary with Descend /
 * Rest at the Chapel (thumb column, bottom). Floors 1–2 only (floor 3 ends at the sealed gate → expedition results).
 */
export interface StairsSummary {
  descent: number; floor: number; floors: number;
  /** 'The Charnel Stair'. */
  floorName: string;
  /** playSec spent on this floor. */
  timeSec: number;
  /** This floor only (RunDoc.floorStats): kills, elites, rooms, items by rarity, Ash, Embers, XP, levels, best find. */
  stats: ExpeditionStats;
  /** This floor's items (names, ▲ marks) for the best find and the rarity row. */
  spoils: SpoilsSummary;
  /** Rare+ items still on the ground anywhere on the floor; non-empty → "Leave it?" first. */
  leftBehind: readonly { uid: string; rarity: Rarity; name: string; roomId: number }[];
  /**
   * Inc 3 W0 (lead decision, owner ruling 2026-12-01 item 5: floor 3's end asks "Leave it?" like the stairs): set when
   * the expedition ENDS on floor 3 — 'gate' (the sealed Vigil gate, `vigil` hidden) or 'victory' (the Vigil's open gate).
   * F calls `showStairsSummary` for a run end only when `leftBehind` is non-empty (otherwise straight to the results).
   * E then shows ONLY "Leave it?": Leave → `onLeaveIt('leave')` and F shows the expedition results (E shows no summary,
   * no Descend / Rest); Go back → `onLeaveIt('goBack')` as for the stairs (F cancels the exit and resumes). Absent = the
   * floors 1–2 stairs (Inc 2 behaviour).
   */
  runEnd?: 'gate' | 'victory';
}

/** Inc 2 W0 delta: expedition rows of the results screen (SPEC §7.11, §6.1), in `RunSummary.expedition`. */
export interface ExpeditionResultView {
  descent: number; floorReached: number; floors: number;
  roomsCleared: number; encountersCleared: number; deaths: number;
  /** 'gate' = floor 3 cleared at the sealed Vigil gate (Inc 2); 'victory' = the Vigil (Inc 3); 'abandoned' = pause → Abandon. */
  end: 'gate' | 'victory' | 'abandoned';
  /** The Descent this expedition unlocked ("Descent II unlocked"), else null. */
  unlockedDescent: number | null;
  /** SEALED_GATE_TEXT for 'gate' (content/dungeons/ossuary/descents.ts), else null. */
  gateText: string | null;
  /** playSec per floor (report v3 floor times; ExpeditionStats.floorSec). */
  floorSec: readonly number[];
  /**
   * QA fix round (Q18), optional: items picked up per rarity over the WHOLE expedition (ExpeditionStats.itemsByRarity,
   * zero counts left out), as the stairs summary and the Chapel footer count them. The results' "Items found" row reads
   * it; absent → counted from `spoils.items` (this session's only).
   */
  itemsByRarity?: Partial<Record<Rarity, number>>;
}

/** Inc 2 W0 delta: how the shell opens the Chapel (UiManager.showChapel). */
export interface ChapelOpenOpts {
  /** Rest at the stairs / results Rest: highlight Forge when ProfileView.forgeAvailable (SPEC §1.2, §7.2). */
  highlightForge?: boolean;
  /** One line shown on arrival ("Your last expedition could not be resumed."), or null. */
  notice?: string | null;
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
  /** Inc 2 W0 delta: an expedition's own rows (kind 'expedition'). */
  expedition?: ExpeditionResultView;
}
