/**
 * Fifteen hand-written named ItemInstances, one per NamedItemDef (14 Legendaries + the Mythic; SPEC §3.7, ITEM_DESIGN §8)
 * — the Inc 3 day-2 fixture (M2_PLAN §1.3, §4.6). Seeded by the lead at the Inc 3 W0 delta; OWNER AFTER W0: the A-lead
 * (`tests/fixtures/items/**`). A separate file so `sample.ts` (12) and `sampleInc2.ts` (11) never move.
 *
 * For A1–A3 (each power's `install` gets these `powerRolls`; `powerInstallCtx(w, hero, item)`), E (Legendary / Mythic
 * tooltips: power text with rolled values and ranges, every cooldown, lore; the reveal banner "<name> · Legendary ·
 * <base>"), D (crests, beams and labels by `namedId`) and C (persistence of named items, `namedFound`) before named items
 * drop. Values were produced ONCE by the real `rollItem` (pool 'inc3', the named def, item level = max(minArea, 4) + 2,
 * an elite drop at that area's Descent and floor) and frozen here, so they are legal by construction (tests/loot-inc3-w0-stubs.test.ts checks
 * families, tiers, ranges, power rolls and sockets against the content) and never move when the roller changes.
 *
 * Items are stored REVEALED (`veiled: false`: a bag never holds a veiled item — pickup reveals it, SPEC §4.2 step 5);
 * `veiledNamedItem(name)` gives the ground form (veiled, unseen) for beams, labels and the reveal ceremony.
 * Fixtures, not content: nothing in src reads this file. `SAMPLE_NAMED` is deep-frozen; `sampleNamedItem(name)` copies.
 */
import type { AffixRoll, ItemInstance, Rarity } from '../../../src/sim/items/types';

/** Fixed `acquired.at` (2026-12-10 12:00 UTC) so snapshots never depend on the clock. */
export const SAMPLE_NAMED_AT = Date.UTC(2026, 11, 10, 12, 0, 0);

interface Spec {
  uid: string; namedId: string; baseId: string; rarity: Extract<Rarity, 'legendary' | 'mythic'>; itemLevel: number; requiredLevel: number;
  sockets: number; powerRolls: Record<string, number>; affixes: AffixRoll[];
  areaLevel: number; heroLevel: number; playSec: number; descent: number;
}

function item(s: Spec): ItemInstance {
  const marks = s.rarity === 'legendary' ? 2 : 0;
  return {
    uid: s.uid, defVersion: 1, baseId: s.baseId, baseTier: 1, namedId: s.namedId, rarity: s.rarity,
    itemLevel: s.itemLevel, requiredLevel: s.requiredLevel, affixes: s.affixes, powerRolls: s.powerRolls,
    sockets: { max: s.sockets, glyphs: new Array<null>(s.sockets).fill(null), bored: false },
    enhance: 0, marks: { left: marks, max: marks }, condition: 'sound', veiled: false,
    acquired: { at: SAMPLE_NAMED_AT, playSec: s.playSec, source: 'elite', areaId: 'ossuary', areaLevel: s.areaLevel, heroLevel: s.heroLevel, descent: s.descent, floor: s.areaLevel - 3 * (s.descent - 1) - 1 },
    flags: { favourite: false, junk: false, seen: true },
  };
}

const ITEMS = {
  stormSworn: item({ uid: 'snamed00000001', namedId: 'storm_sworn', baseId: 'maul', rarity: 'legendary', itemLevel: 9, requiredLevel: 6,
    sockets: 0, powerRolls: { thunder: 124 }, areaLevel: 7, heroLevel: 8, playSec: 3000, descent: 2,
    affixes: [{ family: 'of_the_breaker', tier: 5, value: 6 }, { family: 'smouldering', tier: 5, value: 2 }] }),
  sanguinePact: item({ uid: 'snamed00000002', namedId: 'sanguine_pact', baseId: 'signet', rarity: 'legendary', itemLevel: 7, requiredLevel: 4,
    sockets: 0, powerRolls: { cost: 0.53, more: 31 }, areaLevel: 5, heroLevel: 6, playSec: 3300, descent: 2,
    affixes: [{ family: 'of_renewal', tier: 5, value: 0.5 }, { family: 'of_turning_hours', tier: 5, value: 4 }] }),
  lastBastion: item({ uid: 'snamed00000003', namedId: 'last_bastion', baseId: 'pavise', rarity: 'legendary', itemLevel: 6, requiredLevel: 3,
    sockets: 0, powerRolls: { cooldown: 36 }, areaLevel: 4, heroLevel: 5, playSec: 3600, descent: 1,
    affixes: [{ family: 'unbowed', tier: 5, value: 7 }, { family: 'of_the_undying', tier: 5, value: 4 }] }),
  kingsBetrayal: item({ uid: 'snamed00000004', namedId: 'kings_betrayal', baseId: 'arming_sword', rarity: 'legendary', itemLevel: 11, requiredLevel: 8,
    sockets: 0, powerRolls: { more: 48 }, areaLevel: 9, heroLevel: 10, playSec: 3900, descent: 3,
    affixes: [{ family: 'of_the_reaper', tier: 5, value: 2 }, { family: 'executioners', tier: 5, value: 12 }] }),
  listeningHeart: item({ uid: 'snamed00000005', namedId: 'listening_heart', baseId: 'locket', rarity: 'legendary', itemLevel: 14, requiredLevel: 11,
    sockets: 1, powerRolls: { convert: 36 }, areaLevel: 12, heroLevel: 13, playSec: 4200, descent: 4,
    affixes: [{ family: 'of_fervour', tier: 4, value: 7 }, { family: 'thundering', tier: 5, value: 9 }] }),
  lastVespers: item({ uid: 'snamed00000006', namedId: 'last_vespers', baseId: 'maul', rarity: 'legendary', itemLevel: 13, requiredLevel: 10,
    sockets: 0, powerRolls: { more: 31 }, areaLevel: 11, heroLevel: 12, playSec: 4500, descent: 4,
    affixes: [{ family: 'glacial', tier: 4, value: 19 }, { family: 'of_slaughter', tier: 5, value: 0.06 }] }),
  ninefoldHunger: item({ uid: 'snamed00000007', namedId: 'ninefold_hunger', baseId: 'great_axe', rarity: 'legendary', itemLevel: 8, requiredLevel: 5,
    sockets: 0, powerRolls: { burst: 1.26 }, areaLevel: 6, heroLevel: 7, playSec: 4800, descent: 2,
    affixes: [{ family: 'of_unmaking', tier: 5, value: 2 }, { family: 'venomous', tier: 5, value: 4 }] }),
  faultline: item({ uid: 'snamed00000008', namedId: 'faultline', baseId: 'greatsword', rarity: 'legendary', itemLevel: 17, requiredLevel: 14,
    sockets: 0, powerRolls: { rift: 28 }, areaLevel: 15, heroLevel: 16, playSec: 5100, descent: 5,
    affixes: [{ family: 'whetted', tier: 5, value: 9 }, { family: 'abyssal', tier: 5, value: 11 }] }),
  ceaselessGale: item({ uid: 'snamed00000009', namedId: 'ceaseless_gale', baseId: 'studded_jack', rarity: 'legendary', itemLevel: 10, requiredLevel: 7,
    sockets: 0, powerRolls: {}, areaLevel: 8, heroLevel: 9, playSec: 5400, descent: 3,
    affixes: [{ family: 'thorned', tier: 5, value: 2 }, { family: 'of_purity', tier: 5, value: 6 }] }),
  pyrePenitent: item({ uid: 'snamed00000010', namedId: 'pyre_penitent', baseId: 'gauntlets', rarity: 'legendary', itemLevel: 7, requiredLevel: 4,
    sockets: 0, powerRolls: { burn: 29 }, areaLevel: 5, heroLevel: 6, playSec: 5700, descent: 2,
    affixes: [{ family: 'of_the_breaker', tier: 5, value: 7 }, { family: 'of_the_flurry', tier: 5, value: 4 }] }),
  ironSaint: item({ uid: 'snamed00000011', namedId: 'iron_saint', baseId: 'greathelm', rarity: 'legendary', itemLevel: 15, requiredLevel: 12,
    sockets: 0, powerRolls: { recover: 1 }, areaLevel: 13, heroLevel: 14, playSec: 6000, descent: 4,
    affixes: [{ family: 'of_the_keen_eye', tier: 4, value: 1.8 }, { family: 'of_fervour', tier: 4, value: 8 }] }),
  gravewalkersTreads: item({ uid: 'snamed00000012', namedId: 'gravewalkers_treads', baseId: 'soft_treads', rarity: 'legendary', itemLevel: 6, requiredLevel: 3,
    sockets: 0, powerRolls: { more: 64 }, areaLevel: 4, heroLevel: 5, playSec: 6300, descent: 1,
    affixes: [{ family: 'of_purity', tier: 5, value: 6 }, { family: 'of_the_veil', tier: 5, value: 8 }] }),
  drownedMonarch: item({ uid: 'snamed00000013', namedId: 'drowned_monarch', baseId: 'girdle', rarity: 'legendary', itemLevel: 13, requiredLevel: 10,
    sockets: 0, powerRolls: { barrier: 33 }, areaLevel: 11, heroLevel: 12, playSec: 6600, descent: 4,
    affixes: [{ family: 'of_cinderward', tier: 5, value: 8 }, { family: 'hale', tier: 5, value: 11 }] }),
  penitentsCoil: item({ uid: 'snamed00000014', namedId: 'penitents_coil', baseId: 'band', rarity: 'legendary', itemLevel: 6, requiredLevel: 3,
    sockets: 0, powerRolls: { reduction: 45 }, areaLevel: 4, heroLevel: 5, playSec: 6900, descent: 1,
    affixes: [{ family: 'rimebound', tier: 5, value: 2 }, { family: 'of_litanies', tier: 5, value: 6 }] }),
  lastMartyr: item({ uid: 'snamed00000015', namedId: 'last_martyr', baseId: 'scrap_plate', rarity: 'mythic', itemLevel: 18, requiredLevel: 15,
    sockets: 1, powerRolls: { lastRite: 117 }, areaLevel: 16, heroLevel: 17, playSec: 7200, descent: 5,
    affixes: [{ family: 'hale', tier: 4, value: 21 }, { family: 'iron_bound', tier: 4, value: 53 }, { family: 'of_the_undying', tier: 4, value: 5 }, { family: 'unbowed', tier: 4, value: 10 }] }),
} satisfies Record<string, ItemInstance>;

export type SampleNamedName = keyof typeof ITEMS;

/** The names in NAMED order (content/items/named.ts). */
export const SAMPLE_NAMED_NAMES = Object.keys(ITEMS) as SampleNamedName[];

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v as object)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
}

/** Deep-frozen originals. */
export const SAMPLE_NAMED: { readonly [K in SampleNamedName]: Readonly<ItemInstance> } = deepFreeze(ITEMS);

/** A fresh mutable copy of one sample (revealed, as in the bag). */
export function sampleNamedItem(name: SampleNamedName): ItemInstance {
  return JSON.parse(JSON.stringify(SAMPLE_NAMED[name])) as ItemInstance;
}

/** The same item as it lies on the ground before pickup: veiled and unseen (SPEC §4.2 step 4, §7.6). */
export function veiledNamedItem(name: SampleNamedName): ItemInstance {
  const i = sampleNamedItem(name);
  i.veiled = true;
  i.flags.seen = false;
  return i;
}

/** Fresh copies of all fifteen. */
export function sampleNamedItems(): ItemInstance[] {
  return SAMPLE_NAMED_NAMES.map(sampleNamedItem);
}
