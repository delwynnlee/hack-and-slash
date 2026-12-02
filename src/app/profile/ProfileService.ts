/**
 * The real ProfileService (SPEC §2.9, §7.13, §8.1–8.8; C). The app's single owner of the persistent profile.
 *
 * Stores: `hc.account` (AccountDoc v1) and `hc.hero.<heroId>` (HeroDoc v1), both SaveStores with the cached
 * write path; debug runs either keep an in-memory hero (`mode 'debug'`: a MemoryStorage, nothing touches the
 * owner's keys, `isDebug`) or save under `hc.dev.` (`mode 'devSave'`, SPEC §8.7).
 *
 * Load (`load`, once at boot): account → active hero (created on first entry: Lv 1, starter kit, a fresh ledger
 * with its anchor draws), item migrations, `reconcileProfile` (removed uids, duplicates, unbanked currency, an
 * empty weapon slot). A new hero is written at the first safe point, not at boot.
 *
 * Writes (SPEC §8.4): only at safe points. Gameplay safe points queue hero → account and `pump()` writes one
 * document per frame from the frame after; every other reason and `flushNow` write synchronously.
 * Destination before source: pickups and inventory changes write the hero; salvage writes the account (wallet
 * + removedUids) first, then the hero. Currency is banked exactly once (meta/wallet.ts). A failed destination
 * write rolls the operation back in memory and returns "Could not save — storage is full or blocked. Nothing
 * was changed." (SPEC §7.13); `saveHealth` is 'failing' until a write succeeds again (a failed document stays
 * dirty, so every safe point retries it); salvage is refused while failing. Read only = a newer build owns both
 * slots of the account or the hero, or another app instance (a second tab) wrote the profile since this one loaded it
 * (the stores refuse to overwrite it: persist/save.ts `refuseExternalWrites`; reload to continue). Read only refuses
 * EVERY document, and each safe-point or inventory write first checks all three stores for another instance's newer
 * record (`staleCheck`, QA Q5): an instance stale on one store never writes another, so only the stale instance turns
 * read only. A refused action then says why (READ_ONLY_OTHER_TAB_TEXT / READ_ONLY_NEWER_TEXT), not "storage is full".
 * saveHealth 'readOnly' also covers the newer-build run lock (below), which refuses only the checkpoint.
 *
 * While a world runs, `attachWorld` makes every hero write (and the view) use the loot runtime's ledger copy
 * and the hero entity's level / XP, so nothing the world did is written half.
 *
 * Inc 2 (C): the expedition checkpoint `hc.run.<heroId>` (persist/run.ts) and the expedition members. Write order
 * hero → run → account (destination before source: a pickup reaches the hero before the ground it left is saved, a
 * rescue reaches `recovered` before the run is dropped), and a run write first writes a hero that changed in anything
 * but played time — so a stored RunDoc never holds a kill, a ground change or a pickup the stored hero has not seen
 * (the re-roll guard of SPEC §8.4 then covers the other direction). A QUEUED run write keeps one document per frame:
 * when the hero changed since its own queued write, the run's turn writes the hero and pulls the checkpoint at that
 * instant, and the next pump writes that checkpoint (savePoints.ts). The live checkpoint is pulled from the attached
 * world (`ProfileWorldSource.runDoc`) at every run write, `flushNow` included, unless that world is behind the last
 * explicit `checkpoint` (an earlier run, floor or room entry: the previous chamber's or floor's world still attached).
 * `load()` never discards or rescues a RunDoc (kill switch, R19); `resumeExpedition` / `beginExpedition` judge it
 * (`checkRunDoc`): stale → its ground to `recovered` (hero first) and dropped; shifted → rescued and regenerated at
 * the floor entry; replan → kills of uncleared rooms dropped; rescues are counted (saveStats rescuedItems /
 * rescueLostItems) and a loss is announced (`rescueNotice`). `endExpedition` records HeroDoc.lastExpedition (the Chapel
 * footer, lead ruling: an optional HeroDoc field, no AccountDoc version bump) and removes the run slots with
 * `SaveStore.remove()` (refused on another instance's newer write — this instance turns read only — and never deleting a
 * newer build's slot). A run slot pair written by a newer build (a rollback) locks only the expedition: those slots are
 * never written or removed, the courtyard and inventory stay usable (a courtyard run makes that checkpoint stale for the
 * newer build, which rescues its ground, as with `ossuary` hidden, R18), and an expedition started here is locked at its
 * first refused run write (`runLocked`: saveHealth 'readOnly' until a reload, but the hero and the account keep saving —
 * its pickups and the courtyard after it are kept; only the checkpoint is never written, so it cannot be continued).
 * Enhance (R17): hero first, then the account's debit of the banked wallet. Journal data (SPEC §7.10) is recorded into
 * AccountDoc.journal at pickups and from the world's kill counts (marks kept across attaches).
 *
 * Inc 3 (C): `recordVigilKill` books the Vigil's kill (HeroDoc progress: vigilKills, floor 3 cleared, the next Descent;
 * AccountDoc.journal.bosses['vigil']) in memory. The hero's optional lastVigilKill receipt stores the cumulative journal
 * entry. A safe point writes hero → run → account; a reload repairs an interrupted account write from that receipt. The phase
 * checkpoint needs nothing new here: `RunDoc.current.bossPhase` / `phaseCarry` travel in the checkpoint ('bossPhase' is a
 * frame-spread reason like a room clear) and the pure rules live in meta/expedition.ts. Pity, anchors, first kills and
 * named finds are LEDGER fields (A's runtime advances them): every hero write snapshots the attached world's ledger
 * (`ledgerSig` covers each of them, tests/persist-vigil.test.ts). Martyr's Tears are ordinary currency (exactly-once
 * banking). A rescue reveals a veiled ground item and books it in the journal.
 */
import { hash32 } from '../../core/rng';
import { VIGIL_BOSS_ID } from '../../content/dungeons/ossuary/boss';
import { DESCENT_COUNT, SHIFTED_NOTICE } from '../../content/dungeons/ossuary/descents';
import { ITEM_DATA_VERSION } from '../../content/items/rules';
import {
  checkRunDoc, completeFloorProgress, expeditionResumeView, expeditionSeed, fullCarry, isEndedRunDoc, lastExpeditionRecord, newRunDoc,
  noteDeathHero, replanRunDoc, rescueGround, rescueNotice, shiftRunDoc, vigilKillProgress, vigilKillsOn,
} from '../../meta/expedition';
import { ENHANCE_DISABLED_TEXT, enhanceItem } from '../../meta/forge';
import { foldBestiary, recordBossKill, recordGlyphFound, recordItemFound } from '../../meta/journal';
import { FIRST_RUNS, beginRunDoc, bagFree, countRunStart, heroItems, heroSpecOf, newAccountDoc, newHeroDoc, newHeroId, recordFirsts, syncAccountHero, syncHeroLevel, takeIntoBag, withHero, type RunMode } from '../../meta/profile';
import { equipItem, markFavourite, markJunk, markSeen, salvageItems, sortBag, takeRecovered, unequipSlot, type InvResult } from '../../meta/inventory';
import { reconcileProfile } from '../../meta/reconcile';
import type { AccountDoc, DungeonVersions, ExpeditionStats, HeroDoc, PresentationMode, ProfileView, ReadOnlyCause, RunDoc, SaveHealth } from '../../meta/types';
import { CompareCache, buildProfileView } from '../../meta/view';
import { addToBatch, bankBatches, bankedSeq, nextBatchSeq, pruneBanked } from '../../meta/wallet';
import { accountKey, createAccountStore } from '../../persist/account';
import { createHeroStore, heroKey, type ProfilePrefix } from '../../persist/hero';
import { migrateItems } from '../../persist/itemMigrations';
import { overBudget, slotKeys, storageUsage } from '../../persist/quota';
import { createRunStore, runKey } from '../../persist/run';
import type { SaveStore } from '../../persist/save';
import { MemoryStorage, defaultStorage, type KeyValueStorage } from '../../persist/storage';
import { courtyardArea } from '../../sim/dungeon/director';
import { dungeonVersions, generateFloor } from '../../sim/dungeon/generate';
import type { DungeonLayout } from '../../sim/dungeon/types';
import type { HeroCarry, HeroSpec } from '../../sim/hero/types';
import { isInterestingRare } from '../../sim/items/interesting';
import type { CurrencyId, EquipSlot, GlyphId, ItemInstance } from '../../sim/items/types';
import { cloneLedger } from '../../sim/loot/ledger';
import type { LootLedger, LootSink } from '../../sim/loot/types';
import type { InventoryActions, OpResult } from '../../ui/types';
import { createLootSink } from './lootSink';
import { CHECKPOINT_SPREAD_REASONS, SPREAD_REASONS, WRITE_ORDER, WriteQueue, type DocId } from './savePoints';
import type {
  ExpeditionResumeInfo, ExpeditionStartInfo, ProfileLoadReport, ProfileSaveStats, ProfileService, ProfileWorldSource, RescueReport, RunStartInfo, SavePointReason,
  VigilKillInfo,
} from './types';

/** Player-facing text of a failed destination write (SPEC §7.13). */
export const SAVE_FAILED_TEXT = 'Could not save — storage is full or blocked. Nothing was changed.';
/** Why salvage is disabled while saves fail. */
export const SALVAGE_DISABLED_TEXT = 'Saving is failing — salvage is disabled until it works again';
/** Why an action is refused once another instance (a second tab) wrote the save since this one loaded it (SPEC §8.3). */
export const READ_ONLY_OTHER_TAB_TEXT = 'Read only — this save was changed in another tab. Reload to continue.';
/** Why an action is refused while a newer build owns slots of the save (the Forge's FORGE_READ_ONLY wording). */
export const READ_ONLY_NEWER_TEXT = 'Read only — a newer version of the game owns this save';
/** Inventory actions of later increments. */
export const NOT_YET_TEXT = 'Not in this build';

export type ProfileMode = 'normal' | 'debug' | 'devSave';

export interface ProfileServiceOptions {
  /** 'normal' = the owner's `hc.*` keys; 'debug' = in-memory hero (SPEC §8.7); 'devSave' = `hc.dev.*` keys. */
  mode?: ProfileMode;
  /** Default: localStorage (or the in-memory fallback). Ignored in 'debug' mode. */
  storage?: KeyValueStorage;
  /** Epoch ms (acquired.at, createdAt). Default Date.now. */
  now?: () => number;
  /** Milliseconds for write timings. Default performance.now (else Date.now). */
  clock?: () => number;
  /** Seed of a hero created on first entry. Default: from the time and Math.random (app layer). */
  seed?: () => number;
  /** 'debug' only: the in-memory hero's level (`?heroLevel=N`). */
  debugHeroLevel?: number;
  /**
   * Inc 2: the dungeon generator the expedition members use (the floor's entry room, the Continue line's room count, a
   * shifted floor's regeneration). Default: B's `dungeonVersions` / `generateFloor` (sim/dungeon/generate.ts).
   */
  dungeon?: ExpeditionDungeon;
}

/** What the expedition members need of the dungeon generator (ProfileServiceOptions.dungeon). */
export interface ExpeditionDungeon {
  versions(): DungeonVersions;
  layout(runSeed: number, descent: number, floor: number): DungeonLayout;
}

const DEFAULT_DUNGEON: ExpeditionDungeon = { versions: dungeonVersions, layout: generateFloor };

/** Inc 2 members C implements (optional in the contract so older fakes compile; required here). */
type Inc2Members = 'beginExpedition' | 'resumeExpedition' | 'expedition' | 'checkpoint' | 'runInfo' | 'noteDeath' | 'enterFloor' | 'completeFloor' | 'endExpedition';
/** Inc 3 member C implements (optional in the contract: F feature-detects it; required here). */
type Inc3Members = 'recordVigilKill';

/** The service with the Inc 1–3 additions required (what createProfileService returns). */
export type RealProfileService = ProfileService & Required<Pick<ProfileService, 'attachWorld' | 'syncLedger' | 'pump' | 'onVisible' | 'saveStats' | 'storageUsage' | Inc2Members | Inc3Members>>;

/** The hero with every item migrated to ITEM_DATA_VERSION (the same object when nothing changed). */
function migrateHeroItems(h: HeroDoc): HeroDoc {
  let changed = false;
  const m = (it: ItemInstance): ItemInstance => { const n = migrateItems([it], ITEM_DATA_VERSION)[0]; if (n !== it) changed = true; return n; };
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const [s, it] of Object.entries(h.equipped) as [EquipSlot, ItemInstance][]) equipped[s] = m(it);
  const bag = h.bag.map((c) => (c ? m(c) : null));
  const recovered = h.recovered.map(m);
  return changed ? { ...h, equipped, bag, recovered } : h;
}

/** Everything the loot runtime changes in a ledger, as a short string (rolledKeys only grow within a run). */
function ledgerSig(l: LootLedger): string {
  const last = l.rolledKeys.length > 0 ? l.rolledKeys[l.rolledKeys.length - 1] : '';
  return `${l.seed}|${l.run}|${l.attempt}|${l.rolledKeys.length}|${last}|${l.rollsSinceLegendary}|${l.legendaries}|${l.mythics}|${l.pityForced}|`
    + `${+l.anchors.interestingRare}${+l.anchors.firstLegendary}${+l.anchors.essential2h}${+l.anchorFired.rare}${+l.anchorFired.legendary}|`
    + `${l.vigilFirstKills.length}|${l.namedFound.length}|${l.mythicEligibleSec}|${l.rareAnchorAtSec}|${l.legendaryAnchorAtSec}`;
}

/**
 * Where a checkpoint stands in its expedition, in the order the hero moves: the run, the floor, then the room entries on
 * that floor (the sum of `rooms.visits`: `enterRoom` and `recordDeath` add one, `recordRoom` none — a floor world walking
 * its floor stays level). Compared lexicographically (`isBehind`).
 */
type CheckpointPosition = readonly [run: number, floor: number, entries: number];
const positionOf = (d: Readonly<RunDoc>): CheckpointPosition => {
  let entries = 0;
  for (const v of d.rooms.visits) entries += v;
  return [d.run, d.floor, entries];
};
const isBehind = (a: CheckpointPosition, b: CheckpointPosition): boolean =>
  a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];

const defaultClock = (): number => {
  const p = (globalThis as { performance?: { now(): number } }).performance;
  return p && typeof p.now === 'function' ? p.now() : Date.now();
};

/** Account-wide cumulative journal entry booked alongside the hero's kill. Applying a receipt twice is harmless. */
function withVigilJournal(a: AccountDoc, receipt: HeroDoc['lastVigilKill']): AccountDoc {
  if (!receipt || (a.journal.bosses[VIGIL_BOSS_ID]?.kills ?? 0) >= receipt.journal.kills) return a;
  return { ...a, journal: { ...a.journal, bosses: { ...a.journal.bosses, [VIGIL_BOSS_ID]: receipt.journal } } };
}

export function createProfileService(opts: ProfileServiceOptions = {}): RealProfileService {
  const mode: ProfileMode = opts.mode ?? 'normal';
  const isDebug = mode === 'debug';
  const storage: KeyValueStorage = isDebug ? new MemoryStorage() : (opts.storage ?? defaultStorage());
  const prefix: ProfilePrefix = mode === 'devSave' ? 'hc.dev.' : 'hc.';
  const now = opts.now ?? ((): number => Date.now());
  const clock = opts.clock ?? defaultClock;
  const newSeed = opts.seed ?? ((): number => hash32(Date.now() >>> 0, Math.floor(Math.random() * 0x100000000) >>> 0));
  const dungeon = opts.dungeon ?? DEFAULT_DUNGEON;

  const accountStore = createAccountStore({ storage, prefix });
  let heroStore: SaveStore<HeroDoc | null> | null = null;
  let runStore: SaveStore<RunDoc | null> | null = null;

  let account: AccountDoc = newAccountDoc();
  let hero: HeroDoc = newHeroDoc(newHeroId(0), 0, 0);
  /** The expedition checkpoint as loaded (reconciled) or last set by `checkpoint` / pulled from the world; null = none. */
  let runDoc: RunDoc | null = null;
  /** Do not pull the world's live checkpoint (after `checkpoint(null)` / `endExpedition`, until the next attachWorld). */
  let runPullOff = false;
  /** Position (`positionOf`) of the last explicit `checkpoint` since the world was attached (see pullRun). */
  let pinned: CheckpointPosition | null = null;
  /**
   * The checkpoint pulled right after the hero write its turn in the queue made (`pump`): consistent with that stored
   * hero, written by the next pump (one document per frame, SPEC §8.4). Dropped by anything that changes or writes the
   * checkpoint, or queues a newer safe point.
   */
  let heldRun: { doc: RunDoc | null } | null = null;
  let loaded = false;
  /**
   * The stored account does not name this hero as active yet (a new hero): the account is the root of the
   * profile, so it is written BEFORE the first hero write (else a crash between the two would orphan the hero).
   */
  let needsRegistration = false;
  /** Banked mark of the account as STORED (last successful account write or load). */
  let persistedMark = 0;
  /** Highest batch seq contained in the last successful hero write. */
  let heroPersistedSeq = 0;
  /** Open batch (accepting pickups), 0 = none: the next pickup opens one. */
  let openSeq = 0;
  const dirty = new Set<DocId>();
  const failing = new Set<DocId>();
  /**
   * The hero changed in more than played time since its last successful write (items, currency, ledger, level / XP,
   * progress): a run write must write it first (module doc).
   */
  let heroCore = false;
  /** Read only: EVERY document is refused (QA Q5) until a reload. `readOnlyBy` says why (the refused actions' text). */
  let readOnly = false;
  let readOnlyBy: ReadOnlyCause = 'newerBuild';
  /**
   * Both `hc.run` slots were written by a newer build and a checkpoint write was refused: only the expedition is locked
   * (the store refuses every checkpoint and never removes those slots; the hero and the account keep saving). saveHealth
   * reads 'readOnly' from then on (the Chapel and inventory seal), until a reload.
   */
  let runLocked = false;
  const queue = new WriteQueue();
  let world: ProfileWorldSource | null = null;
  /**
   * Bestiary marks: the kill counts already folded (meta/journal.ts foldBestiary). Kept across attaches — re-attaching a
   * world never counts its kills twice; a new world's counts restart below the marks, which restarts them.
   */
  let bestiaryFolded: Record<string, number> = {};
  let runMode: RunMode = 'courtyard';
  let runArea: number | null = null;
  /** Only the journal covered by a successful hero write may reach storage, including on account-first Forge writes. */
  let persistedVigilKill: HeroDoc['lastVigilKill'];
  let stateVersion = 0;
  let loadoutVersion = 0;
  const compareCache = new CompareCache();
  const compareKey = { area: -1, full: false };
  let viewCache: { version: number; loadout: number; health: SaveHealth; cause: ReadOnlyCause | null; view: ProfileView } | null = null;
  let known: { version: number; set: Set<string> } | null = null;
  const stats = { autosaves: 0, writes: 0, failures: 0, maxWriteMs: 0, heroChars: 0, accountChars: 0, runChars: 0, suppressedDuplicates: 0, overBudget: 0, rescuedItems: 0, rescueLostItems: 0 };
  /** The build's dungeon versions (a build constant; computed once, on first need). */
  let versionsMemo: DungeonVersions | null = null;
  const versions = (): DungeonVersions => (versionsMemo ??= dungeon.versions());
  /** One regenerated floor (the saved expedition's): the Continue line's room count, a shifted floor's entry. */
  let layoutMemo: { key: string; layout: DungeonLayout | null } | null = null;
  const layoutOf = (runSeed: number, descent: number, floor: number): DungeonLayout | null => {
    const key = `${runSeed}|${descent}|${floor}`;
    if (layoutMemo?.key === key) return layoutMemo.layout;
    let layout: DungeonLayout | null = null;
    try { layout = dungeon.layout(runSeed, descent, floor); } catch { layout = null; }
    layoutMemo = { key, layout };
    return layout;
  };

  const health = (): SaveHealth => (readOnly || runLocked ? 'readOnly' : failing.size > 0 ? 'failing' : 'ok');
  /** Turn read only (every document refused); the first cause names it. */
  const lockAll = (by: ReadOnlyCause): void => {
    if (readOnly) return;
    readOnly = true;
    readOnlyBy = by;
  };
  /** Why saveHealth is 'readOnly' (ProfileView.readOnlyCause; null = not read only). The run lock is a newer build's. */
  const readOnlyCause = (): ReadOnlyCause | null => (readOnly ? readOnlyBy : runLocked ? 'newerBuild' : null);
  /** Why an action is refused on a read-only profile (null = writable). */
  const readOnlyText = (): string | null => {
    const cause = readOnlyCause();
    return cause === null ? null : cause === 'otherInstance' ? READ_ONLY_OTHER_TAB_TEXT : READ_ONLY_NEWER_TEXT;
  };
  /**
   * A refused write: retried at every later safe point (the doc stays dirty); read only when it can never work — another
   * instance's newer record (`conflict`) or a newer build's hero / account slots lock everything, a newer build's run
   * slots lock only the expedition (`runLocked`).
   */
  const writeFailed = (id: DocId, store: SaveStore<unknown>): void => {
    stats.failures++;
    failing.add(id);
    dirty.add(id);
    if (store.conflict) lockAll('otherInstance');
    else if (store.lastLoad.newerSlots === 2) {
      if (id === 'run') runLocked = true;
      else lockAll('newerBuild');
    }
  };
  /** Played seconds not yet folded into the hero doc (addPlaySec runs every frame: no doc copy per frame). */
  let pendingPlaySec = 0;
  const foldPlaySec = (): void => {
    if (pendingPlaySec <= 0) return;
    hero = { ...hero, playSec: hero.playSec + pendingPlaySec };
    pendingPlaySec = 0;
  };
  const touch = (loadout = false): void => { stateVersion++; if (loadout) loadoutVersion++; };
  const setHero = (next: HeroDoc, loadout = false): void => {
    if (next === hero) return;
    hero = next;
    dirty.add('hero');
    heroCore = true;
    touch(loadout);
  };
  const setAccount = (next: AccountDoc): void => {
    if (next === account) return;
    account = next;
    dirty.add('account');
    touch();
  };
  const areaLevel = (): number => runArea ?? courtyardArea(hero.level);

  /** Signature of the last ledger snapshot (cheap: counters and lengths; a change of any shows). */
  let lastLedgerSig = '';
  /** Copy the attached world's live ledger, level / XP and kill counts into the docs (only what changed). */
  const snapshotWorld = (): void => {
    if (!world) return;
    const l = world.ledger();
    const h = world.hero();
    let next = hero;
    if (l) {
      const sig = ledgerSig(l);
      if (sig !== lastLedgerSig) { lastLedgerSig = sig; next = { ...next, ledger: cloneLedger(l) }; }
    }
    if (h) {
      const lv = syncHeroLevel(next, h.level, h.xp);
      if (lv.level !== hero.level) loadoutVersion++;
      next = lv;
    }
    if (next !== hero) { hero = next; dirty.add('hero'); heroCore = true; stateVersion++; }
    const kills = world.kills?.();
    if (kills) {
      const f = foldBestiary(account.journal, kills, bestiaryFolded);
      bestiaryFolded = f.folded;
      if (f.journal !== account.journal) { account = { ...account, journal: f.journal }; dirty.add('account'); stateVersion++; }
    }
  };

  /** Adopt the attached world's live checkpoint (pulled at every run write and safe point). */
  const pullRun = (): void => {
    if (runPullOff || !world?.runDoc) return;
    const d = world.runDoc();
    if (!d) return;
    // A world BEHIND the last explicit checkpoint is stale: the stairs checkpointed the next floor, or a chamber swap /
    // a rise the next room, while the old world was still attached. The explicit checkpoint stands until a new world
    // attaches. A world level with it (the same room entry: a room clear, a pause, a floor world walking its floor) or
    // ahead of it is the live truth and is adopted.
    if (pinned && isBehind(positionOf(d), pinned)) return;
    runDoc = d;
    dirty.add('run');
  };

  /**
   * Another instance (a second tab) wrote ANY of the profile's stores since this one loaded or wrote it: turn read only
   * BEFORE writing anything (SPEC §8.3 r2.3: only the stale instance turns read only; QA Q5). Without it an instance stale
   * on one store kept writing the others (it banked and journalled into the account first), and the live instance was
   * then refused there and turned read only too, its expedition checkpoint frozen. A non-writing check on every store
   * (persist/save.ts `hasExternalWrite`: string compares while the cache holds). Run at the start of each safe-point
   * write (`writeAllDirty`, the first pump of a queued spread) and of each inventory write.
   */
  const staleCheck = (): boolean => {
    if (!readOnly && (accountStore.hasExternalWrite() || !!heroStore?.hasExternalWrite() || !!runStore?.hasExternalWrite())) lockAll('otherInstance');
    return readOnly;
  };
  /** The first pump of a queued spread runs `staleCheck` before its first document. */
  let staleCheckDue = false;

  // ── writes ──
  const writeDoc = (id: DocId): boolean => {
    // Read only refuses EVERY document (QA Q5), kept dirty: nothing this instance holds is written again until a reload.
    // (`runLocked` is not read only: the run store itself refuses each checkpoint, the hero and the account are written.)
    if (readOnly) { dirty.add(id); return false; }
    if (id === 'hero') {
      if (needsRegistration && !writeDoc('account')) return false;
      snapshotWorld();
      const store = heroStore as SaveStore<HeroDoc | null>;
      const pruned = pruneBanked(hero, persistedMark);
      // Pending play time goes into the written doc; it is folded into `hero` only once the write succeeded
      // (a rolled-back operation then keeps it pending instead of losing it).
      const doc = pendingPlaySec > 0 ? { ...pruned, playSec: pruned.playSec + pendingPlaySec } : pruned;
      const t0 = clock();
      const ok = store.save(doc);
      const dt = clock() - t0;
      stats.writes++;
      stats.maxWriteMs = Math.max(stats.maxWriteMs, dt);
      if (ok) {
        // The store measured the record it wrote: one encode per save (SPEC §8.8), all of it inside maxWriteMs.
        stats.heroChars = store.lastWriteChars;
        if (overBudget('hero', stats.heroChars)) stats.overBudget++;
        foldPlaySec();
        if (persistedVigilKill !== doc.lastVigilKill) dirty.add('account');
        persistedVigilKill = doc.lastVigilKill;
        heroPersistedSeq = Math.max(heroPersistedSeq, ...doc.unbanked.map((b) => b.seq), 0);
        openSeq = 0;
        dirty.delete('hero');
        failing.delete('hero');
        heroCore = false;
        if (hero.unbanked.some((b) => b.seq <= heroPersistedSeq && b.seq > persistedMark)) dirty.add('account');
      } else {
        writeFailed('hero', store);
      }
      return ok;
    }
    if (id === 'run') {
      if (!runStore) { dirty.delete('run'); return true; }
      // Destination first (module doc): the hero this checkpoint's kills, ground and pickups belong to is stored first.
      snapshotWorld();
      if (heroCore && (failing.has('hero') || !writeDoc('hero'))) { dirty.add('run'); return false; }
      pullRun();
      return storeRun(runDoc);
    }
    const sealed = hero.unbanked.filter((b) => b.seq <= heroPersistedSeq);
    const doc = syncAccountHero(bankBatches(withVigilJournal(account, persistedVigilKill), hero.heroId, sealed), hero);
    const t0 = clock();
    const ok = accountStore.save(doc);
    const dt = clock() - t0;
    stats.writes++;
    stats.maxWriteMs = Math.max(stats.maxWriteMs, dt);
    if (ok) {
      stats.accountChars = accountStore.lastWriteChars;
      if (overBudget('account', stats.accountChars)) stats.overBudget++;
      account = doc;
      persistedMark = bankedSeq(doc, hero.heroId);
      needsRegistration = false;
      const pruned = pruneBanked(hero, persistedMark);
      if (pruned !== hero) { hero = pruned; stateVersion++; }
      failing.delete('account');
      // Batches still unbanked (not yet in a stored hero) keep the account dirty.
      if (!hero.unbanked.some((b) => b.seq > persistedMark)) dirty.delete('account');
    } else {
      writeFailed('account', accountStore);
    }
    return ok;
  };

  /**
   * Store `doc` as the checkpoint, or remove it (null). The removal keeps the store's protections (persist/save.ts
   * `remove`): refused when another instance wrote the checkpoint since (read only), never deleting a newer build's slot.
   */
  const storeRun = (doc: RunDoc | null): boolean => {
    const store = runStore as SaveStore<RunDoc | null>;
    heldRun = null;
    const t0 = clock();
    const ok = doc ? store.save(doc) : store.remove();
    stats.writes++;
    stats.maxWriteMs = Math.max(stats.maxWriteMs, clock() - t0);
    if (ok) {
      stats.runChars = doc ? store.lastWriteChars : 0;
      if (overBudget('run', stats.runChars)) stats.overBudget++;
      dirty.delete('run');
      failing.delete('run');
    } else {
      writeFailed('run', store);
    }
    return ok;
  };

  /** Write every dirty document now, in order. */
  const writeAllDirty = (): boolean => {
    queue.clear();
    heldRun = null;
    snapshotWorld();
    pullRun();
    if (dirty.size > 0) staleCheck();
    let ok = true;
    let wrote = false;
    for (const id of WRITE_ORDER) {
      if (!dirty.has(id)) continue;
      wrote = true;
      if (!writeDoc(id)) ok = false;
    }
    if (wrote) { stats.autosaves++; touch(); }
    return ok && health() !== 'failing';
  };

  /** Queue every dirty document (frame-spread from the next pump on). A newer safe point supersedes a held checkpoint. */
  const enqueueDirty = (): boolean => {
    heldRun = null;
    snapshotWorld();
    pullRun();
    queue.enqueue(dirty);
    if (queue.pending.length > 0) { stats.autosaves++; staleCheckDue = true; }
    return health() !== 'failing';
  };

  // ── operations with rollback ──
  const SAVE_FAIL: OpResult = { ok: false, reason: SAVE_FAILED_TEXT };
  /** A refused write's result: the read-only reason when read only (reload, not storage, is the way out), else SAVE_FAIL. */
  const writeRefused = (): OpResult => {
    const ro = readOnly ? readOnlyText() : null;
    return ro ? { ok: false, reason: ro } : SAVE_FAIL;
  };
  /** Apply a hero-only inventory change and write the hero (rolled back if the write fails). */
  const commitHero = (r: InvResult, loadout: boolean): OpResult => {
    if (!r.ok) return { ok: false, reason: r.reason };
    const prevHero = hero;
    setHero(r.hero, loadout);
    if (isDebug) { dirty.delete('hero'); return { ok: true }; }
    staleCheck();
    if (writeDoc('hero')) { touch(); return { ok: true }; }
    // Roll the operation back. The hero stays dirty (writeFailed): the next safe point retries the write, so
    // saveHealth recovers once storage does. The failed write's world snapshot is rolled back with it, so the
    // ledger signature is forgotten: the next snapshot copies the live ledger again (else a stale one is stored).
    hero = prevHero;
    lastLedgerSig = '';
    touch(loadout);
    return writeRefused();
  };
  /** Salvage / Enhance (both write the account): refused while read only (its reason) or while saves fail (`failing`). */
  const forgeRefusal = (failingText: string): OpResult | null => {
    if (isDebug) return null;
    staleCheck();
    const ro = readOnlyText();
    if (ro) return { ok: false, reason: ro };
    return health() !== 'ok' ? { ok: false, reason: failingText } : null;
  };

  /** The account with every sealed batch banked (in memory): what Enhance may spend (meta/forge.ts). */
  const bankedAccount = (): AccountDoc => bankBatches(account, hero.heroId, hero.unbanked.filter((b) => b.seq <= heroPersistedSeq));

  const opCtx = (): { areaLevel: number } => ({ areaLevel: areaLevel() });
  /** Every entry point loads lazily, so a caller that forgot `load()` still gets the stored profile. */
  const ensure = (): void => { if (!loaded) service.load(); };
  const actions: InventoryActions = {
    equip: (uid, slot) => { ensure(); snapshotWorld(); return commitHero(equipItem(hero, uid, slot, opCtx()), true); },
    unequip: (slot: EquipSlot) => { ensure(); return commitHero(unequipSlot(hero, slot), true); },
    salvage: (uids) => {
      ensure();
      const refused = forgeRefusal(SALVAGE_DISABLED_TEXT);
      if (refused) return refused;
      const r = salvageItems(hero, account, uids);
      if (!r.ok) return { ok: false, reason: r.reason };
      if (isDebug) { account = r.account; setHero(r.hero); dirty.delete('hero'); touch(); return { ok: true }; }
      // Destination (account: wallet + removedUids) first, then the source (hero bag).
      const prevAccount = account;
      const sealed = hero.unbanked.filter((b) => b.seq <= heroPersistedSeq);
      const accDoc = syncAccountHero(bankBatches(withVigilJournal(r.account, persistedVigilKill), hero.heroId, sealed), hero);
      const t0 = clock();
      const ok = accountStore.save(accDoc);
      stats.writes++;
      stats.maxWriteMs = Math.max(stats.maxWriteMs, clock() - t0);
      if (!ok) {
        writeFailed('account', accountStore);
        account = prevAccount;
        touch();
        return writeRefused();
      }
      failing.delete('account');
      account = accDoc;
      stats.accountChars = accountStore.lastWriteChars;
      if (overBudget('account', stats.accountChars)) stats.overBudget++;
      persistedMark = bankedSeq(accDoc, hero.heroId);
      needsRegistration = false;
      setHero(pruneBanked(r.hero, persistedMark));
      if (!hero.unbanked.some((b) => b.seq > persistedMark)) dirty.delete('account');
      writeDoc('hero');   // a failure here is reconciled on load (the uids are in removedUids)
      touch();
      return { ok: true };
    },
    markJunk: (uid, on) => { ensure(); return commitHero(markJunk(hero, uid, on), false); },
    favourite: (uid, on) => { ensure(); return commitHero(markFavourite(hero, uid, on), false); },
    markSeen: (uids) => {
      ensure();
      const r = markSeen(hero, uids);
      if (r.ok) setHero(r.hero);   // cosmetic: saved at the next safe point, never rolled back
      return { ok: true };
    },
    sort: () => { ensure(); return commitHero(sortBag(hero), false); },
    takeRecovered: (uid) => { ensure(); return commitHero(takeRecovered(hero, uid), false); },
    enhance: (uid) => {
      ensure();
      const refused = forgeRefusal(ENHANCE_DISABLED_TEXT);
      if (refused) return refused;
      snapshotWorld();
      // R17: only the banked wallet is spent (every sealed batch banked first); hero first, then the account.
      const r = enhanceItem(hero, bankedAccount(), uid);
      if (!r.ok) return { ok: false, reason: r.reason };
      const res = commitHero({ ok: true, hero: r.hero }, true);
      if (!res.ok) return res;
      setAccount(r.account);
      if (!isDebug) writeDoc('account');   // a failure keeps the enhance without the debit (never a loss); retried later
      else dirty.delete('account');
      touch();
      return { ok: true };
    },
    socket: () => ({ ok: false, reason: NOT_YET_TEXT }),
    unsocket: () => ({ ok: false, reason: NOT_YET_TEXT }),
    seal: () => ({ ok: false, reason: NOT_YET_TEXT }),
    toStash: () => ({ ok: false, reason: NOT_YET_TEXT }),
    toBag: () => ({ ok: false, reason: NOT_YET_TEXT }),
  };

  // ── the loot sink ──
  const knownSet = (): Set<string> => {
    if (known && known.version === stateVersion) return known.set;
    const set = new Set<string>(account.removedUids);
    for (const it of heroItems(hero)) set.add(it.uid);
    known = { version: stateVersion, set };
    return set;
  };
  const sink: LootSink = createLootSink({
    bagFree: () => bagFree(hero),
    take: (item: ItemInstance) => {
      const next = takeIntoBag(hero, item, now());
      if (!next) return false;
      const level = world?.hero()?.level ?? hero.level;
      const interesting = item.rarity === 'rare' && isInterestingRare(item, { level, equipped: hero.equipped, areaLevel: areaLevel() });
      const sec = world?.playSec?.() ?? hero.playSec + pendingPlaySec;
      setHero(recordFirsts(next, item, sec, runMode, interesting));
      const j = recordItemFound(account.journal, item);
      if (j !== account.journal) setAccount({ ...account, journal: j });
      return true;
    },
    currency: (id: CurrencyId, n: number) => {
      if (openSeq === 0) openSeq = nextBatchSeq(account, hero);
      setHero(addToBatch(hero, openSeq, { currency: { [id]: n } }));
      dirty.add('account');
    },
    glyph: (id: GlyphId) => {
      if (openSeq === 0) openSeq = nextBatchSeq(account, hero);
      setHero(addToBatch(hero, openSeq, { glyphs: { [id]: 1 } }));
      const j = recordGlyphFound(account.journal, id);
      if (j !== account.journal) account = { ...account, journal: j };
      dirty.add('account');
    },
    known: (uid) => knownSet().has(uid),
    suppressed: () => { stats.suppressedDuplicates++; },
  });

  /** Forget the attached world (its last snapshot taken first) and the pin against it. */
  const detach = (): void => {
    snapshotWorld();
    world = null;
    lastLedgerSig = '';
    heldRun = null;
    pinned = null;
  };
  /** The run start info of the hero as it is now (no advance). */
  const startInfo = (): RunStartInfo => ({
    run: hero.ledger.run, ledger: cloneLedger(hero.ledger), heroLevel: hero.level,
    // The current run was counted when it began: fewer than FIRST_RUNS runs BEFORE it.
    firstRuns: hero.progress.runs - 1 < FIRST_RUNS, playSec: hero.playSec + pendingPlaySec,
  });
  /** The stored checkpoint, judged for this hero (null = none, ended or stale). */
  const liveRunDoc = (): RunDoc | null => (runDoc && !isEndedRunDoc(runDoc, hero) && runDoc.run === hero.ledger.run ? runDoc : null);
  /**
   * Move a rescued ground into `recovered` (the caller writes hero → run). Counted for report v3 (`saveStats`
   * rescuedItems / rescueLostItems): items beyond RECOVERED_MAX are lost (SPEC §8.2 "logged in the report").
   */
  const rescue = (ground: RunDoc['ground']): RescueReport => {
    if (ground.length === 0) return { rescued: 0, lost: 0 };
    const kept = hero.recovered.length;
    const r = rescueGround(hero, ground);
    setHero(r.hero);
    // Inc 3: a rescued item is taken into the profile (revealed, `rescueGround`): the journal books it as a find
    // (bases, affix tiers, named items), as a pickup does. The C2 firsts stay pickup times (SPEC §4.13).
    let j = account.journal;
    for (const it of r.hero.recovered.slice(kept)) j = recordItemFound(j, it);
    if (j !== account.journal) setAccount({ ...account, journal: j });
    stats.rescuedItems += r.rescued;
    stats.rescueLostItems += r.lost;
    return { rescued: r.rescued, lost: r.lost };
  };

  const service: RealProfileService = {
    load(): ProfileLoadReport {
      const notes: string[] = [];
      let source: ProfileLoadReport['source'] = 'stored';
      const storedAccount = accountStore.load();
      if (accountStore.lastLoad.source === 'fallback') notes.push(`${accountStore.key}: slot ${accountStore.lastLoad.slot} (fallback)`);
      if (accountStore.lastLoad.newerSlots === 2) lockAll('newerBuild');
      let acc = storedAccount ?? newAccountDoc();
      let h: HeroDoc | null = null;
      const heroId = isDebug ? null : acc.activeHero;
      if (heroId) {
        heroStore = createHeroStore(heroId, { storage, prefix });
        h = heroStore.load();
        if (heroStore.lastLoad.source === 'fallback') notes.push(`${heroStore.key}: slot ${heroStore.lastLoad.slot} (fallback)`);
        if (heroStore.lastLoad.newerSlots === 2) lockAll('newerBuild');
        if (!h) notes.push(`${heroKey(heroId, prefix)}: no usable document`);
      }
      if (!h) {
        source = isDebug ? 'debug' : 'new';
        const seed = newSeed() >>> 0;
        // The account's hero id is kept when its document is missing (never written, or unreadable / newer-build
        // slots, which the store never overwrites): another id would orphan that hero for a newer build.
        const id = heroId ?? newHeroId(seed);
        h = newHeroDoc(id, seed, now());
        if (isDebug && opts.debugHeroLevel !== undefined) h = { ...h, level: Math.max(1, Math.min(20, Math.floor(opts.debugHeroLevel))) };
        acc = withHero(acc, h);
        // Same id: keep the store loaded above, whose known seq (0 for an empty slot, else the rejected slots'
        // max) makes another instance's newer hero write refuse this one (QA saves-1). A fresh store would adopt
        // any stored seq and silently replace that instance's saved hero.
        if (id !== heroId) heroStore = createHeroStore(id, { storage, prefix });
        dirty.add('hero');
        dirty.add('account');
        heroCore = true;
        if (heroId) notes.push(`a fresh hero was created under ${id}`);
      }
      needsRegistration = !isDebug && storedAccount?.activeHero !== h.heroId;
      // The expedition checkpoint (Inc 2): loaded as stored — never judged, discarded or rescued here (kill switch, R19).
      runStore = createRunStore(h.heroId, { storage, prefix });
      const storedRun = runStore.load();
      if (runStore.lastLoad.source === 'fallback') notes.push(`${runStore.key}: slot ${runStore.lastLoad.slot} (fallback)`);
      // Both run slots written by a newer build (review fix, narrowed): only the expedition is locked. The slots are never
      // written or removed by this build (persist/save.ts); the courtyard and the inventory stay usable. An expedition
      // started here cannot be checkpointed: its first run write is refused and sets `runLocked` (saveHealth 'readOnly',
      // the seal, until a reload) — not read only: the hero and the account (its pickups, the courtyard after it) keep
      // saving; only the run store refuses (final verify P1).
      if (runStore.lastLoad.newerSlots === 2) notes.push(`${runStore.key}: both slots written by a newer build, kept untouched`);
      // Item data migrations (none at ITEM_DATA_VERSION 1); unknown content stays raw.
      const migrated = migrateHeroItems(h);
      if (migrated !== h) { h = migrated; dirty.add('hero'); heroCore = true; }
      persistedMark = storedAccount ? bankedSeq(storedAccount, h.heroId) : 0;
      heroPersistedSeq = Math.max(0, ...h.unbanked.map((b) => b.seq));
      const rec = reconcileProfile(acc, h, null, storedRun, now());
      notes.push(...rec.report.notes);
      if (rec.report.removed || rec.report.deduplicated || rec.report.weaponRestored || rec.hero.ledger !== h.ledger) { dirty.add('hero'); heroCore = true; }
      if (rec.account !== acc) dirty.add('account');
      hero = rec.hero;
      persistedVigilKill = hero.lastVigilKill;
      account = withVigilJournal(rec.account, persistedVigilKill);
      if (account !== rec.account) dirty.add('account');
      // A ground copy the hero already holds is dropped in memory only (the stored checkpoint is rewritten at the next one).
      runDoc = rec.run;
      let run: ProfileLoadReport['run'] = 'none';
      if (runDoc) {
        const c = isEndedRunDoc(runDoc, hero) ? 'stale' : checkRunDoc(runDoc, hero.ledger.run, versions()).kind;
        run = c === 'none' ? 'none' : c;
        notes.push(`${runKey(hero.heroId, prefix)}: ${run}${run === 'stale' ? ', kept until a resume or start' : ''}`);
      }
      openSeq = 0;
      loaded = true;
      loadoutVersion++;
      touch();
      return {
        source, heroId: hero.heroId,
        reconciled: { removed: rec.report.removed, deduplicated: rec.report.deduplicated, groundDropped: rec.report.groundDropped },
        saveHealth: health(), notes, run,
      };
    },
    get saveHealth(): SaveHealth { return health(); },
    view(): ProfileView {
      ensure();
      snapshotWorld();
      // Compares also depend on the area level and on whether the bag has a free cell ("Bag full" blocks):
      // a change of either is a new loadout version (the compare cache key, ProfileView.loadoutVersion).
      const area = areaLevel();
      const full = bagFree(hero) === 0;
      if (area !== compareKey.area || full !== compareKey.full) { compareKey.area = area; compareKey.full = full; loadoutVersion++; }
      const h = health();
      const cause = readOnlyCause();
      if (viewCache && viewCache.version === stateVersion && viewCache.loadout === loadoutVersion && viewCache.health === h && viewCache.cause === cause) return viewCache.view;
      const doc = liveRunDoc();
      const heroNow = hero;
      const view = buildProfileView({
        hero: heroNow, account: withVigilJournal(account, heroNow.lastVigilKill), saveHealth: h, readOnlyCause: cause, isDebug, loadoutVersion, areaLevel: area, cache: compareCache,
        inc2: {
          expedition: () => (doc ? expeditionResumeView(doc, layoutOf(doc.runSeed, doc.descent, doc.floor), versions()) : null),
          spendable: bankedAccount().wallet,
        },
      });
      viewCache = { version: stateVersion, loadout: loadoutVersion, health: h, cause, view };
      return view;
    },
    actions,
    lootSink: () => { ensure(); return sink; },
    heroSpec(carry: HeroCarry | null): HeroSpec {
      ensure();
      foldPlaySec();
      snapshotWorld();
      return heroSpecOf(hero, carry);
    },
    playSec: () => hero.playSec + pendingPlaySec,
    addPlaySec(sec: number): void {
      if (!(sec > 0) || !Number.isFinite(sec)) return;
      pendingPlaySec += sec;   // folded into the doc at the next write / run start (no HeroDoc copy per frame)
      dirty.add('hero');
    },
    beginRun(m: RunMode, area?: number): RunStartInfo {
      ensure();
      foldPlaySec();
      // A new run never keeps the previous world: its ledger copy would overwrite the advanced one.
      detach();
      const r = beginRunDoc(hero, m);
      runMode = m;
      runArea = area !== undefined && Number.isFinite(area) ? area : m === 'courtyard' ? courtyardArea(r.hero.level) : null;
      setHero(r.hero);
      account = countRunStart(account, m);
      dirty.add('account');
      touch();
      return { run: r.run, ledger: r.ledger, heroLevel: r.heroLevel, firstRuns: r.firstRuns, playSec: r.playSec };
    },
    syncHero(level: number, xp: number): void {
      const next = syncHeroLevel(hero, level, xp);
      if (next === hero) return;
      setHero(next, next.level !== hero.level);
    },
    savePoint(reason: SavePointReason): boolean {
      if (!loaded) return true;
      if (reason === 'runEnd') { runArea = null; runMode = 'courtyard'; }
      if (isDebug) { pullRun(); dirty.clear(); return true; }
      if (SPREAD_REASONS.has(reason)) return enqueueDirty();
      return writeAllDirty();
    },
    flushNow(reason: 'hidden' | 'pagehide'): boolean {
      void reason;
      if (!loaded) return true;
      if (isDebug) { pullRun(); dirty.clear(); return true; }
      return writeAllDirty();
    },
    isDebug,
    attachWorld(src: ProfileWorldSource | null): void {
      detach();
      world = src;
      runPullOff = false;
      pinned = null;
      // The new world's first snapshot: a fresh world's kill counts restart the bestiary marks (foldBestiary).
      snapshotWorld();
    },
    syncLedger(ledger: LootLedger): void {
      setHero({ ...hero, ledger: cloneLedger(ledger) });
    },
    pump(): void {
      if (isDebug) { queue.clear(); return; }
      const id = queue.next();
      if (!id) return;
      if (staleCheckDue) { staleCheckDue = false; staleCheck(); }
      if (id === 'run' && heldRun) {
        // The checkpoint pulled with the hero written by the previous pump (its kills, ground and pickups are all in it).
        const held = heldRun.doc;
        heldRun = null;
        if (readOnly) dirty.add('run');
        else storeRun(held);
        touch();
        return;
      }
      if (!dirty.has(id) && !(id === 'account' && hero.unbanked.some((b) => b.seq > persistedMark && b.seq <= heroPersistedSeq))) return;
      if (id === 'run' && runStore && !readOnly) {
        snapshotWorld();
        if (heroCore) {
          // One document per frame (SPEC §8.4): the hero changed since its own queued write, so this pump writes the hero
          // and pulls the checkpoint at the same instant; the next pump writes that checkpoint. A failed hero write leaves
          // the run dirty (retried at the next safe point, never ahead of the hero).
          if (!failing.has('hero') && writeDoc('hero')) {
            pullRun();
            heldRun = { doc: runDoc };
            queue.retry('run');
          } else {
            dirty.add('run');
          }
          touch();
          return;
        }
      }
      writeDoc(id);
      touch();
    },
    onVisible(): void {
      accountStore.invalidate();
      heroStore?.invalidate();
      runStore?.invalidate();
    },
    saveStats(): ProfileSaveStats {
      return { ...stats, maxSpreadFrames: queue.maxSpreadFrames, saveHealth: health() };
    },
    storageUsage() {
      const keys = [...slotKeys(accountKey(prefix)), ...(heroStore ? slotKeys(heroStore.key) : []), ...(runStore ? slotKeys(runStore.key) : [])];
      return storageUsage(storage, keys);
    },
    firsts() {
      return hero.firsts;
    },

    // ── Inc 2: the expedition (SPEC §5.5, §5.6, §8.2, §8.5; R5, R7, R13, R17–R21) ──
    beginExpedition(descent: number, v: DungeonVersions, o: { presentation?: PresentationMode; runSeed?: number; floor?: number } = {}): ExpeditionStartInfo {
      ensure();
      foldPlaySec();
      detach();
      // Any stored checkpoint is replaced: its ground goes to `recovered` first (destination before source), unless
      // its expedition already ended (that ground was left behind). A LIVE one (this hero's current run: Descend while
      // Continue was offered and the UI did not abandon it first) is also recorded as abandoned — the Chapel footer and
      // the records see it end — but its ground is rescued, never silently lost (R21's explicit Abandon loses it).
      let replaced: RescueReport | null = null;
      if (runDoc && !isEndedRunDoc(runDoc, hero)) {
        const prev = runDoc;
        if (prev.run === hero.ledger.run) {
          setHero({ ...hero, lastExpedition: lastExpeditionRecord({ doc: prev, stats: prev.stats, run: prev.run, hero, end: 'abandoned', endedAt: now() }) });
        }
        replaced = rescue(prev.ground);
      }
      const r = beginRunDoc(hero, 'ossuary');
      setHero(r.hero);
      const d = Math.max(1, Math.min(5, Math.floor(descent)));
      const floor = Math.max(1, Math.floor(o.floor ?? 1));
      const runSeed = o.runSeed !== undefined ? o.runSeed >>> 0 : expeditionSeed(hero.ledger.seed, r.run);
      const layout = dungeon.layout(runSeed, d, floor);
      const doc = newRunDoc({
        runSeed, run: r.run, descent: d, floor, versions: v, presentation: o.presentation ?? 'chamber', entryRoomId: layout.entry,
        carry: fullCarry(), playSec: 0, startedAt: now(),
      });
      layoutMemo = { key: `${runSeed}|${d}|${floor}`, layout };
      runDoc = doc;
      runPullOff = false;
      dirty.add('run');
      runMode = 'ossuary';
      const areaLevel = doc.areaLevels[floor - 1] ?? layout.areaLevel;
      runArea = areaLevel;
      account = countRunStart(account, 'ossuary');
      dirty.add('account');
      touch();
      // Queued hero → run → account (the first world's fade-in pumps them, R20); nothing is written in this frame.
      if (!isDebug) enqueueDirty(); else dirty.clear();
      return {
        run: r.run, ledger: r.ledger, heroLevel: r.heroLevel, firstRuns: r.firstRuns, playSec: r.playSec, runSeed, descent: d, floor, areaLevel, doc,
        ...(replaced ? { rescue: replaced, notice: rescueNotice(replaced.lost) } : {}),
      };
    },
    resumeExpedition(v: DungeonVersions): ExpeditionResumeInfo | null {
      ensure();
      foldPlaySec();
      const doc = runDoc;
      if (!doc) return null;
      detach();
      const ended = isEndedRunDoc(doc, hero);
      const c = ended ? { kind: 'stale' as const, rescue: [] } : checkRunDoc(doc, hero.ledger.run, v);
      if (c.kind === 'none') return null;
      let next: RunDoc;
      let notice: string | null = null;
      let rescued: RescueReport | null = null;
      if (c.kind === 'stale') {
        // A finished or abandoned run's checkpoint (R18, R19): its ground to `recovered`, the doc dropped (hero → run);
        // the rescue is counted in saveStats (report v3).
        rescue(c.rescue);
        runDoc = null;
        runPullOff = true;
        dirty.add('run');
        if (!isDebug) writeAllDirty(); else dirty.clear();
        return null;
      }
      if (c.kind === 'shifted') {
        rescued = rescue(c.rescue);
        const layout = dungeon.layout(doc.runSeed, doc.descent, doc.floor);
        layoutMemo = { key: `${doc.runSeed}|${doc.descent}|${doc.floor}`, layout };
        next = shiftRunDoc(doc, layout, v);
        const lost = rescueNotice(rescued.lost);
        notice = lost ? `${SHIFTED_NOTICE} ${lost}` : SHIFTED_NOTICE;
      } else if (c.kind === 'replan') next = replanRunDoc(doc, v);
      else next = doc;
      runPullOff = false;
      runMode = 'ossuary';
      runArea = next.areaLevels[next.floor - 1] ?? null;
      if (next !== doc) {
        runDoc = next;
        dirty.add('run');
        if (!isDebug) writeAllDirty(); else dirty.clear();
      }
      touch();
      return { ...startInfo(), doc: next, kind: c.kind, notice, ...(rescued ? { rescue: rescued } : {}) };
    },
    expedition(): Readonly<RunDoc> | null {
      ensure();
      return runDoc;
    },
    checkpoint(doc: RunDoc | null, reason: SavePointReason): boolean {
      ensure();
      runDoc = doc;
      runPullOff = doc === null;
      // The attached world is pulled again at the write unless it is BEHIND this doc (pullRun): a swap checkpointed
      // before the new world was attached keeps the room the hero went to.
      pinned = doc ? positionOf(doc) : null;
      heldRun = null;
      dirty.add('run');
      touch();
      if (isDebug) { dirty.clear(); return true; }
      if (CHECKPOINT_SPREAD_REASONS.has(reason)) return enqueueDirty();
      return writeAllDirty();
    },
    runInfo(): RunStartInfo {
      ensure();
      snapshotWorld();
      return startInfo();
    },
    noteDeath(): LootLedger {
      ensure();
      // R20: the world of death is detached first (its last snapshot taken), so its ledger copy cannot undo the + 1.
      detach();
      setHero(noteDeathHero(hero));
      return cloneLedger(hero.ledger);
    },
    enterFloor(descent: number, floor: number, area: number): void {
      ensure();
      void floor;
      runMode = 'ossuary';
      runArea = Number.isFinite(area) ? area : runArea;
      const d = Math.max(1, Math.min(5, Math.floor(descent)));
      if (d > account.records.deepestDescent) setAccount({ ...account, records: { ...account.records, deepestDescent: d } });
      touch(true);
    },
    completeFloor(descent: number, floor: number): { descentsUnlocked: number } {
      ensure();
      const booked = hero.lastVigilKill;
      if (!(floor === 3 && booked?.run === hero.ledger.run && booked.descent === descent)) {
        setHero(completeFloorProgress(hero, descent, floor));
      }
      return { descentsUnlocked: hero.progress.descentsUnlocked };
    },
    endExpedition(result: 'gate' | 'victory' | 'abandoned', s: ExpeditionStats): void {
      ensure();
      pullRun();
      detach();
      foldPlaySec();
      const doc = runDoc;
      const record = lastExpeditionRecord({ doc, stats: s, run: doc?.run ?? hero.ledger.run, hero, end: result, endedAt: now() });
      setHero({ ...hero, lastExpedition: record });
      const r = account.records;
      const fastest = result !== 'abandoned' && record.timeSec > 0 && (r.fastestExpeditionSec === null || record.timeSec < r.fastestExpeditionSec)
        ? record.timeSec : r.fastestExpeditionSec;
      if (fastest !== r.fastestExpeditionSec) setAccount({ ...account, records: { ...r, fastestExpeditionSec: fastest } });
      runDoc = null;
      runPullOff = true;
      dirty.add('run');
      runMode = 'courtyard';
      runArea = null;
      touch(true);
      if (isDebug) { dirty.clear(); return; }
      writeAllDirty();
    },

    // ── Inc 3: the Vigil's kill (SPEC §5.5, §6.12 "Rewards"; R7) ──
    recordVigilKill(descent: number, fightSec: number): VigilKillInfo {
      ensure();
      snapshotWorld();
      const d = Number.isFinite(descent) ? Math.max(1, Math.min(DESCENT_COUNT, Math.floor(descent))) : 1;
      const run = hero.ledger.run;
      // One Vigil per expedition (its kill ends it): a repeated call for the same run and Descent books nothing again.
      const booked = hero.lastVigilKill;
      if (booked?.run === run && booked.descent === d) return {
        descentsUnlocked: hero.progress.descentsUnlocked, firstOnDescent: booked.firstOnDescent, firstEver: booked.firstEver,
      };
      const firstOnDescent = vigilKillsOn(hero, d) === 0;
      const sec = world?.playSec?.() ?? hero.playSec + pendingPlaySec;
      const b = recordBossKill(withVigilJournal(account, booked).journal, VIGIL_BOSS_ID, sec, fightSec);
      const next = vigilKillProgress(hero, d);
      setHero({ ...next, lastVigilKill: { run, descent: d, firstOnDescent, firstEver: b.first, journal: b.journal.bosses[VIGIL_BOSS_ID] } });
      dirty.add('account');
      const info: VigilKillInfo = { descentsUnlocked: next.progress.descentsUnlocked, firstOnDescent, firstEver: b.first };
      // Nothing is written here: F follows the kill with a safe point (hero → run → account, destination first).
      return { ...info };
    },
  };
  return service;
}
