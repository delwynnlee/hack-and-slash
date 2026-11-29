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
 * dirty, so every safe point retries it); salvage is refused while failing. 'readOnly' = a newer build owns both
 * slots of a document, or another app instance (a second tab) wrote the profile since this one loaded it (the
 * stores refuse to overwrite it: persist/save.ts `refuseExternalWrites`; reload to continue).
 *
 * While a world runs, `attachWorld` makes every hero write (and the view) use the loot runtime's ledger copy
 * and the hero entity's level / XP, so nothing the world did is written half.
 */
import { hash32 } from '../../core/rng';
import { ITEM_DATA_VERSION } from '../../content/items/rules';
import { beginRunDoc, bagFree, countRunStart, heroItems, heroSpecOf, newAccountDoc, newHeroDoc, newHeroId, recordFirsts, syncAccountHero, syncHeroLevel, takeIntoBag, withHero, type RunMode } from '../../meta/profile';
import { equipItem, markFavourite, markJunk, markSeen, salvageItems, sortBag, takeRecovered, unequipSlot, type InvResult } from '../../meta/inventory';
import { reconcileProfile } from '../../meta/reconcile';
import type { AccountDoc, HeroDoc, ProfileView, SaveHealth } from '../../meta/types';
import { CompareCache, buildProfileView } from '../../meta/view';
import { addToBatch, bankBatches, bankedSeq, nextBatchSeq, pruneBanked } from '../../meta/wallet';
import { accountKey, createAccountStore } from '../../persist/account';
import { createHeroStore, heroKey, type ProfilePrefix } from '../../persist/hero';
import { migrateItems } from '../../persist/itemMigrations';
import { overBudget, slotKeys, storageUsage } from '../../persist/quota';
import type { SaveStore } from '../../persist/save';
import { MemoryStorage, defaultStorage, type KeyValueStorage } from '../../persist/storage';
import { courtyardArea } from '../../sim/dungeon/director';
import type { HeroCarry, HeroSpec } from '../../sim/hero/types';
import { isInterestingRare } from '../../sim/items/interesting';
import type { CurrencyId, EquipSlot, GlyphId, ItemInstance } from '../../sim/items/types';
import { cloneLedger } from '../../sim/loot/ledger';
import type { LootLedger, LootSink } from '../../sim/loot/types';
import type { InventoryActions, OpResult } from '../../ui/types';
import { createLootSink } from './lootSink';
import { SPREAD_REASONS, WRITE_ORDER, WriteQueue, type DocId } from './savePoints';
import type { ProfileLoadReport, ProfileSaveStats, ProfileService, ProfileWorldSource, RunStartInfo, SavePointReason } from './types';

/** Player-facing text of a failed destination write (SPEC §7.13). */
export const SAVE_FAILED_TEXT = 'Could not save — storage is full or blocked. Nothing was changed.';
/** Why salvage is disabled while saves fail. */
export const SALVAGE_DISABLED_TEXT = 'Saving is failing — salvage is disabled until it works again';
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
}

/** The service with the Inc 1 additions required (what createProfileService returns). */
export type RealProfileService = ProfileService & Required<Pick<ProfileService, 'attachWorld' | 'syncLedger' | 'pump' | 'onVisible' | 'saveStats' | 'storageUsage'>>;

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

const defaultClock = (): number => {
  const p = (globalThis as { performance?: { now(): number } }).performance;
  return p && typeof p.now === 'function' ? p.now() : Date.now();
};

export function createProfileService(opts: ProfileServiceOptions = {}): RealProfileService {
  const mode: ProfileMode = opts.mode ?? 'normal';
  const isDebug = mode === 'debug';
  const storage: KeyValueStorage = isDebug ? new MemoryStorage() : (opts.storage ?? defaultStorage());
  const prefix: ProfilePrefix = mode === 'devSave' ? 'hc.dev.' : 'hc.';
  const now = opts.now ?? ((): number => Date.now());
  const clock = opts.clock ?? defaultClock;
  const newSeed = opts.seed ?? ((): number => hash32(Date.now() >>> 0, Math.floor(Math.random() * 0x100000000) >>> 0));

  const accountStore = createAccountStore({ storage, prefix });
  let heroStore: SaveStore<HeroDoc | null> | null = null;

  let account: AccountDoc = newAccountDoc();
  let hero: HeroDoc = newHeroDoc(newHeroId(0), 0, 0);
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
  let readOnly = false;
  const queue = new WriteQueue();
  let world: ProfileWorldSource | null = null;
  let runMode: RunMode = 'courtyard';
  let runArea: number | null = null;
  let stateVersion = 0;
  let loadoutVersion = 0;
  const compareCache = new CompareCache();
  const compareKey = { area: -1, full: false };
  let viewCache: { version: number; loadout: number; health: SaveHealth; view: ProfileView } | null = null;
  let known: { version: number; set: Set<string> } | null = null;
  const stats = { autosaves: 0, writes: 0, failures: 0, maxWriteMs: 0, heroChars: 0, accountChars: 0, suppressedDuplicates: 0, overBudget: 0 };

  const health = (): SaveHealth => (readOnly ? 'readOnly' : failing.size > 0 ? 'failing' : 'ok');
  /** A refused write: retried at every later safe point (the doc stays dirty); read-only when it can never work. */
  const writeFailed = (id: DocId, store: SaveStore<unknown>): void => {
    stats.failures++;
    failing.add(id);
    dirty.add(id);
    if (store.lastLoad.newerSlots === 2 || store.conflict) readOnly = true;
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
    touch(loadout);
  };
  const areaLevel = (): number => runArea ?? courtyardArea(hero.level);

  /** Signature of the last ledger snapshot (cheap: counters and lengths; a change of any shows). */
  let lastLedgerSig = '';
  /** Copy the attached world's live ledger and level / XP into the hero doc (only what changed). */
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
    if (next !== hero) { hero = next; dirty.add('hero'); stateVersion++; }
  };

  // ── writes ──
  const writeDoc = (id: DocId): boolean => {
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
        heroPersistedSeq = Math.max(heroPersistedSeq, ...doc.unbanked.map((b) => b.seq), 0);
        openSeq = 0;
        dirty.delete('hero');
        failing.delete('hero');
        if (hero.unbanked.some((b) => b.seq <= heroPersistedSeq && b.seq > persistedMark)) dirty.add('account');
      } else {
        writeFailed('hero', store);
      }
      return ok;
    }
    const sealed = hero.unbanked.filter((b) => b.seq <= heroPersistedSeq);
    const doc = syncAccountHero(bankBatches(account, hero.heroId, sealed), hero);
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

  /** Write every dirty document now, in order. */
  const writeAllDirty = (): boolean => {
    queue.clear();
    snapshotWorld();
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

  // ── operations with rollback ──
  const SAVE_FAIL: OpResult = { ok: false, reason: SAVE_FAILED_TEXT };
  /** Apply a hero-only inventory change and write the hero (rolled back if the write fails). */
  const commitHero = (r: InvResult, loadout: boolean): OpResult => {
    if (!r.ok) return { ok: false, reason: r.reason };
    const prevHero = hero;
    setHero(r.hero, loadout);
    if (isDebug) { dirty.delete('hero'); return { ok: true }; }
    if (writeDoc('hero')) { touch(); return { ok: true }; }
    // Roll the operation back. The hero stays dirty (writeFailed): the next safe point retries the write, so
    // saveHealth recovers once storage does. The failed write's world snapshot is rolled back with it, so the
    // ledger signature is forgotten: the next snapshot copies the live ledger again (else a stale one is stored).
    hero = prevHero;
    lastLedgerSig = '';
    touch(loadout);
    return SAVE_FAIL;
  };

  const opCtx = (): { areaLevel: number } => ({ areaLevel: areaLevel() });
  /** Every entry point loads lazily, so a caller that forgot `load()` still gets the stored profile. */
  const ensure = (): void => { if (!loaded) service.load(); };
  const actions: InventoryActions = {
    equip: (uid, slot) => { ensure(); snapshotWorld(); return commitHero(equipItem(hero, uid, slot, opCtx()), true); },
    unequip: (slot: EquipSlot) => { ensure(); return commitHero(unequipSlot(hero, slot), true); },
    salvage: (uids) => {
      ensure();
      if (health() !== 'ok' && !isDebug) return { ok: false, reason: SALVAGE_DISABLED_TEXT };
      const r = salvageItems(hero, account, uids);
      if (!r.ok) return { ok: false, reason: r.reason };
      if (isDebug) { account = r.account; setHero(r.hero); dirty.delete('hero'); touch(); return { ok: true }; }
      // Destination (account: wallet + removedUids) first, then the source (hero bag).
      const prevAccount = account;
      const sealed = hero.unbanked.filter((b) => b.seq <= heroPersistedSeq);
      const accDoc = syncAccountHero(bankBatches(r.account, hero.heroId, sealed), hero);
      const t0 = clock();
      const ok = accountStore.save(accDoc);
      stats.writes++;
      stats.maxWriteMs = Math.max(stats.maxWriteMs, clock() - t0);
      if (!ok) {
        writeFailed('account', accountStore);
        account = prevAccount;
        touch();
        return SAVE_FAIL;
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
    enhance: () => ({ ok: false, reason: NOT_YET_TEXT }),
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
      dirty.add('account');
    },
    known: (uid) => knownSet().has(uid),
    suppressed: () => { stats.suppressedDuplicates++; },
  });

  const service: RealProfileService = {
    load(): ProfileLoadReport {
      const notes: string[] = [];
      let source: ProfileLoadReport['source'] = 'stored';
      const storedAccount = accountStore.load();
      if (accountStore.lastLoad.source === 'fallback') notes.push(`${accountStore.key}: slot ${accountStore.lastLoad.slot} (fallback)`);
      if (accountStore.lastLoad.newerSlots === 2) readOnly = true;
      let acc = storedAccount ?? newAccountDoc();
      let h: HeroDoc | null = null;
      const heroId = isDebug ? null : acc.activeHero;
      if (heroId) {
        heroStore = createHeroStore(heroId, { storage, prefix });
        h = heroStore.load();
        if (heroStore.lastLoad.source === 'fallback') notes.push(`${heroStore.key}: slot ${heroStore.lastLoad.slot} (fallback)`);
        if (heroStore.lastLoad.newerSlots === 2) readOnly = true;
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
        if (heroId) notes.push(`a fresh hero was created under ${id}`);
      }
      needsRegistration = !isDebug && storedAccount?.activeHero !== h.heroId;
      // Item data migrations (none at ITEM_DATA_VERSION 1); unknown content stays raw.
      const migrated = migrateHeroItems(h);
      if (migrated !== h) { h = migrated; dirty.add('hero'); }
      persistedMark = storedAccount ? bankedSeq(storedAccount, h.heroId) : 0;
      heroPersistedSeq = Math.max(0, ...h.unbanked.map((b) => b.seq));
      const rec = reconcileProfile(acc, h, null, null, now());
      notes.push(...rec.report.notes);
      if (rec.report.removed || rec.report.deduplicated || rec.report.weaponRestored || rec.hero.ledger !== h.ledger) dirty.add('hero');
      if (rec.account !== acc) dirty.add('account');
      account = rec.account;
      hero = rec.hero;
      openSeq = 0;
      loaded = true;
      loadoutVersion++;
      touch();
      return {
        source, heroId: hero.heroId,
        reconciled: { removed: rec.report.removed, deduplicated: rec.report.deduplicated, groundDropped: rec.report.groundDropped },
        saveHealth: health(), notes,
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
      if (viewCache && viewCache.version === stateVersion && viewCache.loadout === loadoutVersion && viewCache.health === h) return viewCache.view;
      const view = buildProfileView({ hero, account, saveHealth: h, isDebug, loadoutVersion, areaLevel: area, cache: compareCache });
      viewCache = { version: stateVersion, loadout: loadoutVersion, health: h, view };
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
      snapshotWorld();
      // A new run never keeps the previous world: its ledger copy would overwrite the advanced one.
      world = null;
      lastLedgerSig = '';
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
      if (isDebug) { dirty.clear(); return true; }
      if (SPREAD_REASONS.has(reason)) {
        snapshotWorld();
        queue.enqueue(dirty);
        if (queue.pending.length > 0) stats.autosaves++;
        return health() !== 'failing';
      }
      return writeAllDirty();
    },
    flushNow(reason: 'hidden' | 'pagehide'): boolean {
      void reason;
      if (!loaded) return true;
      if (isDebug) { dirty.clear(); return true; }
      return writeAllDirty();
    },
    isDebug,
    attachWorld(src: ProfileWorldSource | null): void {
      snapshotWorld();
      world = src;
      lastLedgerSig = '';
      snapshotWorld();
    },
    syncLedger(ledger: LootLedger): void {
      setHero({ ...hero, ledger: cloneLedger(ledger) });
    },
    pump(): void {
      if (isDebug) { queue.clear(); return; }
      const id = queue.next();
      if (!id) return;
      if (!dirty.has(id) && !(id === 'account' && hero.unbanked.some((b) => b.seq > persistedMark && b.seq <= heroPersistedSeq))) return;
      writeDoc(id);
      touch();
    },
    onVisible(): void {
      accountStore.invalidate();
      heroStore?.invalidate();
    },
    saveStats(): ProfileSaveStats {
      return { ...stats, maxSpreadFrames: queue.maxSpreadFrames, saveHealth: health() };
    },
    storageUsage() {
      const keys = [...slotKeys(accountKey(prefix)), ...(heroStore ? slotKeys(heroStore.key) : [])];
      return storageUsage(storage, keys);
    },
    firsts() {
      return hero.firsts;
    },
  };
  return service;
}
