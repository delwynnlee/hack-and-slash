/**
 * Worst-case M2 documents built from REAL rolled items (SPEC §8.1), shared by tests/persist-size.test.ts and
 * tests/persist-quota.test.ts. Owner: stream C (tests/fixtures/saves/inc1). Not a frozen fixture: it follows
 * the content, so a content change that grows items shows up in the size tests at once.
 */
import { Rng } from '../../../../src/core/rng';
import { newAccountDoc, newHeroDoc } from '../../../../src/meta/profile';
import type { AccountDoc, HeroDoc } from '../../../../src/meta/types';
import { BAG_SIZE, RECOVERED_MAX, REMOVED_UIDS_MAX, ROLLED_KEYS_MAX } from '../../../../src/meta/types';
import { allAffixes, allBases } from '../../../../src/sim/items/catalog';
import { EQUIP_SLOTS } from '../../../../src/sim/items/equip';
import { rollItem } from '../../../../src/sim/items/roll';
import type { EquipSlot, ItemInstance } from '../../../../src/sim/items/types';

/** The largest rolled item over every base, rarity Common…Rare, 20 seeds (uids and stamps at full width). */
export function largestItem(): ItemInstance {
  let best: ItemInstance | null = null;
  let bestLen = 0;
  for (const b of allBases()) for (const rarity of ['common', 'magic', 'rare'] as const) for (let s = 1; s <= 20; s++) {
    const it = rollItem(new Rng(s), {
      uid: 'zzzzzzzzzzzzzz', rarity, itemLevel: 19, source: 'elite', areaId: 'ossuary', areaLevel: 16, heroLevel: 20,
      playSec: 123456.789, descent: 5, floor: 3, baseId: b.id, pool: 'inc4',
    });
    it.acquired.at = 1_800_000_000_000;
    const len = JSON.stringify(it).length;
    if (len > bestLen) { best = it; bestLen = len; }
  }
  return best as ItemInstance;
}

export function worstHero(): HeroDoc {
  const big = largestItem();
  const h = newHeroDoc('hzzzzzzzzzz', 0xffffffff, 1_800_000_000_000);
  const equipped: Partial<Record<EquipSlot, ItemInstance>> = {};
  EQUIP_SLOTS.forEach((s, i) => { equipped[s] = { ...big, uid: `e${String(i).padStart(13, '0')}` }; });
  const bag = Array.from({ length: BAG_SIZE }, (_, i) => ({ ...big, uid: `b${String(i).padStart(13, '0')}` }));
  const recovered = Array.from({ length: RECOVERED_MAX }, (_, i) => ({ ...big, uid: `r${String(i).padStart(13, '0')}` }));
  const rolledKeys = Array.from({ length: ROLLED_KEYS_MAX }, (_, i) => `o:99999:d5:f3:r${i % 13}:s${i}`);
  return {
    ...h, level: 20, xp: 0, playSec: 987654.321, equipped, bag, recovered,
    ledger: { ...h.ledger, run: 99999, attempt: 99, rollsSinceLegendary: 299, legendaries: 99, mythics: 9, pityForced: 9, rolledKeys, vigilFirstKills: [1, 2, 3, 4, 5], namedFound: Array.from({ length: 15 }, (_, i) => `named_item_number_${i}`) },
    progress: { descentsUnlocked: 5, vigilKills: [99, 99, 99, 99, 99], floorsCleared: 9999, runs: 9999, deaths: 999 },
    firsts: { magic: { sec: 1.5, mode: 'courtyard' }, rare: { sec: 900.25, mode: 'courtyard' }, interestingRare: { sec: 1500.5, mode: 'ossuary' }, legendary: { sec: 3600.75, mode: 'ossuary' } },
    unbanked: [{ seq: 99999, currency: { ash: 9999, embers: 999, tears: 99 }, glyphs: { vael: 9, morrah: 9, kindre: 9, haemra: 9, anvar: 9 } }],
  };
}

export function worstAccount(): AccountDoc {
  const a = newAccountDoc();
  const bases: Record<string, 1> = {};
  for (const b of allBases()) bases[b.id] = 1;
  const affixBest: Record<string, number> = {};
  for (const f of allAffixes()) affixBest[f.id] = 123.45;
  return {
    ...a,
    heroes: [{ id: 'hzzzzzzzzzz', classId: 'revenant', level: 20 }], activeHero: 'hzzzzzzzzzz',
    wallet: { ash: 999_999, embers: 99_999, tears: 9_999 }, glyphs: { vael: 99, morrah: 99, kindre: 99, haemra: 99, anvar: 99 },
    journal: {
      bases, affixBest, glyphs: { vael: 1, morrah: 1, kindre: 1, haemra: 1, anvar: 1 },
      verses: { cinders: 'tablet', anvil: 'experiment', vein: 'tablet', unbroken: 'tablet' },
      named: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`named_item_number_${i}`, 99])),
      bestiary: Object.fromEntries(['husk', 'ash_cultist', 'bone_caller', 'gorehound', 'grave_knight', 'bone_thrall', 'training_dummy', 'ashen_vigil'].map((k) => [k, 99_999])),
      bosses: { ashen_vigil: { kills: 999, firstAtSec: 99_999.5, bestSec: 99.5 } },
    },
    removedUids: Array.from({ length: REMOVED_UIDS_MAX }, (_, i) => `u${String(i).padStart(13, '0')}`),
    stashTabs: 7,
    records: { courtyardRuns: 99_999, expeditions: 99_999, fastestExpeditionSec: 999.5, deepestDescent: 5 },
    banked: { hzzzzzzzzzz: 99_999 },
  };
}
