/**
 * ProfileService contract (SPEC §2.9, §7.13, §8.4). Owner after W0: stream C.
 *
 * The app's single owner of the persistent profile (HeroDoc, AccountDoc, RunDoc, StashDoc): it loads and
 * reconciles at boot (`load`), builds the immutable `ProfileView` the UI reads, implements the inventory actions
 * (equip rules from A's sim/items/equip.ts), is the world's `LootSink`, builds the `HeroSpec` for every world,
 * counts played time, and saves at safe points only (SPEC §8.4: frame-spread, one document per frame from the
 * frame AFTER the safe point; `flushNow` writes every dirty doc synchronously on pagehide / hidden).
 *
 * The lab and the soak have no profile (`SessionHost.profile === null`). Until C lands the real service, F's
 * CourtyardSession builds against `createStubProfileService()` (stubProfile.ts: in-memory, never saved).
 */
import type { ProfileView, SaveHealth } from '../../meta/types';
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
  /** The live ledger object: pass it to installLoot; the loot runtime advances it in place. */
  ledger: LootLedger;
  heroLevel: number;
  /** HeroDoc.progress.runs < 5 before this run (opening-urn Magic floor, SPEC §1.3). */
  firstRuns: boolean;
  /** HeroDoc.playSec at the start (LootContext.playSecAtWorldStart). */
  playSec: number;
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
  beginRun(mode: 'courtyard' | 'ossuary'): RunStartInfo;
  /** W0 addition: copy the hero entity's level and XP into the profile (call before every safe point). */
  syncHero(level: number, xp: number): void;
  /** Queue a safe-point save (deferred and frame-spread, SPEC §8.4); false = a write failed (saveHealth 'failing'). */
  savePoint(reason: SavePointReason): boolean;
  /** Write every dirty doc synchronously (pagehide / visibilitychange → hidden). */
  flushNow(reason: 'hidden' | 'pagehide'): boolean;
  /** In-memory hero (debug parameters, SPEC §8.7): nothing is ever written. */
  readonly isDebug: boolean;
}
