/**
 * `reconcileProfile(account, hero, stash, run)` (SPEC §8.4; C): pure, run on every load, after migrations and
 * before anything reads the documents.
 *
 *  1. A uid in `account.removedUids` (salvaged, …) is removed wherever it is (the salvage's account write
 *     succeeded but the hero write did not).
 *  2. A uid in the stash and in the hero's doll / bag / recovered keeps the STASH copy (stash moves write the
 *     stash first).
 *  3. A uid in the hero and in `run.ground` drops the GROUND copy (pickups write the hero first).
 *  4. A duplicate inside one document keeps the first (doll order, then bag cells, then recovered).
 *  5. Currency / glyph batches the hero holds (`HeroDoc.unbanked`) that the account has not banked are banked;
 *     the rest are dropped (exactly once, meta/wallet.ts).
 *  6. The weapon slot is never empty: if the worn weapon was removed, a fresh starter weapon is issued (noted).
 *  7. `ledger.rolledKeys` keeps its newest ROLLED_KEYS_MAX entries; the account's hero list carries the level.
 * The report counts what changed; the notes are for report v3.
 */
import { EQUIP_SLOTS } from '../sim/items/equip';
import type { EquipSlot, ItemInstance } from '../sim/items/types';
import { starterKitWeapon, starterUid, syncAccountHero } from './profile';
import type { AccountDoc, HeroDoc, RunDoc, StashDoc } from './types';
import { ROLLED_KEYS_MAX } from './types';
import { bankStoredBatches } from './wallet';

export interface ReconcileReport {
  removed: number;
  deduplicated: number;
  groundDropped: number;
  /** Unbanked currency batches added to the wallet. */
  banked: number;
  weaponRestored: boolean;
  notes: string[];
}

export interface ReconcileResult {
  account: AccountDoc; hero: HeroDoc; stash: StashDoc | null; run: RunDoc | null; report: ReconcileReport;
}

export function reconcileProfile(account: Readonly<AccountDoc>, hero: Readonly<HeroDoc>, stash: Readonly<StashDoc> | null, run: Readonly<RunDoc> | null, now = 0): ReconcileResult {
  const report: ReconcileReport = { removed: 0, deduplicated: 0, groundDropped: 0, banked: 0, weaponRestored: false, notes: [] };
  const removed = new Set(account.removedUids);

  // Stash first: it wins over the hero.
  const stashUids = new Set<string>();
  let nextStash: StashDoc | null = null;
  if (stash) {
    nextStash = {
      tabs: stash.tabs.map((tab) => tab.map((c) => {
        if (!c) return null;
        if (removed.has(c.uid)) { report.removed++; return null; }
        if (stashUids.has(c.uid)) { report.deduplicated++; return null; }
        stashUids.add(c.uid);
        return c;
      })),
    };
  }

  const heroUids = new Set<string>();
  const keep = (it: ItemInstance): boolean => {
    if (removed.has(it.uid)) { report.removed++; return false; }
    if (stashUids.has(it.uid) || heroUids.has(it.uid)) { report.deduplicated++; return false; }
    heroUids.add(it.uid);
    return true;
  };
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const s of EQUIP_SLOTS) { const it = hero.equipped[s]; if (it && keep(it)) equipped[s] = it; }
  const bag = hero.bag.map((c) => (c && keep(c) ? c : null));
  const recovered = hero.recovered.filter((r) => keep(r));

  if (!equipped.weapon) {
    let k = 1;
    while (heroUids.has(starterUid(hero.heroId, k)) || removed.has(starterUid(hero.heroId, k)) || stashUids.has(starterUid(hero.heroId, k))) k++;
    equipped.weapon = starterKitWeapon(hero.heroId, now, k);
    heroUids.add(equipped.weapon.uid);
    report.weaponRestored = true;
    report.notes.push('weapon slot was empty: a starter weapon was issued');
  }

  let nextRun: RunDoc | null = null;
  if (run) {
    const groundUids = new Set<string>();
    const ground = run.ground.filter((g) => {
      const u = g.item.uid;
      if (removed.has(u) || stashUids.has(u) || heroUids.has(u) || groundUids.has(u)) { report.groundDropped++; return false; }
      groundUids.add(u);
      return true;
    });
    nextRun = ground.length === run.ground.length ? (run as RunDoc) : { ...run, ground };
  }

  const rolledKeys = hero.ledger.rolledKeys.length > ROLLED_KEYS_MAX ? hero.ledger.rolledKeys.slice(-ROLLED_KEYS_MAX) : hero.ledger.rolledKeys;
  let nextHero: HeroDoc = { ...hero, equipped, bag, recovered, ledger: rolledKeys === hero.ledger.rolledKeys ? hero.ledger : { ...hero.ledger, rolledKeys } };
  const banked = bankStoredBatches(account, nextHero);
  nextHero = banked.hero;
  report.banked = banked.banked;
  if (banked.banked > 0) report.notes.push(`${banked.banked} unbanked currency batch${banked.banked === 1 ? '' : 'es'} banked`);
  const nextAccount = syncAccountHero(banked.account, nextHero);
  if (report.removed) report.notes.push(`${report.removed} removed item${report.removed === 1 ? '' : 's'} dropped`);
  if (report.deduplicated) report.notes.push(`${report.deduplicated} duplicate item${report.deduplicated === 1 ? '' : 's'} dropped`);
  if (report.groundDropped) report.notes.push(`${report.groundDropped} ground cop${report.groundDropped === 1 ? 'y' : 'ies'} dropped`);
  return { account: nextAccount, hero: nextHero, stash: nextStash, run: nextRun, report };
}
