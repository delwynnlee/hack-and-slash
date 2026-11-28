/**
 * The hero store `hc.hero.<heroId>` (SPEC §8.1–8.3; M2_PLAN §2.8 C persist-hero): round trip through A/B slots,
 * field-by-field repair (bag padded / trimmed with overflow to recovered, unknown slots dropped, numbers clamped,
 * the ledger rebuilt), unknown content preserved raw, a foreign heroId rejected, the dev namespace, and the
 * persist constants pinned to their content sources.
 */
import { describe, expect, it } from 'vitest';
import { HERO_LEVEL_CAP, HERO_PRIMARY, HERO_SLOTS } from '../src/content/classes/revenant';
import { newHeroDoc } from '../src/meta/profile';
import type { HeroDoc } from '../src/meta/types';
import { BAG_SIZE, HERO_LEVEL_MAX, RECOVERED_MAX, ROLLED_KEYS_MAX } from '../src/meta/types';
import { DEFAULT_LOADOUT, createHeroStore, heroKey, sanitizeHeroDoc, sanitizeLedger } from '../src/persist/hero';
import { sanitizeItem } from '../src/persist/items';
import { encodeSlot } from '../src/persist/saveCodec';
import { MemoryStorage } from '../src/persist/storage';
import { sampleItem } from './fixtures/items/sample';

const doc = (): HeroDoc => {
  const h = newHeroDoc('h1', 77, 1000);
  const bag = h.bag.slice();
  bag[0] = sampleItem('magicRing');
  bag[5] = sampleItem('rareHelm');
  return { ...h, level: 6, xp: 12.5, playSec: 840, bag, equipped: { ...h.equipped, helm: sampleItem('maxSocketHelm') } };
};

describe('hero store', () => {
  it('round-trips a HeroDoc through the A/B slots', () => {
    const storage = new MemoryStorage();
    const store = createHeroStore('h1', { storage });
    const d = doc();
    expect(store.load()).toBeNull();
    expect(store.save(d)).toBe(true);
    expect(storage.getItem('hc.hero.h1.a')).not.toBeNull();
    const fresh = createHeroStore('h1', { storage });
    expect(fresh.load()).toEqual(d);
    expect(fresh.lastLoad.source).toBe('newest');
    d.xp = 20;
    expect(store.save(d)).toBe(true);
    expect(storage.getItem('hc.hero.h1.b')).not.toBeNull();
    expect(createHeroStore('h1', { storage }).load()?.xp).toBe(20);
  });

  it('keys: owner hc.hero.<id>, debug saves hc.dev.hero.<id>', () => {
    expect(heroKey('abc')).toBe('hc.hero.abc');
    expect(heroKey('abc', 'hc.dev.')).toBe('hc.dev.hero.abc');
    const storage = new MemoryStorage();
    createHeroStore('abc', { storage, prefix: 'hc.dev.' }).save(newHeroDoc('abc', 1, 0));
    expect(storage.getItem('hc.dev.hero.abc.a')).not.toBeNull();
    expect(storage.getItem('hc.hero.abc.a')).toBeNull();
  });

  it('rejects a document of another hero (and falls back to the other slot)', () => {
    const storage = new MemoryStorage();
    createHeroStore('h1', { storage }).save(doc());
    storage.setItem('hc.hero.h1.b', encodeSlot(9, 1, JSON.stringify({ ...doc(), heroId: 'intruder' })));
    const s = createHeroStore('h1', { storage });
    expect(s.load()?.heroId).toBe('h1');
    expect(s.lastLoad.source).toBe('fallback');
    expect(sanitizeHeroDoc(42)).toBeNull();
    expect(sanitizeHeroDoc({ heroId: '' })).toBeNull();
  });

  it('repairs: bag size, overflow to recovered, unknown slots, clamps, bad items dropped and counted', () => {
    const d = doc() as unknown as Record<string, unknown>;
    const items = Array.from({ length: BAG_SIZE + 3 }, (_, i) => ({ ...sampleItem('junkBoots'), uid: `b${i}` }));
    const raw = {
      ...d, level: 99, xp: -5, playSec: 'x', bag: [...items, { nope: true }], recovered: Array.from({ length: RECOVERED_MAX }, (_, i) => ({ ...sampleItem('starter'), uid: `r${i}` })),
      equipped: { ...(d.equipped as object), tail: sampleItem('magicRing'), boots: 'garbage' }, progress: null, firsts: { magic: { sec: 5, mode: 'courtyard' }, bogus: 1 },
      unbanked: [{ seq: 2, currency: { ash: 3.7, embers: -1 }, glyphs: {} }, { seq: 0 }, 'x'],
    };
    const dropped = { items: 0 };
    const h = sanitizeHeroDoc(raw, 'h1', dropped)!;
    expect(h.bag).toHaveLength(BAG_SIZE);
    expect(h.bag[BAG_SIZE - 1]?.uid).toBe(`b${BAG_SIZE - 1}`);
    expect(h.recovered).toHaveLength(RECOVERED_MAX);
    expect(h.level).toBe(HERO_LEVEL_MAX);
    expect(h.xp).toBe(0);
    expect(h.playSec).toBe(0);
    expect(Object.keys(h.equipped).sort()).toEqual(['helm', 'weapon']);
    expect(h.progress).toEqual({ descentsUnlocked: 1, vigilKills: [], floorsCleared: 0, runs: 0, deaths: 0 });
    expect(h.firsts).toEqual({ magic: { sec: 5, mode: 'courtyard' } });
    expect(h.unbanked).toEqual([{ seq: 2, currency: { ash: 3 }, glyphs: {} }]);
    expect(dropped.items).toBe(2);   // the { nope } cell and the 'garbage' boots
  });

  it('keeps unknown content raw ("Unrecognised relic"), and a newer build\'s extra fields', () => {
    const relic = { ...sampleItem('rareHelm'), baseId: 'from_a_later_build', affixes: [{ family: 'of_tomorrow', tier: 3, value: 7, extra: 1 }], futureField: { a: 1 } };
    const it = sanitizeItem(relic)!;
    expect(it.baseId).toBe('from_a_later_build');
    expect(it.affixes[0]).toMatchObject({ family: 'of_tomorrow', tier: 3, value: 7, extra: 1 });
    expect((it as unknown as { futureField: unknown }).futureField).toEqual({ a: 1 });
    expect(sanitizeItem({ uid: 'x' })).toBeNull();
    expect(sanitizeItem({ ...sampleItem('starter'), rarity: 'cosmic', flags: null })).toMatchObject({ rarity: 'common', flags: { favourite: false, junk: false, seen: true } });
  });

  it('repairs the ledger; rolledKeys keep the newest 512', () => {
    const l = sanitizeLedger(undefined, 'h9');
    expect(l).toMatchObject({ run: 0, attempt: 0, rolledKeys: [], anchors: { interestingRare: false }, anchorFired: { rare: false, legendary: false } });
    expect(l.rareAnchorAtSec).toBeGreaterThan(1e8);
    const keys = Array.from({ length: ROLLED_KEYS_MAX + 4 }, (_, i) => `k${i}`);
    expect(sanitizeLedger({ ...newHeroDoc('h9', 1, 0).ledger, rolledKeys: [...keys, 5] }, 'h9').rolledKeys[0]).toBe('k4');
    const good = newHeroDoc('h9', 1, 0).ledger;
    expect(sanitizeLedger(JSON.parse(JSON.stringify(good)), 'h9')).toEqual(good);
  });

  it('persist constants equal their content sources', () => {
    expect(HERO_LEVEL_MAX).toBe(HERO_LEVEL_CAP);
    expect(DEFAULT_LOADOUT).toEqual({ primary: HERO_PRIMARY, slots: [...HERO_SLOTS] });
    expect(newHeroDoc('x', 1, 0).loadout).toEqual({ primary: HERO_PRIMARY, slots: [...HERO_SLOTS] });
  });
});
