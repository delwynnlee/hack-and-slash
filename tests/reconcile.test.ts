/**
 * `reconcileProfile` (SPEC §8.4; M2_PLAN §2.8 C reconcile): removed uids go everywhere, the stash copy wins over
 * the hero, the hero copy wins over the run's ground, a duplicate inside one document keeps the first, unbanked
 * currency is banked exactly once, an empty weapon slot is refilled, rolledKeys stay capped. Pure.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { newAccountDoc, newHeroDoc, starterUid } from '../src/meta/profile';
import { reconcileProfile } from '../src/meta/reconcile';
import { emptyExpeditionStats } from '../src/meta/expedition';
import type { AccountDoc, ExpeditionStats, HeroDoc, RunDoc, StashDoc } from '../src/meta/types';
import { ROLLED_KEYS_MAX } from '../src/meta/types';
import { visibleWallet } from '../src/meta/wallet';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';

const item = (uid: string, baseId = 'band'): ItemInstance =>
  rollItem(new Rng(2), { uid, rarity: 'common', itemLevel: 2, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 2, playSec: 0, baseId });

function heroWith(bag: ItemInstance[], extra: Partial<HeroDoc> = {}): HeroDoc {
  const h = newHeroDoc('rc', 1, 0);
  const cells = h.bag.slice();
  bag.forEach((it, i) => { cells[i] = it; });
  return Object.freeze({ ...h, bag: cells, ...extra });
}

// Inc 2 W0: the RunDoc / ExpeditionStats literals follow the final v1 shapes (meta/types.ts; reconcile reads only `ground`).
const stats: ExpeditionStats = emptyExpeditionStats();
const carry = { lifeFrac: 1, rage: 0, potions: 3, potionFill: 0, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 0, 0] as [number, number, number], powerCooldowns: {} };
const runWith = (ground: ItemInstance[]): RunDoc => ({
  dungeonId: 'ossuary', genVersion: 1, contentHash: 'x', encounterVersion: 1, presentation: 'chamber', runSeed: 1, run: 1,
  descent: 1, floor: 1, areaLevels: [2, 3, 4],
  rooms: { cleared: [], visited: [], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [], visits: [] },
  current: { roomId: 0, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
  ground: ground.map((g) => ({ item: g, x: 1, y: 1, roomId: 0 })), carry, stats, floorStats: emptyExpeditionStats(), playSec: 0, startedAt: 0,
});

describe('reconcileProfile (SPEC §8.4)', () => {
  it('a uid in removedUids is removed wherever it is', () => {
    const a = item('gone');
    const account: AccountDoc = { ...newAccountDoc(), removedUids: ['gone'] };
    const stash: StashDoc = { tabs: [[item('gone'), null]] };
    const r = reconcileProfile(account, heroWith([a, item('keep')]), stash, runWith([item('gone')]));
    expect(r.hero.bag.filter(Boolean).map((i) => i!.uid)).toEqual(['keep']);
    expect(r.stash!.tabs[0]).toEqual([null, null]);
    expect(r.run!.ground).toEqual([]);
    expect(r.report.removed).toBe(2);
    expect(r.report.groundDropped).toBe(1);
  });

  it('stash wins over the hero; the hero wins over the ground; duplicates keep the first', () => {
    const stash: StashDoc = { tabs: [[item('both'), item('dupS'), item('dupS')]] };
    const hero = heroWith([item('both'), item('mine'), item('twice'), item('twice')], { recovered: [item('twice')] });
    const run = runWith([item('mine'), item('loose'), item('loose')]);
    const r = reconcileProfile(newAccountDoc(), hero, stash, run);
    expect(r.stash!.tabs[0].map((c) => c?.uid ?? null)).toEqual(['both', 'dupS', null]);
    expect(r.hero.bag.filter(Boolean).map((i) => i!.uid)).toEqual(['mine', 'twice']);
    expect(r.hero.bag[2]?.uid).toBe('twice');   // cells keep their place
    expect(r.hero.recovered).toEqual([]);
    expect(r.run!.ground.map((g) => g.item.uid)).toEqual(['loose']);
    expect(r.report).toMatchObject({ deduplicated: 4, groundDropped: 2, removed: 0 });
  });

  it('banks unbanked currency exactly once', () => {
    const hero = heroWith([], { unbanked: [{ seq: 3, currency: { ash: 5 }, glyphs: {} }, { seq: 4, currency: { ash: 7, embers: 1 }, glyphs: { vael: 1 } }] });
    // The stored account already banked seq 3.
    const account: AccountDoc = { ...newAccountDoc(), wallet: { ash: 105, embers: 0, tears: 0 }, banked: { rc: 3 } };
    const r = reconcileProfile(account, hero, null, null);
    expect(r.account.wallet).toEqual({ ash: 112, embers: 1, tears: 0 });
    expect(r.account.glyphs).toEqual({ vael: 1 });
    expect(r.account.banked.rc).toBe(4);
    expect(r.report.banked).toBe(1);
    // The fresh batch stays on the hero until an account write persists it, and no longer counts as visible.
    expect(r.hero.unbanked.map((b) => b.seq)).toEqual([4]);
    expect(visibleWallet(r.account, r.hero)).toEqual({ ash: 112, embers: 1, tears: 0 });
    // Reconciling the result again changes nothing (idempotent).
    const again = reconcileProfile(r.account, r.hero, null, null);
    expect(again.account.wallet).toEqual(r.account.wallet);
    expect(again.report.banked).toBe(0);
  });

  it('refills an empty weapon slot with a fresh starter weapon; caps rolledKeys; syncs the account hero list', () => {
    const base = newHeroDoc('rc', 1, 0);
    const removed = base.equipped.weapon!.uid;
    const account: AccountDoc = { ...newAccountDoc(), removedUids: [removed], heroes: [{ id: 'rc', classId: 'revenant', level: 1 }], activeHero: 'rc' };
    const keys = Array.from({ length: ROLLED_KEYS_MAX + 10 }, (_, i) => `k${i}`);
    const hero = { ...base, level: 7, ledger: { ...base.ledger, rolledKeys: keys } };
    const r = reconcileProfile(account, hero, null, null, 1234);
    expect(r.report.weaponRestored).toBe(true);
    expect(r.hero.equipped.weapon?.uid).toBe(starterUid('rc', 1));
    expect(r.hero.equipped.weapon?.acquired.at).toBe(1234);
    expect(r.hero.ledger.rolledKeys).toHaveLength(ROLLED_KEYS_MAX);
    expect(r.hero.ledger.rolledKeys[0]).toBe('k10');
    expect(r.account.heroes).toEqual([{ id: 'rc', classId: 'revenant', level: 7 }]);
  });

  it('changes nothing on a clean profile and never mutates its inputs', () => {
    const hero = heroWith([item('a'), item('b')]);
    const account = Object.freeze(newAccountDoc());
    const r = reconcileProfile(account, hero, null, null);
    expect(r.report).toEqual({ removed: 0, deduplicated: 0, groundDropped: 0, banked: 0, weaponRestored: false, notes: [] });
    expect(r.hero.bag).toEqual(hero.bag);
    expect(r.stash).toBeNull();
    expect(r.run).toBeNull();
  });
});
