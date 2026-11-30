/**
 * Affix eligibility and roll legality (SPEC §3.3–§3.4, §12.3 `affix-eligibility`): every base category × rarity
 * × item level 1–19, 2 000 rolls each pool: no illegal family (slot code, class, once per item, exclusive
 * groups, prefix / suffix caps), tiers unlocked at the item level, values inside the exact range, on the step,
 * Magic × 1.3; affix counts; sockets per rarity; the pool gate.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { AFFIXES } from '../src/content/items/affixes';
import { BASES } from '../src/content/items/bases';
import { inPool } from '../src/content/items/pools';
import { affixRange, roundStep, tierDef, unlockedTiers } from '../src/sim/items/affixes';
import { affixDef, baseDef } from '../src/sim/items/catalog';
import { affixProblems } from '../src/sim/items/eligibility';
import { droppableBases, rollItem } from '../src/sim/items/roll';
import type { BaseCategory, ItemInstance, LootPoolId, Rarity } from '../src/sim/items/types';

const CATEGORIES: BaseCategory[] = ['w1', 'w2', 'w2ranged', 'w1caster', 'w2caster', 'shield', 'focus', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring'];

function roll(rng: Rng, rarity: Rarity, itemLevel: number, baseId: string, pool: LootPoolId, k: number): ItemInstance {
  return rollItem(rng, { uid: `elig${String(k).padStart(10, '0')}`, rarity, itemLevel, source: 'kill', areaId: 'ossuary', areaLevel: itemLevel, heroLevel: 20, playSec: 0, baseId, pool });
}

/** Every rule violation of one rolled item (empty = legal). Collected, then asserted once per test (speed). */
function itemProblems(item: ItemInstance, pool: LootPoolId): string[] {
  const p: string[] = [];
  const base = baseDef(item.baseId)!;
  const caps = item.rarity === 'magic' ? { prefix: 1, suffix: 1 } : item.rarity === 'common' ? { prefix: 0, suffix: 0 } : { prefix: 3, suffix: 3 };
  p.push(...affixProblems(base, item.itemLevel, item.affixes, caps));
  const n = item.affixes.length;
  if (item.rarity === 'common' && n !== 0) p.push(`common with ${n} affixes`);
  if (item.rarity === 'magic' && (n < 1 || n > 2)) p.push(`magic with ${n} affixes`);
  for (const a of item.affixes) {
    const f = affixDef(a.family)!;
    if (!inPool(f.pool, pool)) p.push(`${f.id} pool ${f.pool} > ${pool}`);
    const t = tierDef(f, a.tier)!;
    if (!unlockedTiers(f, item.itemLevel).some((x) => x.tier === a.tier)) p.push(`${f.id} T${a.tier} locked at ${item.itemLevel}`);
    const [lo, hi] = affixRange(f, t, base.slotCode, item.rarity === 'magic');
    if (a.value < lo || a.value > hi) p.push(`${f.id} ${a.value} outside [${lo}, ${hi}]`);
    if (roundStep(a.value, f.step) !== a.value) p.push(`${f.id} ${a.value} off step ${f.step}`);
  }
  const max = base.maxSockets[0];
  const k = item.sockets.max;
  if (item.sockets.glyphs.length !== k) p.push('glyph array length');
  if (base.id === 'locket' ? k !== 1
    : item.rarity === 'common' ? k > max
      : item.rarity === 'magic' ? k > Math.max(0, max - 1)
        : item.rarity === 'rare' ? k > Math.max(0, max - 2) : false) p.push(`${item.rarity} ${base.id} with ${k} sockets`);
  return p.map((x) => `${item.rarity} ${base.id} i${item.itemLevel}: ${x}`);
}

describe('content data sanity', () => {
  it('62 M2 families (1–31, 39–69), 46 bases, unique ids and docs', () => {
    expect(AFFIXES).toHaveLength(62);
    expect(AFFIXES.map((a) => a.doc)).toEqual([...Array.from({ length: 31 }, (_, i) => i + 1), ...Array.from({ length: 31 }, (_, i) => i + 39)]);
    expect(BASES.map((b) => b.doc)).toEqual(Array.from({ length: 46 }, (_, i) => i + 1));
    expect(new Set(AFFIXES.map((a) => a.id)).size).toBe(62);
    expect(new Set(BASES.map((b) => b.id)).size).toBe(46);
  });

  it('Inc 1 pool (M2_PLAN §2.2): 25 base families and 51 affix families', () => {
    expect(BASES.filter((b) => b.pool === 'inc1').map((b) => b.doc)).toEqual([1, 3, 4, 5, 6, 25, 26, 27, 28, 29, 30, 31, 32, 34, 35, 36, 38, 39, 40, 41, 42, 43, 44, 45, 46]);
    const inc1 = AFFIXES.filter((a) => a.pool === 'inc1').map((a) => a.doc);
    expect(inc1).toHaveLength(51);
    expect(inc1).toEqual([1, 2, 3, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 39, 40, 41, 42, 43, 44, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 60, 61, 62, 63, 65, 67, 68, 69]);
  });

  it('tiers: T5 unlocks at ilvl 1, T4 at 12; only T5 / T4 roll in M2; family 66 is unreachable (ilvl ≥ 24)', () => {
    for (const f of AFFIXES) {
      for (const t of f.tiers) expect(t.minIlvl).toBe({ 5: 1, 4: 12, 3: 24, 2: 36, 1: 48 }[t.tier]);
      for (const t of unlockedTiers(f, 19)) expect([4, 5]).toContain(t.tier);
    }
    expect(unlockedTiers(affixDef('of_the_second_step')!, 19)).toEqual([]);
  });

  it('every category has an M2 base', () => {
    for (const c of CATEGORIES) expect(BASES.some((b) => b.category === c), c).toBe(true);
  });
});

describe('2 000 rolls per category × rarity × item level 1–19 (pool inc2: every M2 family that can roll)', () => {
  for (const cat of CATEGORIES) {
    it(`${cat}`, () => {
      const rng = new Rng(hashCat(cat));
      const bases = BASES.filter((b) => b.category === cat);
      const problems: string[] = [];
      let k = 0;
      for (const rarity of ['common', 'magic', 'rare'] as Rarity[]) {
        for (let n = 0; n < 2000; n++) {
          const ilvl = 1 + (n % 19);
          const item = roll(rng, rarity, ilvl, bases[n % bases.length].id, 'inc2', k++);
          problems.push(...itemProblems(item, 'inc2'));
          if (rarity === 'rare' && item.affixes.length !== 4) problems.push(`rare ${item.baseId} with ${item.affixes.length} affixes`);
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });
  }
});

function hashCat(c: string): number { let h = 7; for (const ch of c) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }

// Inc 2 W0 (lead, M2_PLAN §3.4 row 1): ACTIVE_POOL is 'inc2'. This block pinned the active pool's CONTENTS ('inc1'
// only, no shields); it now pins the Inc 2 contents. The other cases in it do not depend on the active pool.
describe('the active pool (inc2)', () => {
  it('drops roll only bases and families of pool ≤ inc2; off-hands (shields, foci) can drop from Inc 2', () => {
    const rng = new Rng(99);
    const problems: string[] = [];
    const bases = new Set<string>();
    for (let k = 0; k < 3000; k++) {
      const item = rollItem(rng, { uid: 'pool0000000000', rarity: k % 2 ? 'magic' : 'rare', itemLevel: 1 + (k % 19), source: 'kill', areaId: 'courtyard', areaLevel: 4, heroLevel: 5, playSec: 0 });
      if (!inPool(baseDef(item.baseId)!.pool, 'inc2')) problems.push(`${item.baseId} beyond inc2`);
      problems.push(...itemProblems(item, 'inc2'));
      bases.add(baseDef(item.baseId)!.pool);
    }
    expect(problems.slice(0, 10)).toEqual([]);
    expect([...bases].sort()).toEqual(['inc1', 'inc2']);
    expect(droppableBases('inc1', ['offhand'])).toEqual([]);
    expect(droppableBases('inc2', ['offhand']).map((b) => b.doc)).toEqual([19, 20, 21, 22, 23, 24]);
  });

  it('Magic tier bias: at ilvl ≥ 12 T4 is drawn about twice as often as T5', () => {
    const rng = new Rng(5);
    let t4 = 0, t5 = 0;
    for (let k = 0; k < 4000; k++) {
      const item = rollItem(rng, { uid: 'bias0000000000', rarity: 'magic', itemLevel: 15, source: 'kill', areaId: 'ossuary', areaLevel: 14, heroLevel: 15, playSec: 0, baseId: 'kettle_hat' });
      for (const a of item.affixes) if (a.tier === 4) t4++; else t5++;
    }
    expect(t4 / (t4 + t5)).toBeGreaterThan(0.62);
    expect(t4 / (t4 + t5)).toBeLessThan(0.71);
  });

  it('Rare tiers are uniform over the unlocked tiers', () => {
    const rng = new Rng(6);
    let t4 = 0, t5 = 0;
    for (let k = 0; k < 2000; k++) {
      const item = rollItem(rng, { uid: 'unif0000000000', rarity: 'rare', itemLevel: 15, source: 'kill', areaId: 'ossuary', areaLevel: 14, heroLevel: 15, playSec: 0, baseId: 'kettle_hat' });
      for (const a of item.affixes) if (a.tier === 4) t4++; else t5++;
    }
    expect(Math.abs(t4 / (t4 + t5) - 0.5)).toBeLessThan(0.03);
  });

  it('Common sockets: max with ≈ 55 %', () => {
    const rng = new Rng(8);
    let max = 0;
    for (let k = 0; k < 4000; k++) if (rollItem(rng, { uid: 'sock0000000000', rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 0, baseId: 'greatsword' }).sockets.max === 3) max++;
    expect(Math.abs(max / 4000 - 0.55)).toBeLessThan(0.03);
  });

  it('named items: Legendary 2 random affixes and 0 sockets (Heart 1), the Mythic 4 fixed at T4 with 1 socket', () => {
    const rng = new Rng(9);
    const leg = rollItem(rng, { uid: 'name0000000001', rarity: 'legendary', itemLevel: 9, source: 'elite', areaId: 'ossuary', areaLevel: 8, heroLevel: 8, playSec: 0, namedId: 'last_bastion', pool: 'inc3' });
    expect(leg.affixes).toHaveLength(2);
    expect(leg.sockets.max).toBe(0);
    expect(leg.veiled).toBe(true);
    expect(leg.marks).toEqual({ left: 2, max: 2 });
    expect(leg.powerRolls!.cooldown).toBeGreaterThanOrEqual(30);
    expect(leg.powerRolls!.cooldown).toBeLessThanOrEqual(40);
    const heart = rollItem(rng, { uid: 'name0000000002', rarity: 'legendary', itemLevel: 13, source: 'elite', areaId: 'ossuary', areaLevel: 12, heroLevel: 12, playSec: 0, namedId: 'listening_heart', pool: 'inc3' });
    expect(heart.sockets.max).toBe(1);
    const myth = rollItem(rng, { uid: 'name0000000003', rarity: 'mythic', itemLevel: 18, source: 'boss', areaId: 'ossuary', areaLevel: 16, heroLevel: 18, playSec: 0, namedId: 'last_martyr', pool: 'inc3' });
    expect(myth.affixes.map((a) => [a.family, a.tier])).toEqual([['hale', 4], ['iron_bound', 4], ['of_the_undying', 4], ['unbowed', 4]]);
    expect(myth.sockets.max).toBe(1);
    expect(myth.marks).toEqual({ left: 0, max: 0 });
    expect(affixProblems(baseDef('scrap_plate')!, 18, myth.affixes, { prefix: 3, suffix: 3 })).toEqual([]);
  });
});

describe('the validator itself catches illegal items', () => {
  it('wrong slot, duplicate family, shared group, locked tier, caps', () => {
    const ring = baseDef('band')!;
    expect(affixProblems(ring, 5, [{ family: 'grave_forged', tier: 5, value: 20 }], { prefix: 3, suffix: 3 })).toEqual(['grave_forged not allowed on Ri']);
    expect(affixProblems(ring, 5, [{ family: 'dire', tier: 5, value: 5 }, { family: 'dire', tier: 5, value: 5 }], { prefix: 3, suffix: 3 })).toEqual(['dire twice']);
    expect(affixProblems(ring, 5, [{ family: 'gilded', tier: 5, value: 5 }, { family: 'of_gleaning', tier: 5, value: 6 }], { prefix: 3, suffix: 3 })).toEqual(['of_gleaning and gilded share group TF']);
    expect(affixProblems(ring, 5, [{ family: 'dire', tier: 4, value: 8 }], { prefix: 3, suffix: 3 })).toEqual(['dire T4 not unlocked at ilvl 5']);
    expect(affixProblems(ring, 5, [{ family: 'dire', tier: 5, value: 5 }, { family: 'gilded', tier: 5, value: 5 }], { prefix: 1, suffix: 1 })).toEqual(['2 prefixes > 1']);
  });
});

// Inc 2 (M2_PLAN §3.7 C4 "all 46 families and 62 affix families roll"): coverage over the whole Inc 2 catalogue.
describe('Inc 2 coverage: every base rolls, every reachable family rolls where it is eligible (and only there)', () => {
  it('all 46 bases, Magic and Rare at item levels 1–19: the families seen per base = its eligible families; 61 of 62 in all', () => {
    const rng = new Rng(0x4662);
    const seenAll = new Set<string>();
    const problems: string[] = [];
    let k = 0;
    for (const b of droppableBases('inc2')) {
      const seen = new Set<string>();
      for (let n = 0; n < 400; n++) {
        const item = roll(rng, n % 2 ? 'magic' : 'rare', 1 + (n % 19), b.id, 'inc2', k++);
        problems.push(...itemProblems(item, 'inc2'));
        for (const a of item.affixes) seen.add(a.family);
      }
      const eligible = AFFIXES.filter((f) => f.slots.includes(b.slotCode) && (!f.classOnly || f.classOnly === 'revenant') && unlockedTiers(f, 19).length > 0).map((f) => f.id);
      expect([...seen].sort(), b.id).toEqual([...eligible].sort());
      for (const f of seen) seenAll.add(f);
    }
    expect(problems.slice(0, 10)).toEqual([]);
    expect(droppableBases('inc2')).toHaveLength(46);
    expect(seenAll.size).toBe(61);
    expect(AFFIXES.map((f) => f.id).filter((id) => !seenAll.has(id))).toEqual(['of_the_second_step']);
  });
});
