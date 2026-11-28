/**
 * ProfileService contract (SPEC §2.9, §7.13, §8.4). Owner after W0: stream C.
 *
 * The app's single owner of the persistent profile (HeroDoc, AccountDoc, RunDoc, StashDoc): it loads and
 * reconciles at boot (`load`), builds the immutable `ProfileView` the UI reads, implements the inventory actions
 * (equip rules from A's sim/items/equip.ts), is the world's `LootSink`, builds the `HeroSpec` for every world,
 * counts played time, and saves at safe points only (SPEC §8.4: frame-spread, one document per frame from the
 * frame AFTER the safe point; `flushNow` writes every dirty doc synchronously on pagehide / hidden).
 *
 * The lab and the soak have no profile (`SessionHost.profile === null`). The service is
 * `createProfileService()` (ProfileService.ts, C); the W0 in-memory stub was deleted at the Inc 1 integration.
 *
 * Inc 1 additions (C, additive, OPTIONAL members so older fakes still compile; the real service implements all):
 * `attachWorld` (the hero write snapshots the loot runtime's own ledger copy and the hero entity's level/XP),
 * `pump` (one queued write per frame: the frame-spread safe points), `onVisible` (re-read slot caches),
 * `saveStats` (report v3 Saves section), `storageUsage` (Device tests → Storage), `syncLedger`; `firsts`
 * (integration: the lifetime C2 firsts for report v3).
 */
import type { HeroDoc, ProfileView, SaveHealth } from '../../meta/types';
import type { StorageKeyUsage } from '../../persist/quota';
import type { HeroCarry, HeroSpec } from '../../sim/hero/types';
import type { LootLedger, LootSink } from '../../sim/loot/types';
import type { InventoryActions } from '../../ui/types';

export type { SaveHealth };

/** Why the shell asks for a save (SPEC §8.4). Gameplay safe points are frame-spread; transitions write in the fade. */
export type SavePointReason = 'roomClear' | 'transition' | 'stairs' | 'bossPhase' | 'menu' | 'chapel' | 'runEnd';

/** What `load()` found (for the report v3 Saves section and the "Not saved" seal). */
export interface ProfileLoadReport {
  /** 'stored' = an existing hero; 'new' = created on first entry; 'debug' = an in-memory hero (SPEC §8.7). */
  source: 'stored' | 'new' | 'debug';
  heroId: string;
  /** reconcileProfile results (SPEC §8.4). */
  reconciled: { removed: number; deduplicated: number; groundDropped: number };
  saveHealth: SaveHealth;
  /** Human-readable notes ("hc.hero.<id>: slot b (fallback)", "RunDoc stale: discarded"). */
  notes: string[];
}

/**
 * What a run needs from the profile (W0 addition to SPEC §2.9: the session needs the run number, the live
 * ledger and the first-runs flag to build LootContext / CourtyardStart).
 */
export interface RunStartInfo {
  /** HeroDoc.ledger.run AFTER the advance (drop keys 'cy:<run>:…' / 'o:<run>:…'). */
  run: number;
  /**
   * The hero's ledger after the advance: pass it to installLoot. The loot runtime advances ITS OWN copy
   * (cloneLedger), so attach the world (`attachWorld`) for the hero writes to snapshot `lootLedger(w)`.
   */
  ledger: LootLedger;
  heroLevel: number;
  /** HeroDoc.progress.runs < 5 before this run (opening-urn Magic floor, SPEC §1.3). */
  firstRuns: boolean;
  /** HeroDoc.playSec at the start (LootContext.playSecAtWorldStart). */
  playSec: number;
}

/** Live values of the running world that every hero write snapshots (C, Inc 1 addition). */
export interface ProfileWorldSource {
  /** `lootLedger(w)`: the runtime's advanced ledger copy (rolledKeys, pity, anchors), or null. */
  ledger(): LootLedger | null;
  /** The hero entity's level and XP (`w.player()?.player`), or null. */
  hero(): { level: number; xp: number } | null;
  /** Live playSec (`info.playSec + w.time`, as LootRollCtx): the C2 firsts use it at pickup. */
  playSec?(): number;
}

/** Report v3 "Saves" numbers (SPEC §9: autosaves · max write · doc sizes · failures). */
export interface ProfileSaveStats {
  /** Safe points that wrote at least one document. */
  autosaves: number;
  writes: number;
  failures: number;
  /** Longest single document write (ms). */
  maxWriteMs: number;
  /** Most frames one gameplay safe point's writes were spread over. */
  maxSpreadFrames: number;
  /** Characters of the last written slot record per document. */
  heroChars: number;
  accountChars: number;
  /** Items the sink refused because their uid was already known (expected 0). */
  suppressedDuplicates: number;
  /** Writes whose slot record exceeded its SPEC §8.1 worst case (persist/quota.ts; written anyway, expected 0). */
  overBudget: number;
  saveHealth: SaveHealth;
}

export interface ProfileService {
  /** Load, migrate and reconcile every doc (SPEC §8.4); creates the hero on first entry. Call once at boot. */
  load(): ProfileLoadReport;
  readonly saveHealth: SaveHealth;
  /** Immutable snapshot for the UI (re-read after every action). */
  view(): ProfileView;
  readonly actions: InventoryActions;
  /** The world's loot sink (bag, wallet, glyphs, knownUid over bag / equipped / recovered / stash / removedUids). */
  lootSink(): LootSink;
  /** The hero for a new world: level, xp, equipped items and the carry (null = full vitals). */
  heroSpec(carry: HeroCarry | null): HeroSpec;
  /** Unpaused gameplay seconds (HeroDoc.playSec). */
  playSec(): number;
  /** The session reports unpaused play (menus, inventory, Chapel and pause excluded). */
  addPlaySec(sec: number): void;
  /**
   * W0 addition: start a courtyard run / expedition — advances `ledger.run`, clears `rolledKeys`, counts the run,
   * and marks the hero dirty (written before the run's first world / RunDoc, SPEC §8.2).
   */
  beginRun(mode: 'courtyard' | 'ossuary', areaLevel?: number): RunStartInfo;
  /** W0 addition: copy the hero entity's level and XP into the profile (call before every safe point). */
  syncHero(level: number, xp: number): void;
  /** Queue a safe-point save (deferred and frame-spread, SPEC §8.4); false = a write failed (saveHealth 'failing'). */
  savePoint(reason: SavePointReason): boolean;
  /** Write every dirty doc synchronously (pagehide / visibilitychange → hidden). */
  flushNow(reason: 'hidden' | 'pagehide'): boolean;
  /** In-memory hero (debug parameters, SPEC §8.7): nothing is ever written. */
  readonly isDebug: boolean;

  // ── Inc 1 additions (C; optional in the contract, implemented by createProfileService) ──
  /**
   * Attach the running world (null when it ends: the last snapshot is taken first). Every hero write and
   * every view() then uses the live ledger and level/XP, so no safe point needs a manual sync.
   */
  attachWorld?(src: ProfileWorldSource | null): void;
  /** Copy a ledger into the hero (when no world is attached). */
  syncLedger?(ledger: LootLedger): void;
  /**
   * Run at most ONE queued write (call once per frame). A gameplay safe point ('roomClear', 'bossPhase')
   * queues hero → account and never writes in the frame that raised it: the first pump after it is skipped.
   */
  pump?(): void;
  /** visibilitychange → visible: drop the SaveStore slot caches (re-read both slots on the next write). */
  onVisible?(): void;
  /** Report v3 Saves section. */
  saveStats?(): ProfileSaveStats;
  /** Characters per `hc.*` key (Device tests → Storage; add navigator.storage.estimate() in the app). */
  storageUsage?(): { keys: StorageKeyUsage[]; totalChars: number };
  /** The hero's lifetime C2 firsts (`HeroDoc.firsts`: playSec and mode), for the report v3 Loot line (integration, Inc 1). */
  firsts?(): Readonly<HeroDoc['firsts']>;
}
