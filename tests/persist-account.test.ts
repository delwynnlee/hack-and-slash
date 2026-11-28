/**
 * The account store `hc.account` (SPEC §8.1, §8.2; M2_PLAN §2.8 C persist-account): round trip, field-by-field
 * repair (wallet whole and ≥ 0, removedUids ring ≤ 64, active hero must be listed, journal maps, banking marks),
 * the dev namespace.
 */
import { describe, expect, it } from 'vitest';
import { newAccountDoc, newHeroDoc, withHero } from '../src/meta/profile';
import { REMOVED_UIDS_MAX } from '../src/meta/types';
import { accountKey, createAccountStore, sanitizeAccountDoc } from '../src/persist/account';
import { MemoryStorage } from '../src/persist/storage';

describe('account store', () => {
  it('round-trips and uses hc.account / hc.dev.account', () => {
    const storage = new MemoryStorage();
    const a = { ...withHero(newAccountDoc(), newHeroDoc('h1', 1, 0)), wallet: { ash: 12, embers: 3, tears: 0 }, banked: { h1: 4 } };
    expect(createAccountStore({ storage }).load()).toBeNull();
    expect(createAccountStore({ storage }).save(a)).toBe(true);
    expect(createAccountStore({ storage }).load()).toEqual(a);
    expect(accountKey()).toBe('hc.account');
    expect(accountKey('hc.dev.')).toBe('hc.dev.account');
    createAccountStore({ storage, prefix: 'hc.dev.' }).save(newAccountDoc());
    expect(storage.getItem('hc.dev.account.a')).not.toBeNull();
  });

  it('repairs a damaged document', () => {
    const raw = {
      heroes: [{ id: 'h1', classId: 'revenant', level: 4 }, { id: 'h1', level: 9 }, { id: '' }, { id: 'h2', classId: 'wizard', level: 'x' }],
      activeHero: 'ghost', wallet: { ash: -4, embers: 2.9, tears: 'lots', gold: 9 }, glyphs: { vael: 2, morrah: 0 },
      forgeRng: -1, journal: { bases: { a: 1, b: true }, verses: { v: 'tablet', w: 'nope' }, bosses: { vigil: { kills: 2, firstAtSec: 900, bestSec: 80 } } },
      removedUids: [...Array.from({ length: REMOVED_UIDS_MAX + 5 }, (_, i) => `u${i}`), 7], stashTabs: 99,
      records: { courtyardRuns: 3, fastestExpeditionSec: -2 }, banked: { h1: 3.5, h2: -1 },
    };
    const a = sanitizeAccountDoc(raw)!;
    expect(a.heroes).toEqual([{ id: 'h1', classId: 'revenant', level: 4 }, { id: 'h2', classId: 'revenant', level: 1 }]);
    expect(a.activeHero).toBe('h1');
    expect(a.wallet).toEqual({ ash: 0, embers: 2, tears: 0 });
    expect(a.glyphs).toEqual({ vael: 2 });
    expect(a.forgeRng).toBe(0);
    expect(a.journal.bases).toEqual({ a: 1, b: 1 });
    expect(a.journal.verses).toEqual({ v: 'tablet' });
    expect(a.journal.bosses).toEqual({ vigil: { kills: 2, firstAtSec: 900, bestSec: 80 } });
    expect(a.removedUids).toHaveLength(REMOVED_UIDS_MAX);
    expect(a.removedUids.at(-1)).toBe(`u${REMOVED_UIDS_MAX + 4}`);
    expect(a.stashTabs).toBe(7);
    expect(a.records).toEqual({ courtyardRuns: 3, expeditions: 0, fastestExpeditionSec: null, deepestDescent: 0 });
    expect(a.banked).toEqual({ h1: 3 });
    expect(sanitizeAccountDoc(null)).toBeNull();
    expect(sanitizeAccountDoc([])).toBeNull();
  });

  it('a fresh account repairs to itself', () => {
    const a = newAccountDoc();
    expect(sanitizeAccountDoc(JSON.parse(JSON.stringify(a)))).toEqual(a);
  });
});
