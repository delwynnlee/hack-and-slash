/**
 * Inc 1 fixer regressions for the profile service and the save stores (QA findings, M2 Inc 1 review):
 *  - a rolled-back hero write leaves the hero dirty, so the next safe point retries it and saveHealth recovers;
 *    the rolled-back world snapshot does not leave a stale ledger signature behind (rolledKeys kept);
 *  - two app instances on one storage: the stale one is refused (read only) instead of overwriting the other's
 *    newer pickups and currency;
 *  - one HeroDoc encode per hero write (SPEC §8.8): the record size comes from the store, not a second encode;
 *  - played seconds accumulate without a HeroDoc copy per frame and still reach the stored hero, also across a
 *    rolled-back operation;
 *  - fix 2 (QA saves-1): when the account names a hero whose document is missing or unusable, load() keeps the
 *    hero store it loaded (its known seq), so a second instance's first hero write is refused instead of
 *    replacing the first instance's saved hero.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore } from '../src/persist/hero';
import { docChars } from '../src/persist/quota';
import { encodeSlot } from '../src/persist/saveCodec';
import { MemoryStorage } from '../src/persist/storage';
import { rollItem } from '../src/sim/items/roll';
import { cloneLedger } from '../src/sim/loot/ledger';
import type { LootLedger } from '../src/sim/loot/types';
import { FaultyStorage } from './helpers/faultyStorage';

const drop = (uid: string) => rollItem(new Rng(5), { uid, rarity: 'rare', itemLevel: 4, source: 'chest', areaId: 'courtyard', areaLevel: 4, heroLevel: 5, playSec: 0, baseId: 'kettle_hat' });

describe('a failed hero write is retried and keeps the world ledger', () => {
  it('after a rolled-back favourite, the next safe point retries, health recovers and the live ledger is stored', () => {
    const s = new FaultyStorage();
    const p = createProfileService({ storage: s, seed: () => 4, now: () => 1, clock: () => 0 });
    p.load();
    const info = p.beginRun('courtyard');
    const live: LootLedger = cloneLedger(info.ledger);
    p.attachWorld({ ledger: () => live, hero: () => ({ level: 1, xp: 0 }) });
    p.savePoint('transition');
    const weaponUid = p.view().equipped.weapon!.uid;
    live.rolledKeys.push(`cy:${info.run}:p1:e0`);
    s.plan = { failKeys: /hc\.hero\./ };
    expect(p.actions.favourite(weaponUid, true).ok).toBe(false);
    expect(p.saveHealth).toBe('failing');
    s.plan = {};
    // (a) the failed hero is still dirty: the menu safe point writes it and health is 'ok' again
    expect(p.savePoint('menu')).toBe(true);
    expect(p.saveHealth).toBe('ok');
    // (b) the stored hero carries the world's ledger (the key the failed write's snapshot had copied)
    const stored = createHeroStore(p.view().heroId, { storage: s }).load()!;
    expect(stored.ledger.rolledKeys).toContain(`cy:${info.run}:p1:e0`);
    // the rolled-back favourite is not stored
    expect(stored.equipped.weapon!.flags.favourite).toBe(false);
  });

  it('a failed salvage account write leaves the account dirty: the next safe point retries it', () => {
    const s = new FaultyStorage();
    const p = createProfileService({ storage: s, seed: () => 6, now: () => 1, clock: () => 0 });
    p.load();
    p.savePoint('menu');
    expect(p.lootSink().tryTakeItem(drop('salv000000001'))).toBe(true);
    expect(p.savePoint('menu')).toBe(true);
    s.plan = { failKeys: /hc\.account\./ };
    expect(p.actions.salvage(['salv000000001']).ok).toBe(false);
    expect(p.saveHealth).toBe('failing');
    s.plan = {};
    expect(p.savePoint('menu')).toBe(true);
    expect(p.saveHealth).toBe('ok');
    expect(p.actions.salvage(['salv000000001']).ok).toBe(true);
  });
});

describe('two app instances on one storage', () => {
  it("the stale instance is refused (read only) and the other instance's pickup and currency survive", () => {
    const s = new MemoryStorage();
    const a = createProfileService({ storage: s, seed: () => 7, now: () => 1 });
    a.load(); a.beginRun('courtyard'); a.savePoint('transition');
    const b = createProfileService({ storage: s, seed: () => 8, now: () => 2 });
    b.load();
    expect(b.view().heroId).toBe(a.view().heroId);
    a.lootSink().tryTakeItem(drop('rareX00000001'));
    a.lootSink().addCurrency('ash', 50);
    expect(a.savePoint('menu')).toBe(true);
    b.lootSink().addCurrency('ash', 3);
    expect(b.savePoint('menu')).toBe(false);
    expect(b.saveHealth).toBe('readOnly');
    expect(b.savePoint('menu')).toBe(false);            // still refused at the next safe point
    expect(a.savePoint('menu')).toBe(true);              // the instance that wrote last keeps saving
    const c = createProfileService({ storage: s, seed: () => 9 });
    c.load();
    const v = c.view();
    expect(v.bag.filter(Boolean).map((i) => i!.uid)).toContain('rareX00000001');
    expect(v.wallet.ash).toBe(50);
  });

  it('one instance alone never trips the guard (visibility invalidation, a failed write, many saves)', () => {
    const s = new FaultyStorage();
    const p = createProfileService({ storage: s, seed: () => 3, now: () => 1 });
    p.load();
    for (let i = 0; i < 5; i++) { p.lootSink().addCurrency('ash', 1); expect(p.savePoint('menu')).toBe(true); p.onVisible(); }
    s.plan = { failKeys: /hc\.hero\./ };
    p.addPlaySec(1);
    expect(p.savePoint('menu')).toBe(false);
    s.plan = {};
    expect(p.savePoint('menu')).toBe(true);
    expect(p.saveHealth).toBe('ok');
  });
});

/** The account names hero X but X has no document (registration landed, the hero write was refused). */
function orphanAccount(s: FaultyStorage): string {
  const p0 = createProfileService({ storage: s, seed: () => 11, now: () => 1 });
  p0.load();
  const id = p0.view().heroId;
  s.plan = { failKeys: /hc\.hero\./ };
  expect(p0.savePoint('menu')).toBe(false);
  s.plan = {};
  expect(createAccountStore({ storage: s }).load()!.activeHero).toBe(id);
  expect(createHeroStore(id, { storage: s }).load()).toBe(null);
  return id;
}

describe('two instances on an account whose hero document is missing (fix 2, QA saves-1)', () => {
  const race = (s: FaultyStorage, id: string) => {
    const a = createProfileService({ storage: s, seed: () => 21, now: () => 2 });
    const b = createProfileService({ storage: s, seed: () => 22, now: () => 3 });
    expect(a.load().heroId).toBe(id);
    expect(b.load().heroId).toBe(id);
    a.lootSink().addCurrency('ash', 40);
    expect(a.lootSink().tryTakeItem(drop('aRare00000001'))).toBe(true);
    expect(a.savePoint('menu')).toBe(true);
    expect(a.saveHealth).toBe('ok');
    b.lootSink().addCurrency('ash', 1);
    // B's first write is the hero write (the account already names X): it must be refused, not adopt A's seq.
    expect(b.savePoint('menu')).toBe(false);
    expect(b.saveHealth).toBe('readOnly');
    expect(createHeroStore(id, { storage: s }).load()!.ledger.seed).toBe(21);   // A's hero, not B's fresh one
    const r = createProfileService({ storage: s, seed: () => 99, now: () => 9 });
    expect(r.load().heroId).toBe(id);
    const v = r.view();
    expect(v.bag.filter(Boolean).map((i) => i!.uid)).toContain('aRare00000001');
    expect(v.wallet.ash).toBe(40);
  };

  it("missing document: B is refused (read only) and A's saved Rare and Ash survive", () => {
    const s = new FaultyStorage();
    race(s, orphanAccount(s));
  });

  it("unusable document (valid envelope, invalid hero): the same, A's data survives", () => {
    const s = new FaultyStorage();
    const id = orphanAccount(s);
    s.setItem(`hc.hero.${id}.a`, encodeSlot(5, 1, JSON.stringify({ junk: true })));
    expect(createHeroStore(id, { storage: s }).load()).toBe(null);
    race(s, id);
  });

  it('one instance alone after the orphan state never trips the guard and reloads its data', () => {
    const s = new FaultyStorage();
    const id = orphanAccount(s);
    const a = createProfileService({ storage: s, seed: () => 21, now: () => 2 });
    a.load();
    for (let i = 0; i < 20; i++) {
      a.lootSink().addCurrency('ash', 1);
      if (i % 4 === 0) a.onVisible();
      if (i === 10) a.lootSink().tryTakeItem(drop('aRare00000002'));
      expect(a.savePoint('menu')).toBe(true);
      expect(a.saveHealth).toBe('ok');
    }
    const r = createProfileService({ storage: s, seed: () => 99, now: () => 9 });
    expect(r.load().heroId).toBe(id);
    const v = r.view();
    expect(v.wallet.ash).toBe(20);
    expect(v.bag.filter(Boolean).map((i) => i!.uid)).toContain('aRare00000002');
  });
});

describe('save cost and play time', () => {
  it('a hero write encodes the HeroDoc once; heroChars equals the stored record size', () => {
    const s = new MemoryStorage();
    let stringifies = 0;
    const orig = JSON.stringify;
    (JSON as { stringify: typeof JSON.stringify }).stringify = ((v: unknown, ...r: unknown[]) => {
      if (v && typeof v === 'object' && 'heroId' in (v as object) && 'bag' in (v as object)) stringifies++;
      return (orig as (...a: unknown[]) => string)(v, ...r);
    }) as typeof JSON.stringify;
    let p: ReturnType<typeof createProfileService>;
    try {
      p = createProfileService({ storage: s, seed: () => 3, now: () => 1 });
      p.load();
      p.savePoint('transition');
      stringifies = 0;
      p.lootSink().addCurrency('ash', 1);
      p.savePoint('menu');
      expect(stringifies).toBe(1);
    } finally { (JSON as { stringify: typeof JSON.stringify }).stringify = orig; }
    const key = `hc.hero.${p.view().heroId}`;
    const slot = [`${key}.a`, `${key}.b`].map((k) => ({ k, v: s.getItem(k) })).filter((x) => x.v !== null)
      .sort((x, y) => Number(y.v!.split('|')[1]) - Number(x.v!.split('|')[1]))[0];
    expect(p.saveStats().heroChars).toBe(slot.k.length + slot.v!.length);
    expect(Math.abs(p.saveStats().heroChars - docChars(slot.k, JSON.stringify(createHeroStore(p.view().heroId, { storage: s }).load())))).toBeLessThan(8);
  });

  it('played seconds accumulate per frame and reach the stored hero, also across a rolled-back operation', () => {
    const s = new FaultyStorage();
    const p = createProfileService({ storage: s, seed: () => 2, now: () => 1, clock: () => 0 });
    p.load();
    p.savePoint('menu');
    for (let i = 0; i < 60; i++) p.addPlaySec(1 / 60);
    expect(p.playSec()).toBeCloseTo(1, 9);
    const weaponUid = p.view().equipped.weapon!.uid;
    s.plan = { failKeys: /hc\.hero\./ };
    expect(p.actions.favourite(weaponUid, true).ok).toBe(false);   // rolled back
    for (let i = 0; i < 60; i++) p.addPlaySec(1 / 60);
    s.plan = {};
    expect(p.playSec()).toBeCloseTo(2, 9);
    expect(p.actions.favourite(weaponUid, true).ok).toBe(true);
    const stored = createHeroStore(p.view().heroId, { storage: s }).load()!;
    expect(stored.playSec).toBeCloseTo(2, 9);
    expect(p.playSec()).toBeCloseTo(2, 9);
  });
});
