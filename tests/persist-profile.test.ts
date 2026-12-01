/**
 * The real ProfileService (SPEC §2.9, §7.13, §8.1–8.7; C): first-entry creation, reload, safe points (write
 * order, frame spreading, supersede), the debug and dev namespaces, inventory actions with write-through and
 * rollback, salvage destination-before-source, the loot sink (bag, firsts, duplicates, currency banking), runs,
 * the attached world, saveHealth (failing / readOnly) and the report numbers.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { READ_ONLY_NEWER_TEXT, SALVAGE_DISABLED_TEXT, SAVE_FAILED_TEXT, createProfileService } from '../src/app/profile/ProfileService';
import { newHeroDoc } from '../src/meta/profile';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore } from '../src/persist/hero';
import { encodeSlot } from '../src/persist/saveCodec';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance, Rarity } from '../src/sim/items/types';
import { cloneLedger } from '../src/sim/loot/ledger';
import type { LootLedger } from '../src/sim/loot/types';
import { FaultyStorage } from './helpers/faultyStorage';

let uidN = 0;
const drop = (rarity: Rarity = 'magic', baseId = 'band', ilvl = 3): ItemInstance =>
  rollItem(new Rng(++uidN), { uid: `drop${uidN}`, rarity, itemLevel: ilvl, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 0, baseId });

const service = (storage: FaultyStorage, extra: Parameters<typeof createProfileService>[0] = {}) =>
  createProfileService({ storage, now: () => 1_700_000_000_000, clock: () => 0, seed: () => 4242, ...extra });

const keysWritten = (s: FaultyStorage): string[] => s.writtenKeys().map((k) => k.replace(/\.[ab]$/, '').replace(/hero\.h[0-9a-z]+$/, 'hero'));

describe('ProfileService: load, create, reload', () => {
  it('creates the hero on first entry without writing; the first safe point registers it (account → hero); a reload finds it', () => {
    const s = new FaultyStorage();
    const p = service(s);
    const r = p.load();
    expect(r.source).toBe('new');
    expect(s.writes).toBe(0);
    const v = p.view();
    expect(v.hero).toMatchObject({ level: 1, xp: 0, xpToNext: 200, life: 120, armour: 20 });
    expect(v.hero.strike).toBeGreaterThan(0);
    expect(v.equipped.weapon).toMatchObject({ baseId: 'greatsword', rarity: 'common', itemLevel: 1 });
    expect(v.bag.every((c) => c === null)).toBe(true);
    expect(v.isDebug).toBe(false);
    expect(p.savePoint('transition')).toBe(true);
    // A new hero: the account (the profile's root) names it before its first hero write, so a crash in between
    // cannot orphan the hero document.
    expect(keysWritten(s)).toEqual(['hc.account', 'hc.hero']);
    p.lootSink().addCurrency('ash', 1);
    p.savePoint('transition');
    expect(keysWritten(s).slice(2)).toEqual(['hc.hero', 'hc.account']);   // then the normal order
    const p2 = service(s);
    const r2 = p2.load();
    expect(r2).toMatchObject({ source: 'stored', heroId: r.heroId, saveHealth: 'ok' });
    expect(p2.view().equipped.weapon?.uid).toBe(v.equipped.weapon?.uid);
  });

  it('debug mode never touches storage; devSave uses hc.dev.*', () => {
    const s = new FaultyStorage();
    const d = service(s, { mode: 'debug', debugHeroLevel: 7 });
    expect(d.load().source).toBe('debug');
    expect(d.isDebug).toBe(true);
    expect(d.view().isDebug).toBe(true);
    expect(d.view().hero.level).toBe(7);
    d.lootSink().tryTakeItem(drop());
    expect(d.savePoint('transition')).toBe(true);
    expect(d.flushNow('pagehide')).toBe(true);
    expect(d.actions.equip(d.view().bag[0]!.uid).ok).toBe(true);    // in memory only
    expect(d.view().equipped.ring1).toBeDefined();
    expect(s.log).toEqual([]);
    const dev = service(s, { mode: 'devSave' });
    dev.load();
    dev.savePoint('transition');
    expect(s.writtenKeys().every((k) => k.startsWith('hc.dev.'))).toBe(true);
    expect(s.entries().some(([k]) => k.startsWith('hc.hero.') || k.startsWith('hc.account'))).toBe(false);
  });
});

describe('ProfileService: safe points (SPEC §8.4)', () => {
  it('gameplay safe points are frame-spread: nothing in the raising frame, then one document per pump', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    p.savePoint('transition');
    const n = s.writes;
    p.lootSink().tryTakeItem(drop());
    p.lootSink().addCurrency('ash', 5);
    expect(p.savePoint('roomClear')).toBe(true);
    expect(s.writes).toBe(n);
    p.pump();                                          // the safe point's own frame
    expect(s.writes).toBe(n);
    p.lootSink().tryTakeItem(drop());                  // a change after the safe point is included (superseded)
    p.pump();
    expect(keysWritten(s).slice(n)).toEqual(['hc.hero']);
    p.pump();
    expect(keysWritten(s).slice(n)).toEqual(['hc.hero', 'hc.account']);
    p.pump();
    expect(s.writes).toBe(n + 2);
    const reread = service(s);
    reread.load();
    expect(reread.view().bag.filter(Boolean)).toHaveLength(2);
    expect(reread.view().wallet.ash).toBe(5);
    expect(p.saveStats()).toMatchObject({ writes: n + 2, failures: 0, maxSpreadFrames: 3, saveHealth: 'ok', overBudget: 0, suppressedDuplicates: 0 });
    expect(p.saveStats().heroChars).toBeGreaterThan(1000);
  });

  it('a sync safe point drops the queue and writes everything now', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    p.savePoint('transition');
    const n = s.writes;
    p.lootSink().addCurrency('embers', 1);
    p.savePoint('roomClear');
    expect(p.flushNow('hidden')).toBe(true);
    expect(keysWritten(s).slice(n)).toEqual(['hc.hero', 'hc.account']);
    p.pump(); p.pump();
    expect(s.writes).toBe(n + 2);
  });
});

describe('ProfileService: inventory actions write through and roll back (SPEC §7.13)', () => {
  it('equip writes the hero at once; a failed write rolls it back with the SPEC text and saveHealth failing', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    p.savePoint('transition');
    p.lootSink().tryTakeItem(drop('magic', 'band'));
    const uid = p.view().bag[0]!.uid;
    const v0 = p.view().loadoutVersion;
    s.plan = { failAfterWrites: 0 };
    expect(p.actions.equip(uid)).toEqual({ ok: false, reason: SAVE_FAILED_TEXT });
    expect(p.saveHealth).toBe('failing');
    expect(p.view().saveHealth).toBe('failing');
    expect(p.view().equipped.ring1).toBeUndefined();
    expect(p.view().bag[0]?.uid).toBe(uid);
    expect(p.actions.salvage([uid])).toEqual({ ok: false, reason: SALVAGE_DISABLED_TEXT });
    s.plan = {};
    expect(p.actions.equip(uid)).toEqual({ ok: true });
    expect(p.saveHealth).toBe('ok');
    expect(p.view().equipped.ring1?.uid).toBe(uid);
    expect(p.view().loadoutVersion).toBeGreaterThan(v0);
    expect(p.heroSpec(null).equipped.ring1?.uid).toBe(uid);
    expect(service(s).view().equipped.ring1?.uid).toBe(uid);   // a reload sees it
  });

  it('salvage writes the account (wallet + removedUids) BEFORE the hero', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    p.lootSink().tryTakeItem(drop('rare', 'band', 9));
    p.savePoint('menu');
    const uid = p.view().bag[0]!.uid;
    const n = s.writtenKeys().length;
    expect(p.actions.salvage([uid])).toEqual({ ok: true });
    expect(keysWritten(s).slice(n)).toEqual(['hc.account', 'hc.hero']);
    expect(p.view().bag[0]).toBeNull();
    expect(p.view().wallet.ash).toBeGreaterThanOrEqual(8);
    expect(p.lootSink().knownUid(uid)).toBe(true);   // in removedUids
    const back = service(s);
    back.load();
    expect(back.view().wallet).toEqual(p.view().wallet);
    // The account write fails → nothing changes.
    p.lootSink().tryTakeItem(drop('common'));
    p.savePoint('menu');
    const u2 = p.view().bag.find(Boolean)!.uid;
    s.plan = { failKeys: /^hc\.account/ };
    expect(p.actions.salvage([u2])).toEqual({ ok: false, reason: SAVE_FAILED_TEXT });
    expect(p.view().bag.some((c) => c?.uid === u2)).toBe(true);
    expect(p.lootSink().knownUid(u2)).toBe(true);
  });

  it('flags, sort, markSeen; later-increment actions refuse', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    p.lootSink().tryTakeItem(drop());
    const uid = p.view().bag[0]!.uid;
    expect(p.view().markers(uid)?.unseen).toBe(true);
    p.actions.markSeen([uid, 'nope']);
    expect(p.view().markers(uid)?.unseen).toBe(false);
    expect(p.actions.markJunk(uid, true).ok).toBe(true);
    expect(p.view().markers(uid)?.junk).toBe(true);
    expect(p.actions.favourite(uid, true).ok).toBe(true);
    expect(p.view().markers(uid)).toMatchObject({ junk: false, favourite: true });
    expect(p.actions.sort().ok).toBe(true);
    expect(p.actions.unequip('weapon')).toEqual({ ok: false, reason: 'The weapon slot is never empty' });
    for (const r of [p.actions.enhance(uid), p.actions.seal(uid, 'cinders'), p.actions.toStash(uid, 0), p.actions.toBag(uid), p.actions.socket(uid, 'vael', 0), p.actions.unsocket(uid, 0)]) expect(r.ok).toBe(false);
  });
});

describe('ProfileService: the loot sink', () => {
  it('bag, acquired.at, firsts with the world playSec, duplicates swallowed, full bag refused', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    const sink = p.lootSink();
    p.attachWorld({ ledger: () => null, hero: () => null, playSec: () => 61.5 });
    const it = drop('magic');
    expect(sink.tryTakeItem(it)).toBe(true);
    expect(sink.knownUid(it.uid)).toBe(true);
    expect(p.view().bag[0]?.acquired.at).toBe(1_700_000_000_000);
    expect(sink.tryTakeItem(it)).toBe(true);                // a known uid is swallowed
    expect(p.view().bag.filter(Boolean)).toHaveLength(1);
    expect(p.saveStats().suppressedDuplicates).toBe(1);
    expect(sink.bagFree()).toBe(39);
    for (let i = 0; i < 39; i++) expect(sink.tryTakeItem(drop('common'))).toBe(true);
    expect(sink.tryTakeItem(drop('common'))).toBe(false);
    expect(sink.bagFree()).toBe(0);
    p.savePoint('transition');
    const stored = createHeroStore(p.view().heroId, { storage: s }).load()!;
    expect(stored.firsts.magic).toEqual({ sec: 61.5, mode: 'courtyard' });
  });

  it('currency shows at once and is banked by the account write after the hero write', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    p.lootSink().addCurrency('ash', 12);
    p.lootSink().addGlyph('vael');
    expect(p.view().wallet.ash).toBe(12);
    expect(p.view().glyphs).toEqual({ vael: 1 });
    p.savePoint('transition');
    const acc = createAccountStore({ storage: s }).load()!;
    expect(acc.wallet.ash).toBe(12);
    expect(acc.glyphs).toEqual({ vael: 1 });
    expect(p.view().wallet.ash).toBe(12);
  });
});

describe('ProfileService: runs and the attached world', () => {
  it('beginRun advances the run, clears rolledKeys, counts runs; firstRuns for the first five', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    const seen: boolean[] = [];
    let last = 0;
    for (let i = 0; i < 7; i++) {
      const r = p.beginRun('courtyard');
      seen.push(r.firstRuns);
      expect(r.run).toBe(last + 1);
      last = r.run;
      expect(r.ledger.rolledKeys).toEqual([]);
      p.syncLedger({ ...r.ledger, rolledKeys: ['cy:x'] });
    }
    expect(seen).toEqual([true, true, true, true, true, false, false]);
    p.savePoint('transition');
    expect(createAccountStore({ storage: s }).load()!.records.courtyardRuns).toBe(7);
    expect(createHeroStore(p.view().heroId, { storage: s }).load()!.progress.runs).toBe(7);
  });

  it('every hero write snapshots the attached world: the runtime ledger copy and the hero level / XP', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    const info = p.beginRun('courtyard');
    const live: LootLedger = cloneLedger(info.ledger);   // installLoot works on its own copy
    let level = 1;
    let xp = 0;
    p.attachWorld({ ledger: () => live, hero: () => ({ level, xp }) });
    live.rolledKeys.push(`cy:${info.run}:p1:e1`);
    level = 2;
    xp = 15.5;
    expect(p.view().hero.level).toBe(2);
    p.savePoint('roomClear');
    p.pump(); p.pump(); p.pump();
    const stored = createHeroStore(p.view().heroId, { storage: s }).load()!;
    expect(stored.ledger.rolledKeys).toEqual([`cy:${info.run}:p1:e1`]);
    expect([stored.level, stored.xp]).toEqual([2, 15.5]);
    live.rolledKeys.push('late');
    p.attachWorld(null);                                 // the last snapshot is taken before detaching
    live.rolledKeys.push('after');
    p.flushNow('pagehide');
    expect(createHeroStore(p.view().heroId, { storage: s }).load()!.ledger.rolledKeys).toEqual([`cy:${info.run}:p1:e1`, 'late']);
  });
});

describe('ProfileService: health and reconcile on load', () => {
  it('readOnly when a newer build owns both hero slots', () => {
    const s = new FaultyStorage();
    const p = service(s);
    const id = p.load().heroId;
    p.savePoint('transition');
    const future = JSON.stringify({ ...newHeroDoc(id, 1, 0) });
    s.setItem(`hc.hero.${id}.a`, encodeSlot(50, 9, future));
    s.setItem(`hc.hero.${id}.b`, encodeSlot(51, 9, future));
    const p2 = service(s);
    p2.load();
    expect(p2.saveHealth).toBe('readOnly');
    p2.lootSink().tryTakeItem(drop());
    const n = s.log.length;
    expect(p2.savePoint('transition')).toBe(false);
    expect(p2.view().saveHealth).toBe('readOnly');
    // Read only refuses EVERY document (Inc 2 QA Q5): the account (its hero summary) is not rewritten from the stand-in.
    expect(s.log.slice(n).filter((o) => o.op !== 'get')).toEqual([]);
    // A refused action names the newer build (final verify P2), not "storage is full" or "saving is failing".
    expect(p2.actions.favourite(p2.view().equipped.weapon!.uid, true)).toEqual({ ok: false, reason: READ_ONLY_NEWER_TEXT });
    expect(p2.actions.salvage([p2.view().bag.find(Boolean)!.uid])).toEqual({ ok: false, reason: READ_ONLY_NEWER_TEXT });
    expect(p2.actions.enhance(p2.view().equipped.weapon!.uid)).toEqual({ ok: false, reason: READ_ONLY_NEWER_TEXT });
    expect(p2.view().readOnlyCause).toBe('newerBuild');
    expect(s.log.slice(n).filter((o) => o.op !== 'get')).toEqual([]);
  });

  it('a salvaged uid still in the stored hero is removed on load (salvage account write ok, hero write lost)', () => {
    const s = new FaultyStorage();
    const p = service(s);
    p.load();
    p.lootSink().tryTakeItem(drop('magic'));
    p.savePoint('transition');
    const uid = p.view().bag[0]!.uid;
    s.plan = { failKeys: /^hc\.hero/ };
    expect(p.actions.salvage([uid])).toEqual({ ok: true });
    expect(p.saveHealth).toBe('failing');
    s.plan = {};
    const p2 = service(s);
    const r = p2.load();
    expect(r.reconciled.removed).toBe(1);
    expect(p2.view().bag.every((c) => c === null)).toBe(true);
    expect(p2.view().wallet.ash).toBe(p.view().wallet.ash);
  });
});
