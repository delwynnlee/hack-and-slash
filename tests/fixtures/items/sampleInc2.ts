/**
 * Eleven hand-written Inc 2 ItemInstances (M2_PLAN §1.3: day-2 fixtures; SPEC §3.2 hand rules, §3.6 new stats, §7.5
 * tooltip notes, §7.9 Forge Enhance). Seeded by the lead at the Inc 2 W0 delta; OWNER AFTER W0: stream A
 * (`tests/fixtures/items/**`). A separate file so the Inc 1 `sample.ts` (12 items) and its counts never move.
 *
 * For E (Forge Enhance before / after, 1H + shield compare and "Unequips", haft weapons, added-damage and inert lines,
 * the +n badge), D (icons and labels of the new bases) and C (meta-forge, hand rules in meta ops) before A's Inc 2
 * consumers land:
 *  - one-hander + shield: `armingSword` (#7, Magic: added fire + attack speed) and `heater` (#20, Rare: thorns, life,
 *    block reduction and chance);
 *  - haft weapons: `huntingBow` (#14, a max-socket Common two-hander) and `ironScepter` (#18, a one-handed caster haft);
 *  - the new stats: `addedFireRing` (#45, Rare: added fire, cost reduction), `thornedChest` (#29, Magic thorns),
 *    `deepFlaskBelt` (#42, potionCharges), `crownbreakerAxe` (#2, Rare with a T4 damage-vs-elites line),
 *    `costReductionAmulet` (#43, Magic resource cost reduction + damage vs elites);
 *  - Forge: `enhanced3` (#1 Magic greatsword at +3) and `enhanced10` (#30 Rare Studded Jack at +10, the Hallowed rim).
 * Values follow SPEC §3.3–3.4 (display units; Magic values already × 1.3; marks Magic 6 / Rare 3; required level
 * max(1, ilvl − 3); Rare sockets 0…max − 2) and the real content ids; tests/loot-inc2-w0-stubs.test.ts checks every
 * item against the roll rules (pool ≤ inc2, families, tiers, ranges, groups, sockets), as item-fixtures does for sample.ts.
 * Fixtures, not content: nothing in src reads this file. `SAMPLE_INC2` is deep-frozen; `sampleInc2Item(name)` copies.
 */
import type { AffixRoll, DropSourceKind, ItemInstance, Rarity } from '../../../src/sim/items/types';

/** Fixed `acquired.at` (2026-12-03 12:00 UTC) so snapshots never depend on the clock. */
export const SAMPLE_INC2_AT = Date.UTC(2026, 11, 3, 12, 0, 0);

interface Spec {
  uid: string; baseId: string; rarity: Rarity; itemLevel: number; affixes?: AffixRoll[]; sockets?: number; enhance?: number;
  source: DropSourceKind; areaLevel: number; heroLevel: number; playSec: number; descent: number; floor: number;
}

const MARKS: Record<Rarity, number> = { common: 0, magic: 6, rare: 3, legendary: 2, set: 0, mythic: 0 };

function item(s: Spec): ItemInstance {
  const sockets = s.sockets ?? 0;
  return {
    uid: s.uid, defVersion: 1, baseId: s.baseId, baseTier: 1, rarity: s.rarity,
    itemLevel: s.itemLevel, requiredLevel: Math.max(1, s.itemLevel - 3), affixes: s.affixes ?? [],
    sockets: { max: sockets, glyphs: new Array<null>(sockets).fill(null), bored: false },
    enhance: s.enhance ?? 0, marks: { left: MARKS[s.rarity], max: MARKS[s.rarity] }, condition: 'sound', veiled: false,
    acquired: { at: SAMPLE_INC2_AT, playSec: s.playSec, source: s.source, areaId: 'ossuary', areaLevel: s.areaLevel, heroLevel: s.heroLevel, descent: s.descent, floor: s.floor },
    flags: { favourite: false, junk: false, seen: true },
  };
}

const ITEMS = {
  /** #7 Arming Sword (one-hander, thrust feel), Magic: Smouldering (added fire) + of the Flurry. */
  armingSword: item({ uid: 'sinc2000000001', baseId: 'arming_sword', rarity: 'magic', itemLevel: 5, sockets: 1, source: 'kill', areaLevel: 3, heroLevel: 4, playSec: 900, descent: 1, floor: 2,
    affixes: [{ family: 'smouldering', tier: 5, value: 3 }, { family: 'of_the_flurry', tier: 5, value: 5 }] }),
  /** #20 Heater (shield; blocked by a worn two-hander), Rare: Thorned, Hale, Steadfast, of the Bulwark. */
  heater: item({ uid: 'sinc2000000002', baseId: 'heater', rarity: 'rare', itemLevel: 6, source: 'chest', areaLevel: 4, heroLevel: 5, playSec: 1200, descent: 1, floor: 3,
    affixes: [{ family: 'thorned', tier: 5, value: 4 }, { family: 'hale', tier: 5, value: 12 }, { family: 'steadfast', tier: 5, value: 5 }, { family: 'of_the_bulwark', tier: 5, value: 4 }] }),
  /** #14 Hunting Bow (two-handed "haft"), a max-socket Common. */
  huntingBow: item({ uid: 'sinc2000000003', baseId: 'bow', rarity: 'common', itemLevel: 3, sockets: 2, source: 'kill', areaLevel: 2, heroLevel: 2, playSec: 300, descent: 1, floor: 1 }),
  /** #18 Iron Scepter (one-handed caster "haft"; cast-speed drawback is inert), Magic: Blazing. */
  ironScepter: item({ uid: 'sinc2000000004', baseId: 'scepter', rarity: 'magic', itemLevel: 4, source: 'kill', areaLevel: 3, heroLevel: 3, playSec: 640, descent: 1, floor: 2,
    affixes: [{ family: 'blazing', tier: 5, value: 13 }] }),
  /** #45 Iron Band, Rare: Smouldering, Whetted, of Austerity, of Cinderward. */
  addedFireRing: item({ uid: 'sinc2000000005', baseId: 'band', rarity: 'rare', itemLevel: 8, source: 'elite', areaLevel: 6, heroLevel: 6, playSec: 1900, descent: 2, floor: 2,
    affixes: [{ family: 'smouldering', tier: 5, value: 2 }, { family: 'whetted', tier: 5, value: 8 }, { family: 'of_austerity', tier: 5, value: 3 }, { family: 'of_cinderward', tier: 5, value: 8 }] }),
  /** #29 Scrap Plate, Magic: Thorned + of the Undying. */
  thornedChest: item({ uid: 'sinc2000000006', baseId: 'scrap_plate', rarity: 'magic', itemLevel: 9, sockets: 1, source: 'kill', areaLevel: 7, heroLevel: 7, playSec: 2400, descent: 2, floor: 3,
    affixes: [{ family: 'thorned', tier: 5, value: 5 }, { family: 'of_the_undying', tier: 5, value: 5 }] }),
  /** #42 Flask Bandolier, Magic: of the Deep Flask (potionCharges +1 → potionMax 4). */
  deepFlaskBelt: item({ uid: 'sinc2000000007', baseId: 'bandolier', rarity: 'magic', itemLevel: 7, source: 'kill', areaLevel: 5, heroLevel: 6, playSec: 1750, descent: 2, floor: 1,
    affixes: [{ family: 'of_the_deep_flask', tier: 5, value: 1 }] }),
  /** #2 Notched Great Axe (bleed implicit), Rare at ilvl 12: Crownbreaker's T4, Grave-forged, of the Keen Eye, of Slaughter. */
  crownbreakerAxe: item({ uid: 'sinc2000000008', baseId: 'great_axe', rarity: 'rare', itemLevel: 12, sockets: 1, source: 'secret', areaLevel: 10, heroLevel: 10, playSec: 3600, descent: 3, floor: 3,
    affixes: [{ family: 'crownbreakers', tier: 4, value: 12 }, { family: 'grave_forged', tier: 5, value: 20 }, { family: 'of_the_keen_eye', tier: 5, value: 1.2 }, { family: 'of_slaughter', tier: 5, value: 0.07 }] }),
  /** #43 Bone Talisman, Magic: Crownbreaker's + of Austerity. */
  costReductionAmulet: item({ uid: 'sinc2000000009', baseId: 'talisman', rarity: 'magic', itemLevel: 10, source: 'elite', areaLevel: 8, heroLevel: 8, playSec: 2900, descent: 3, floor: 1,
    affixes: [{ family: 'crownbreakers', tier: 5, value: 10 }, { family: 'of_austerity', tier: 5, value: 4 }] }),
  /** #1 Rusted Greatsword, Magic: Sawtoothed — at Enhance +3. */
  enhanced3: item({ uid: 'sinc2000000010', baseId: 'greatsword', rarity: 'magic', itemLevel: 6, sockets: 2, enhance: 3, source: 'kill', areaLevel: 4, heroLevel: 5, playSec: 1500, descent: 1, floor: 3,
    affixes: [{ family: 'sawtoothed', tier: 5, value: 5 }] }),
  /** #30 Studded Jack, Rare at ilvl 15 — at Enhance +10 (the Hallowed rim). */
  enhanced10: item({ uid: 'sinc2000000011', baseId: 'studded_jack', rarity: 'rare', itemLevel: 15, enhance: 10, source: 'chest', areaLevel: 13, heroLevel: 13, playSec: 7200, descent: 4, floor: 3,
    affixes: [{ family: 'iron_bound', tier: 4, value: 40 }, { family: 'hale', tier: 4, value: 30 }, { family: 'of_the_undying', tier: 5, value: 4 }, { family: 'of_cinderward', tier: 4, value: 14 }] }),
} satisfies Record<string, ItemInstance>;

export type SampleInc2Name = keyof typeof ITEMS;

/** The names in a fixed order. */
export const SAMPLE_INC2_NAMES = Object.keys(ITEMS) as SampleInc2Name[];

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v as object)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
}

/** Deep-frozen originals. */
export const SAMPLE_INC2: { readonly [K in SampleInc2Name]: Readonly<ItemInstance> } = deepFreeze(ITEMS);

/** A fresh mutable copy of one sample. */
export function sampleInc2Item(name: SampleInc2Name): ItemInstance {
  return JSON.parse(JSON.stringify(SAMPLE_INC2[name])) as ItemInstance;
}

/** Fresh copies of all eleven. */
export function sampleInc2Items(): ItemInstance[] {
  return SAMPLE_INC2_NAMES.map(sampleInc2Item);
}
