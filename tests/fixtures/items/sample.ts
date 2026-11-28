/**
 * Twelve hand-written ItemInstances (M2_PLAN §1.3, §2.6): the day-2 fixture D (LootLayer labels, icons), E
 * (inventory, tooltip, toasts in ui-preview.html) and C (meta ops, ProfileView) build against until A's real
 * `rollItem` lands. Seeded by the lead at W0; OWNER AFTER W0: stream A (`tests/fixtures/items/**`).
 *
 * Coverage: every M2 rarity (Common, Magic, Rare, Legendary, Mythic; 'set' is reserved), two rings, three
 * two-handers, a shield (two-hander / off-hand rules), a veiled Legendary (ground-loot case: pickup reveals, so a
 * bag never holds a veiled item), a max-socket Common (never hidden by the loot filter, SPEC §4.11), a junk item,
 * a favourite, unseen items, items above a Lv 6 hero's level, and a socketed Rare.
 *
 * Values follow SPEC §3.3–3.4 (display units; Magic values already × 1.3; marks Magic 6 / Rare 3 / Legendary 2;
 * required level max(1, ilvl − 3); Rare sockets 0…max − 2). `baseId`, `family`, `namedId` and `powerRolls` keys
 * are the real content ids of `src/content/items/{bases,affixes,named}.ts` (aligned by stream A, Inc 1 day 2;
 * families that lower a stat — of the Restless, Shriven — store negative values, so display = effect), and
 * tests/item-fixtures.test.ts checks every item against the roll rules (families, tiers, ranges, sockets). They
 * are fixtures, not content: nothing in src reads this file.
 *
 * Use `sampleItems()` / `sampleItem(name)` for fresh copies (tests may mutate them); `SAMPLE` is deep-frozen.
 */
import type { AffixRoll, AreaId, DropSourceKind, ItemInstance, Rarity } from '../../../src/sim/items/types';

/** Fixed `acquired.at` (2026-11-28 12:00 UTC) so snapshots never depend on the clock. */
export const SAMPLE_AT = Date.UTC(2026, 10, 28, 12, 0, 0);

interface Spec {
  uid: string; baseId: string; rarity: Rarity; itemLevel: number; affixes?: AffixRoll[];
  sockets?: number; namedId?: string; powerRolls?: Record<string, number>; veiled?: boolean;
  source: DropSourceKind; areaId: AreaId; areaLevel: number; heroLevel: number; playSec: number;
  descent?: number; floor?: number;
  favourite?: boolean; junk?: boolean; seen?: boolean;
}

const MARKS: Record<Rarity, number> = { common: 0, magic: 6, rare: 3, legendary: 2, set: 0, mythic: 0 };

function item(s: Spec): ItemInstance {
  const sockets = s.sockets ?? 0;
  const acquired: ItemInstance['acquired'] = { at: SAMPLE_AT, playSec: s.playSec, source: s.source, areaId: s.areaId, areaLevel: s.areaLevel, heroLevel: s.heroLevel };
  if (s.descent !== undefined) acquired.descent = s.descent;
  if (s.floor !== undefined) acquired.floor = s.floor;
  const out: ItemInstance = {
    uid: s.uid, defVersion: 1, baseId: s.baseId, baseTier: 1, rarity: s.rarity,
    itemLevel: s.itemLevel, requiredLevel: Math.max(1, s.itemLevel - 3),
    affixes: s.affixes ?? [],
    sockets: { max: sockets, glyphs: new Array<null>(sockets).fill(null), bored: false },
    enhance: 0, marks: { left: MARKS[s.rarity], max: MARKS[s.rarity] }, condition: 'sound',
    veiled: s.veiled ?? false, acquired,
    flags: { favourite: s.favourite ?? false, junk: s.junk ?? false, seen: s.seen ?? true },
  };
  if (s.namedId !== undefined) out.namedId = s.namedId;
  if (s.powerRolls !== undefined) out.powerRolls = s.powerRolls;
  return out;
}

const ITEMS = {
  /** #1 Rusted Greatsword, the starter kit (Common, two-hander, 0 sockets, source 'start'). */
  starter: item({ uid: 'sample00000001', baseId: 'greatsword', rarity: 'common', itemLevel: 1, source: 'start', areaId: 'courtyard', areaLevel: 1, heroLevel: 1, playSec: 0 }),
  /** #26 Kettle Hat with its max socket (1): a max-socket Common is never hidden by the filter. */
  maxSocketHelm: item({ uid: 'sample00000002', baseId: 'kettle_hat', rarity: 'common', itemLevel: 3, sockets: 1, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 2, playSec: 240 }),
  /** #38 Riding Boots, marked junk. */
  junkBoots: item({ uid: 'sample00000003', baseId: 'riding_boots', rarity: 'common', itemLevel: 2, junk: true, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 95 }),
  /** "Grave-forged Rusted Greatsword of Slaughter" (SPEC §7.5 example): Magic two-hander, 2 sockets. */
  magicGreatsword: item({
    uid: 'sample00000004', baseId: 'greatsword', rarity: 'magic', itemLevel: 7, sockets: 2,
    affixes: [{ family: 'grave_forged', tier: 5, value: 27 }, { family: 'of_slaughter', tier: 5, value: 0.09 }],
    source: 'elite', areaId: 'ossuary', areaLevel: 6, heroLevel: 5, playSec: 2261, descent: 2, floor: 2,
  }),
  /** #45 Iron Band of Cinderward: a Magic ring. */
  magicRing: item({ uid: 'sample00000005', baseId: 'band', rarity: 'magic', itemLevel: 4, affixes: [{ family: 'of_cinderward', tier: 5, value: 11 }], source: 'kill', areaId: 'courtyard', areaLevel: 3, heroLevel: 4, playSec: 1010 }),
  /** #30 Hale Studded Jack: a Magic chest, not yet seen (ember dot, bag badge). */
  unseenChest: item({ uid: 'sample00000006', baseId: 'studded_jack', rarity: 'magic', itemLevel: 5, sockets: 1, affixes: [{ family: 'hale', tier: 5, value: 16 }], seen: false, source: 'urn', areaId: 'courtyard', areaLevel: 4, heroLevel: 5, playSec: 1380 }),
  /** #25 Bucket Greathelm: a Rare with 4 affixes (two T4), unseen. */
  rareHelm: item({
    uid: 'sample00000007', baseId: 'greathelm', rarity: 'rare', itemLevel: 12, seen: false,
    affixes: [{ family: 'hale', tier: 4, value: 21 }, { family: 'iron_bound', tier: 4, value: 30 }, { family: 'of_the_keen_eye', tier: 5, value: 1.2 }, { family: 'of_gleaning', tier: 4, value: 11 }],
    source: 'chest', areaId: 'ossuary', areaLevel: 11, heroLevel: 6, playSec: 3305, descent: 3, floor: 1,
  }),
  /** #3 Grave Maul: a Rare two-hander with one empty socket, favourite. */
  rareMaul: item({
    uid: 'sample00000008', baseId: 'maul', rarity: 'rare', itemLevel: 9, sockets: 1, favourite: true,
    affixes: [{ family: 'whetted', tier: 5, value: 8 }, { family: 'sawtoothed', tier: 5, value: 3 }, { family: 'of_slaughter', tier: 5, value: 0.07 }, { family: 'of_the_breaker', tier: 5, value: 6 }],
    source: 'kill', areaId: 'ossuary', areaLevel: 8, heroLevel: 6, playSec: 3120, descent: 2, floor: 3,
  }),
  /** #46 Wax Signet: a Rare ring that requires Lv 13 (above a Lv 6 hero). */
  rareRingAboveLevel: item({
    uid: 'sample00000009', baseId: 'signet', rarity: 'rare', itemLevel: 16,
    affixes: [{ family: 'dire', tier: 4, value: 8 }, { family: 'gilded', tier: 4, value: 9 }, { family: 'of_the_keen_eye', tier: 4, value: 2.1 }, { family: 'of_cinderward', tier: 4, value: 14 }],
    source: 'secret', areaId: 'ossuary', areaLevel: 15, heroLevel: 6, playSec: 3490, descent: 5, floor: 2,
  }),
  /** The Last Bastion on #21 Pavise: a revealed Legendary shield (off-hand: blocked while a two-hander is worn). */
  bastion: item({
    uid: 'sample00000010', baseId: 'pavise', namedId: 'last_bastion', rarity: 'legendary', itemLevel: 9,
    affixes: [{ family: 'hale', tier: 5, value: 14 }, { family: 'unbowed', tier: 5, value: 6 }], powerRolls: { cooldown: 34 },
    source: 'boss', areaId: 'ossuary', areaLevel: 8, heroLevel: 6, playSec: 3600, descent: 1, floor: 3,
  }),
  /** Gravewalker's Treads on #39 Soft Treads, still VEILED (a ground item: label "Veiled relic", ember beam). */
  veiledTreads: item({
    uid: 'sample00000011', baseId: 'soft_treads', namedId: 'gravewalkers_treads', rarity: 'legendary', itemLevel: 6, veiled: true, seen: false,
    affixes: [{ family: 'fleet', tier: 5, value: 4 }, { family: 'of_the_restless', tier: 5, value: -5 }], powerRolls: { more: 62 },
    source: 'kill', areaId: 'ossuary', areaLevel: 5, heroLevel: 6, playSec: 3650, descent: 1, floor: 2,
  }),
  /** Armour of the Last Martyr on #29 Scrap Plate: the Mythic (4 fixed T4 affixes, 1 socket), from Device tests (debug). */
  mythicPlate: item({
    uid: 'sample00000012', baseId: 'scrap_plate', namedId: 'last_martyr', rarity: 'mythic', itemLevel: 18, sockets: 1,
    affixes: [{ family: 'hale', tier: 4, value: 30 }, { family: 'iron_bound', tier: 4, value: 45 }, { family: 'of_the_undying', tier: 4, value: 6 }, { family: 'unbowed', tier: 4, value: 12 }],
    powerRolls: { lastRite: 105 },
    source: 'debug', areaId: 'ossuary', areaLevel: 16, heroLevel: 6, playSec: 3700, descent: 5, floor: 3,
  }),
} satisfies Record<string, ItemInstance>;

export type SampleName = keyof typeof ITEMS;

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

/** The twelve items by name (deep-frozen; copy before mutating). */
export const SAMPLE: { readonly [K in SampleName]: Readonly<ItemInstance> } = deepFreeze(ITEMS);

/** Names in a stable order (starter first). */
export const SAMPLE_NAMES = Object.keys(ITEMS) as SampleName[];

/** A fresh, mutable copy of one sample item. */
export function sampleItem(name: SampleName): ItemInstance {
  return structuredClone(ITEMS[name]) as ItemInstance;
}

/** Fresh, mutable copies of all twelve, in SAMPLE_NAMES order. */
export function sampleItems(): ItemInstance[] {
  return SAMPLE_NAMES.map(sampleItem);
}
