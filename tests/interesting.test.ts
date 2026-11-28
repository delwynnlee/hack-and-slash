/**
 * `isInterestingRare` (SPEC §4.6; M2_PLAN §2.8 C interesting): Rare, level met, ≥ 2 distinct useful families,
 * Strike or Toughness ≥ +3 % versus what it replaces — an EMPTY slot against its starter baseline (never against
 * nothing), a ring against the weaker ring, a two-hander against weapon + off-hand together, an off-hand under a
 * two-hander never. The compare helpers ProfileView uses are the same functions.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { STARTER_BASELINE, USEFUL_FAMILIES } from '../src/content/loot/rules';
import { starterKitWeapon } from '../src/meta/profile';
import { estimate } from '../src/sim/items/estimate';
import {
  INTERESTING_GAIN, compareDeltas, compareSlot, isInterestingRare, loadoutWith, slotBaseline, usefulFamilyCount, weakerRingSlot, withBaseline,
} from '../src/sim/items/interesting';
import { rollItem } from '../src/sim/items/roll';
import type { EquipSlot, ItemInstance, Rarity } from '../src/sim/items/types';

const make = (uid: string, baseId: string, rarity: Rarity, ilvl: number, families: string[] = [], seed = 5): ItemInstance =>
  rollItem(new Rng(seed), { uid, rarity, itemLevel: ilvl, source: 'kill', areaId: 'courtyard', areaLevel: 4, heroLevel: 20, playSec: 0, baseId, affixFamilies: families, pool: 'inc4' });

const STARTER = { weapon: starterKitWeapon('i', 0) };
const hero = (equipped: Partial<Record<EquipSlot, ItemInstance>> = STARTER, level = 12) => ({ level, equipped, areaLevel: 4 });

describe('isInterestingRare (SPEC §4.6)', () => {
  it('a strong Rare helm into an empty slot is interesting against the Kettle Hat baseline', () => {
    const helm = make('ir-1', 'greathelm', 'rare', 12, ['hale', 'iron_bound']);
    expect(usefulFamilyCount(helm)).toBeGreaterThanOrEqual(2);
    expect(isInterestingRare(helm, hero())).toBe(true);
    const d = compareDeltas(helm, 'helm', hero());
    expect(d.toughness).toBeGreaterThanOrEqual(INTERESTING_GAIN);
  });

  it('an empty slot compares against the starter baseline, never against nothing', () => {
    expect(STARTER_BASELINE.helm).toBe('kettle_hat');
    const base = slotBaseline('helm');
    expect(base).toMatchObject({ baseId: 'kettle_hat', rarity: 'common', itemLevel: 1, affixes: [] });
    // A plain Common Kettle Hat i1 is exactly the baseline: zero gain, although the slot is empty.
    const kettle = make('ir-k', 'kettle_hat', 'common', 1);
    const d = compareDeltas(kettle, 'helm', hero());
    expect(d.strike).toBeCloseTo(0, 12);
    expect(d.toughness).toBeCloseTo(0, 12);
    const before = estimate(12, withBaseline(STARTER, 'helm'), 4);
    const nothing = estimate(12, STARTER, 4);
    expect(before.toughness).toBeGreaterThan(nothing.toughness);
  });

  it('needs Rare, the level, two DISTINCT useful families and the gain', () => {
    const fams = ['hale', 'iron_bound'];
    expect(isInterestingRare({ ...make('ir-2', 'greathelm', 'rare', 12, fams), rarity: 'magic' }, hero())).toBe(false);
    expect(isInterestingRare(make('ir-3', 'greathelm', 'rare', 12, fams), hero(STARTER, 5))).toBe(false);   // requires Lv 9
    const one = make('ir-4', 'greathelm', 'rare', 12, ['hale']);
    const oneUseful = { ...one, affixes: one.affixes.filter((a) => a.family === 'hale' || !USEFUL_FAMILIES.includes(a.family)) };
    expect(usefulFamilyCount(oneUseful)).toBe(1);
    expect(isInterestingRare(oneUseful, hero())).toBe(false);
    const dup = { ...one, affixes: [one.affixes[0], { ...one.affixes[0] }] };
    expect(usefulFamilyCount(dup)).toBe(1);
    expect(isInterestingRare({ ...make('ir-5', 'greathelm', 'rare', 12, fams), veiled: true }, hero())).toBe(false);
    expect(isInterestingRare({ ...make('ir-6', 'greathelm', 'rare', 12, fams), baseId: 'no_such_base' }, hero())).toBe(false);
  });

  it('no gain against a better equipped helm → not interesting', () => {
    const strong = make('ir-7', 'greathelm', 'rare', 19, ['hale', 'iron_bound', 'reinforced', 'of_the_undying']);
    const weak = make('ir-8', 'kettle_hat', 'rare', 3, ['hale', 'iron_bound']);
    expect(isInterestingRare(weak, hero({ ...STARTER, helm: strong }, 20))).toBe(false);
    expect(isInterestingRare(strong, hero({ ...STARTER, helm: weak }, 20))).toBe(true);
  });

  it('rings compare against the weaker ring', () => {
    const strong = make('ir-r1', 'band', 'rare', 18, ['hale', 'of_cinderward']);
    const weak = make('ir-r2', 'band', 'common', 1);
    const eq = { ...STARTER, ring1: strong, ring2: weak };
    expect(weakerRingSlot(20, eq, 4)).toBe('ring2');
    expect(weakerRingSlot(20, { ...STARTER, ring1: weak, ring2: strong }, 4)).toBe('ring1');
    expect(weakerRingSlot(20, { ...STARTER, ring2: strong }, 4)).toBe('ring1');
    expect(weakerRingSlot(20, { ...STARTER, ring1: strong }, 4)).toBe('ring2');
    const mid = make('ir-r3', 'band', 'rare', 12, ['hale', 'of_cinderward']);
    expect(usefulFamilyCount(mid)).toBeGreaterThanOrEqual(2);
    expect(compareSlot(mid, hero(eq, 20))).toBe('ring2');
    expect(isInterestingRare(mid, hero(eq, 20))).toBe(true);
    // Replacing the strong ring would gain less than replacing the weak one.
    expect(compareDeltas(mid, 'ring1', hero(eq, 20)).toughness).toBeLessThan(compareDeltas(mid, 'ring2', hero(eq, 20)).toughness);
  });

  it('two-handers compare against weapon + off-hand together; an off-hand under a two-hander is never interesting', () => {
    const sword = make('ir-w1', 'arming_sword', 'common', 5);
    const shield = make('ir-s1', 'heater', 'magic', 8, ['iron_bound']);
    const twoH = make('ir-w2', 'maul', 'rare', 12, ['grave_forged', 'mauling']);
    const after = loadoutWith({ weapon: sword, offhand: shield }, twoH, 'weapon');
    expect(after.weapon).toBe(twoH);
    expect(after.offhand).toBeUndefined();
    const d = compareDeltas(twoH, 'weapon', hero({ weapon: sword, offhand: shield }));
    const manual = estimate(12, { weapon: twoH }, 4);
    const before = estimate(12, { weapon: sword, offhand: shield }, 4);
    expect(d.toughness).toBeCloseTo((manual.toughness - before.toughness) / before.toughness, 12);
    const rareShield = make('ir-s2', 'heater', 'rare', 12, ['iron_bound', 'hale']);
    expect(isInterestingRare(rareShield, hero())).toBe(false);   // the starter greatsword is two-handed
    expect(isInterestingRare(rareShield, hero({ weapon: sword }))).toBe(true);
  });

  it('is pure and deterministic', () => {
    const helm = Object.freeze(make('ir-9', 'greathelm', 'rare', 12, ['hale', 'iron_bound']));
    const eq = Object.freeze({ ...STARTER });
    const a = isInterestingRare(helm, hero(eq));
    expect(isInterestingRare(helm, hero(eq))).toBe(a);
    expect(Object.keys(eq)).toEqual(['weapon']);
  });
});
