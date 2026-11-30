/**
 * Worst-case M2 documents built from REAL rolled items (SPEC §8.1), shared by tests/persist-size.test.ts and
 * tests/persist-quota.test.ts. Owner: stream C (tests/fixtures/saves/inc1). Not a frozen fixture: it follows
 * the content, so a content change that grows items shows up in the size tests at once.
 */
import { Rng } from '../../../../src/core/rng';
import { newAccountDoc, newHeroDoc } from '../../../../src/meta/profile';
import type { AccountDoc, ExpeditionStats, HeroDoc, RunDoc } from '../../../../src/meta/types';
import { BAG_SIZE, RECOVERED_MAX, REMOVED_UIDS_MAX, ROLLED_KEYS_MAX, RUN_GROUND_MAX } from '../../../../src/meta/types';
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

/**
 * Inc 2: the worst-case RunDoc (SPEC §8.1 "30 K (40 ground items)"): RUN_GROUND_MAX ground items of the largest roll, a
 * 20-room floor with every room visited, cleared, chest and font lists full, the kill lists of 11 uncleared rooms and the
 * current one at the encounter maximum (12 plan spawns each), a phase carry, and every statistic at a wide value.
 */
export function worstRunDoc(): RunDoc {
  const big = largestItem();
  const ids = Array.from({ length: 20 }, (_, i) => i);
  const spawns = Array.from({ length: 12 }, (_, i) => i);
  const carry = { lifeFrac: 0.123456789, rage: 99.87654321, potions: 5, potionFill: 0.987654321, dodgeCharges: 3, dodgeRecharge: 0.87654321, slotCooldowns: [11.123456789, 12.123456789, 13.123456789] as [number, number, number], powerCooldowns: { power_one: 9.87654321, power_two: 8.7654321 } };
  const stats = (): ExpeditionStats => ({
    kills: 99_999, elites: 9_999, roomsCleared: 99_999, encountersCleared: 99_999, floorsCleared: 999, secretsFound: 999, chestsOpened: 9_999,
    deaths: 999, damageDealt: 99_999_999.123456, damageTaken: 9_999_999.123456,
    itemsByRarity: { common: 99_999, magic: 99_999, rare: 9_999, legendary: 999, set: 0, mythic: 9 },
    ash: 999_999, embers: 99_999, tears: 999, xp: 9_999_999.123456, levels: 19, bestFindUid: 'zzzzzzzzzzzzzz', floorSec: [1234.123456789, 2345.123456789, 3456.123456789],
  });
  return {
    dungeonId: 'ossuary', genVersion: 99, contentHash: 'ffffffffffffffff', encounterVersion: 99, presentation: 'floor',
    runSeed: 0xffffffff, run: 99_999, descent: 5, floor: 3, areaLevels: [14, 15, 16],
    rooms: {
      cleared: ids, visited: ids, chestsOpened: [0, 1, 2, 3, 4, 5], fontsUsed: ids, secretRevealed: true,
      killed: ids.slice(1, 12).map((roomId) => ({ roomId, spawns })), visits: ids.map(() => 99),
    },
    current: { roomId: 19, fromDoor: 31, arrival: 'door', visit: 99, killedSpawns: spawns, bossPhase: 2, phaseCarry: { ...carry } },
    ground: Array.from({ length: RUN_GROUND_MAX }, (_, i) => ({ item: { ...big, uid: `g${String(i).padStart(13, '0')}` }, x: 81.123456789 + i, y: 63.123456789, roomId: i % 20 })),
    carry, stats: stats(), floorStats: stats(), playSec: 987_654.321, startedAt: 1_800_000_000_000,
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
