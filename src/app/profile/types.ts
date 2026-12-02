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
import type { DungeonVersions, ExpeditionStats, HeroDoc, PresentationMode, ProfileView, RunDoc, SaveHealth } from '../../meta/types';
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
  /**
   * Human-readable notes ("hc.hero.<id>: slot b (fallback)", "hc.run.<id>: stale, kept until a resume or start"). Inc 2 W0
   * review fix: the Inc 1 example "RunDoc stale: discarded" contradicted the kill-switch rule below.
   */
  notes: string[];
  /**
   * Inc 2 W0 (optional; C): what the stored `hc.run.<heroId>` was found to be at its last check (report v3 Saves).
   * Kill-switch rule (SPEC §2.6, §8.2 r2.6): `load()` itself never discards or rescues a RunDoc — a stale one is discarded
   * (its ground rescued to `recovered`) only when an expedition is resumed or started (C's `resumeExpedition` /
   * `beginExpedition`); a courtyard start while `ossuary` is enabled first abandons the saved expedition (R18) and, while
   * it is hidden, only makes the RunDoc stale. So a hidden `ossuary` flag keeps the checkpoint untouched.
   */
  run?: 'none' | RunResumeKind | 'stale';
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
  /**
   * Inc 2 W0 (optional; F supplies it in an expedition): the checkpoint of the live world, pulled at EVERY run write,
   * `flushNow` included (a pagehide mid-encounter saves the live killed spawns and ground), or null outside one.
   */
  runDoc?(): RunDoc | null;
  /**
   * Inc 2 W0 (optional): kills per enemy defId in this world (journal bestiary recording, SPEC §7.10). The counts are
   * CUMULATIVE for the world behind the source (since that world was created; never decreasing while it lives). Rules
   * (C, review fix): attach each new world (`attachWorld`, a fresh or the same source object) before its first kill is
   * reported; re-attaching a world (a pause, a suspend) never counts its kills twice. A source that moves to another
   * world without a new `attachWorld` is detected when a count drops below what was already folded (the counts restart
   * from that observation), so attach rather than rely on it.
   */
  kills?(): Readonly<Record<string, number>>;
}

/** Inc 2 W0: how a stored expedition resumes (SPEC §8.5): as saved, with re-planned packs, or regenerated at the floor entry. */
export type RunResumeKind = 'exact' | 'replan' | 'shifted';

/**
 * Inc 2 (C, review fix): ground items of a discarded or shifted checkpoint moved to `recovered` (`rescued`), and those
 * that did not fit (`lost`: `recovered` holds at most RECOVERED_MAX). Also counted in ProfileSaveStats (report v3).
 */
export interface RescueReport {
  rescued: number;
  lost: number;
}

/** Inc 2 W0: a new expedition (C's `beginExpedition`): the run start plus its seed, Descent and first RunDoc. */
export interface ExpeditionStartInfo extends RunStartInfo {
  /** `expeditionSeed(ledger.seed, run)` (meta/expedition.ts) unless a debug seed was given. */
  runSeed: number;
  descent: number;
  floor: number;
  areaLevel: number;
  /** The first checkpoint (at the floor entry), already queued for the hero → run write order. */
  doc: RunDoc;
  /** Inc 2 (C, optional): present when a stored checkpoint was replaced (its ground rescued, see beginExpedition). */
  rescue?: RescueReport;
  /** Inc 2 (C, optional): `rescueNotice(lost)` (meta/expedition.ts) when replaced ground was lost, else null / absent. F announces it. */
  notice?: string | null;
}

/** Inc 2 W0: Continue (C's `resumeExpedition`): the doc to resume (after a replan or shift) and how it was found. */
export interface ExpeditionResumeInfo extends RunStartInfo {
  doc: RunDoc;
  kind: RunResumeKind;
  /**
   * SHIFTED_NOTICE for 'shifted' (content/dungeons/ossuary/descents.ts), else null. When the shift's rescue lost items
   * (recovered full), `rescueNotice(lost)` is appended (C, review fix).
   */
  notice: string | null;
  /** Inc 2 (C, optional): the shifted floor's ground rescue (present for 'shifted'). */
  rescue?: RescueReport;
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
  /** Inc 2 W0 (optional; C): characters of the last written `hc.run` slot record (report v3 "run 3.1 K"). */
  runChars?: number;
  /**
   * Inc 2 (optional; C, review fix): this session's rescues of discarded or shifted checkpoints (SPEC §8.2 "logged in the
   * report"): ground items moved to `recovered`, and those lost because `recovered` was full.
   */
  rescuedItems?: number;
  rescueLostItems?: number;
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

  // ── Inc 2 W0 delta (C implements them in createProfileService; OPTIONAL here so older fakes compile; F's
  // ExpeditionSession calls them). Writes go hero → run → account; a run write first writes a hero that changed in
  // more than played time (a queued run write does so in its own frame: one document per frame), and pulls the
  // attached world's `runDoc()` unless that world is BEHIND the last explicit checkpoint (an earlier run, floor or room
  // entry: the previous chamber's world still attached during a swap). Attaching the new world before or after
  // checkpointing a swap both work; attaching it is what lets its live state be pulled. ──
  /**
   * Start an expedition into Descent `descent` (SPEC §8.2): advances `ledger.run` (clears rolledKeys, counts the run)
   * in the hero write that precedes the first RunDoc write, builds that RunDoc at the floor's entry (`newRunDoc`, full
   * vitals) and replaces any stored one (its ground is rescued to `recovered` first, unless that expedition already
   * ended; `rescue` / `notice` of the result report it). A stored LIVE expedition (Continue was offered) is recorded as
   * abandoned (HeroDoc.lastExpedition) — the UI should still confirm and `endExpedition('abandoned')` first, as R18 does
   * for the courtyard; this is the fallback. Detaches any attached world. Nothing is written in the calling frame: hero →
   * run → account are QUEUED (pump them, e.g. under the first world's fade-in). `o.floor` / `o.runSeed`: debug starts.
   */
  beginExpedition?(descent: number, v: DungeonVersions, o?: { presentation?: PresentationMode; runSeed?: number; floor?: number }): ExpeditionStartInfo;
  /**
   * Continue (SPEC §8.5): the stored RunDoc checked against the ledger and `v` (`checkRunDoc`): null when there is none
   * or it was stale (its ground rescued to `recovered`); 'shifted' regenerates at the floor entry (ground rescued,
   * `notice` set); 'replan' drops the killed spawns of uncleared rooms; 'exact' as saved. Does not advance `ledger.run`.
   * A rescue / shift / replan is written at once (hero first); 'exact' writes nothing. A checkpoint of an expedition this
   * hero already ended (HeroDoc.lastExpedition.run) counts as stale without a rescue.
   */
  resumeExpedition?(v: DungeonVersions): ExpeditionResumeInfo | null;
  /** The stored checkpoint as loaded (unvalidated; null = none). The title / Chapel read ProfileView.expedition instead. */
  expedition?(): Readonly<RunDoc> | null;
  /**
   * Set (or with null clear) the run checkpoint and save it as a safe point (write order hero → run → account): 'transition'
   * (R20), 'roomClear' and 'bossPhase' are frame-spread from the next pump; every other reason writes at once. The attached
   * world's `runDoc()` replaces `doc` at the write when it is level with or ahead of `doc` (the same run, floor and room
   * entries: `doc` was made from that world, which has played on since); a world BEHIND `doc` (the stairs or a chamber
   * swap checkpointed before the next world was attached) is ignored until the next `attachWorld`. Null removes the
   * stored checkpoint and stops the pull until the next `attachWorld`.
   */
  checkpoint?(doc: RunDoc | null, reason: SavePointReason): boolean;
  /** The CURRENT run's start info (ledger snapshot, run, level, firstRuns, playSec) WITHOUT advancing: the next world's installLoot. */
  runInfo?(): RunStartInfo;
  /**
   * The hero died (SPEC §5.6): `ledger.attempt + 1` (seeds world.rng only), `progress.deaths + 1`; returns the new ledger.
   * Detaches the world of death first (its last snapshot taken), so its ledger copy cannot undo the + 1 (R20).
   */
  noteDeath?(): LootLedger;
  /** The hero is on (descent, floor): the compare / estimate area of ProfileView follows the floor; AccountDoc.records.deepestDescent. */
  enterFloor?(descent: number, floor: number, areaLevel: number): void;
  /** Floor `floor` of `descent` cleared: `progress.floorsCleared + 1`; floor 3 unlocks Descent + 1 (≤ 5) until the Vigil ships. */
  completeFloor?(descent: number, floor: number): { descentsUnlocked: number };
  /**
   * The expedition ended ('gate' = floor 3's sealed Vigil gate, 'victory' = the Vigil from Inc 3, 'abandoned' = pause →
   * Abandon or the courtyard ruling): records into AccountDoc.records, drops the RunDoc (its ground is lost, as items
   * left behind are). Courtyard ruling (W0): starting Courtyard Spoils while an expedition is saved first asks to
   * abandon it (E: an armed confirm on the card; F: endExpedition('abandoned') then beginRun('courtyard')).
   * C: records HeroDoc.lastExpedition (ProfileView.lastExpedition, the Chapel footer; the live checkpoint is pulled first
   * for the floor reached and the time), the fastest 'gate' / 'victory' time; detaches the world; writes at once.
   */
  endExpedition?(result: 'gate' | 'victory' | 'abandoned', stats: ExpeditionStats): void;

  // ── Inc 3 W0 delta (OPTIONAL so older fakes compile; F feature-detects it). Implemented by C in Inc 3
  // (createProfileService; RealProfileService requires it). ──
  /**
   * The hero broke the Vigil of Descent `descent` after `fightSec` seconds of play in the arena (SPEC §6.12 "Rewards"):
   * HeroDoc `vigilKillProgress` (vigilKills[d − 1] + 1, floor 3 cleared, Descent + 1 unlocked), AccountDoc.journal.bosses
   * ['vigil'] (kills + 1, firstAtSec = the hero's live playSec at the first kill, bestSec = the fastest fight; a
   * `fightSec` that is not a finite number > 0 leaves bestSec as it was) — the drops, Tears and the first-kill bonus roll
   * are the loot runtime's (`ledger.vigilFirstKills`), not this. Call it ONCE at the kill (FxEvent 'boss' 'defeated'); a
   * repeated call in the same expedition (ledger run) and Descent returns the original booking, including after reload.
   * HeroDoc.lastVigilKill also repairs an interrupted account journal write.
   * Writes nothing: marks hero and account dirty; F follows it with a safe point ('roomClear' or 'bossPhase' — frame-spread
   * — or the run end's own write). A non-finite Descent counts as I. With the Vigil hidden F calls `completeFloor(d, 3)` at
   * the sealed gate instead.
   */
  recordVigilKill?(descent: number, fightSec: number): VigilKillInfo;
}

/** Inc 3 W0: what `recordVigilKill` reports (results "Descent II unlocked", report v3 boss lines). */
export interface VigilKillInfo {
  /** HeroDoc.progress.descentsUnlocked after the kill. */
  descentsUnlocked: number;
  /** This was the hero's first Vigil kill on this Descent (ExpeditionResultView.unlockedDescent when it unlocked one). */
  firstOnDescent: boolean;
  /** The hero's first Vigil kill at all (AccountDoc.journal.bosses entry created). */
  firstEver: boolean;
}
