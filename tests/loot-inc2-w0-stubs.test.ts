/**
 * Inc 2 W0 delta, stream A (M2_PLAN §3.4 row 1; SPEC §2.9 W0 stub rules; Inc 1 precedent 4a34088). Seeded by the lead;
 * OWNER: stream A. Pins every documented default A works from in Inc 2 — when you replace a stub, edit only this file:
 *  - the pool flip: ACTIVE_POOL 'inc2' (all 46 bases droppable; affix families 4–9, 21, 45, 59, 64 eligible; 66 never
 *    at item level ≤ 19);
 *  - `settleLoot`: the W0 stub is REPLACED by the swap settle (tests/loot-sources.test.ts);
 *  - FINAL helpers A owns from now on: `LootInit.groundCap` (default GROUND_CAP), `refillPotions`, the floor ground
 *    merge (sim/loot/snapshots.ts), `enhancePreview`, `ENHANCE_COSTS`;
 *  - `strikeResolved` / `potionDrunk`: REPLACED by the emitters (tests/hit-strike-resolved, tests/potion-charges);
 *  - the shared fixture tests/fixtures/items/sampleInc2.ts is legal under the real content and roll rules.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { AFFIXES } from '../src/content/items/affixes';
import { ACTIVE_POOL, inPool } from '../src/content/items/pools';
import { ENHANCE_COSTS, ENHANCE_MAX } from '../src/content/items/rules';
import { GROUND_CAP, GROUND_CONVERT_ASH, GROUND_SAVED_PER_FLOOR, GROUND_SAVED_PER_ROOM } from '../src/content/loot/rules';
import { affixRange, tierDef } from '../src/sim/items/affixes';
import { affixDef, baseDef } from '../src/sim/items/catalog';
import { affixProblems, eligibleFamilies } from '../src/sim/items/eligibility';
import { droppableBases, requiredLevelFor, rollItem } from '../src/sim/items/roll';
import { enhancePreview, itemStatLines } from '../src/sim/items/stats';
import type { ItemInstance } from '../src/sim/items/types';
import { createLedger } from '../src/sim/loot/ledger';
import { dropFrom, installLoot, lootStats, lootView, settleLoot } from '../src/sim/loot/runtime';
import { groundOfRoom, isRarePlus, mergeFloorGround, rarePlusCount } from '../src/sim/loot/snapshots';
import type { GroundSnapshot, LootContext } from '../src/sim/loot/types';
import { refillPotions } from '../src/sim/player/potion';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import { SAMPLE_INC2_NAMES, sampleInc2Item, sampleInc2Items } from './fixtures/items/sampleInc2';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';

const CTX: LootContext = { areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false };

const common = (uid: string): ItemInstance =>
  rollItem(new Rng(uid.length * 31 + uid.charCodeAt(uid.length - 1)), { uid, rarity: 'common', itemLevel: 1, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 0, baseId: 'kettle_hat' });
const snap = (uid: string, rarity: ItemInstance['rarity'], roomId: number): GroundSnapshot =>
  ({ item: { ...common(uid), rarity }, x: 1, y: 1, roomId });

describe('the Inc 2 pool (M2_PLAN §3.2, §3.4 row 1)', () => {
  it('the current pool includes all 46 bases, the Inc 2 affix families are eligible, family 66 never below ilvl 24', () => {
    expect(inPool('inc2', ACTIVE_POOL)).toBe(true);
    expect(droppableBases('inc2')).toHaveLength(46);
    expect(droppableBases(ACTIVE_POOL)).toHaveLength(46);
    const inc2 = AFFIXES.filter((a) => a.pool === 'inc2').map((a) => a.doc);
    expect(inc2).toEqual([4, 5, 6, 7, 8, 9, 21, 45, 59, 64, 66]);
    const seen = new Set<number>();
    for (const b of droppableBases('inc2')) for (const ilvl of [1, 12, 19]) for (const f of eligibleFamilies(b, { itemLevel: ilvl, classId: 'revenant', pool: 'inc2' })) seen.add(f.doc);
    for (const d of [4, 5, 6, 7, 8, 9, 21, 45, 59, 64]) expect(seen.has(d), `family ${d}`).toBe(true);
    expect(seen.has(66)).toBe(false);
  });
});

describe('loot runtime W0 additions (A)', () => {
  it('settleLoot (REPLACED the W0 stub; behaviour in tests/loot-sources.test.ts): zeros with nothing to settle', () => {
    const { w } = makeDungeonWorld({ seed: 5 });
    installLoot(w, { ledger: createLedger(3), ctx: CTX, sink: new FakeLootSink(40), filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup: false });
    expect(settleLoot(w)).toEqual({ taken: 0, returned: 0, currency: 0 });
    expect(lootView(w)!.ground).toHaveLength(0);
    expect(settleLoot(makeDungeonWorld().w)).toEqual({ taken: 0, returned: 0, currency: 0 });
  });

  it('LootInit.groundCap: default GROUND_CAP; a given cap converts the oldest Commons beyond it (fixed Ash, no RNG)', () => {
    const run = (groundCap?: number): { live: number; ash: number; converted: number } => {
      const { w, hero } = makeDungeonWorld({ seed: 9 });
      const p = hero!.pos;
      const sink = new FakeLootSink(40);
      const ground = [0, 1, 2].map((k) => ({ item: common(`capground0000${k}`), x: p.x + 6 + k * 0.5, y: p.y, roomId: 0 }));
      installLoot(w, {
        ledger: createLedger(11), ctx: CTX, sink, filter: { commonBelow: 0, magicBelow: 0 }, gather: false, autoPickup: false, ground,
        ...(groundCap !== undefined ? { groundCap } : {}),
      });
      stepWorld(w, emptyIntent(), SIM_DT);
      dropFrom(w, { kind: 'chest', key: 'cy:1:chest', pos: { x: p.x - 6, y: p.y }, roomId: 0 });
      return { live: lootView(w)!.ground.filter((g) => g.state !== 'taken').length, ash: sink.wallet.ash, converted: lootStats(w)!.converted };
    };
    const free = run();
    expect(free.converted).toBe(0);
    expect(free.live).toBeGreaterThan(3);
    expect(free.live).toBeLessThanOrEqual(GROUND_CAP);
    const capped = run(2);
    expect(capped.live).toBe(2);
    expect(capped.converted).toBe(free.live - 2);
    expect(capped.ash).toBe(GROUND_CONVERT_ASH * capped.converted);
  });
});

describe('floor ground snapshots (A; final, SPEC §4.8)', () => {
  it('mergeFloorGround replaces the room\'s entries, keeps ≤ 16 per room and ≤ 40 per floor, Rare+ first, stable otherwise', () => {
    expect([GROUND_SAVED_PER_ROOM, GROUND_SAVED_PER_FLOOR]).toEqual([16, 40]);
    const floor = [snap('a0000000000001', 'magic', 1), snap('a0000000000002', 'common', 2), snap('a0000000000003', 'rare', 2)];
    const merged = mergeFloorGround(floor, 2, [snap('b0000000000001', 'common', 2)]);
    expect(merged.map((s) => s.item.uid)).toEqual(['a0000000000001', 'b0000000000001']);
    const many = Array.from({ length: 20 }, (_, k) => snap(`c${String(k).padStart(13, '0')}`, k === 19 ? 'legendary' : 'common', 3));
    const capped = mergeFloorGround([], 3, many);
    expect(capped).toHaveLength(16);
    expect(capped[0].item.rarity).toBe('legendary');
    const wide = Array.from({ length: 6 }, (_, r) => Array.from({ length: 9 }, (__, k) => snap(`d${r}${String(k).padStart(12, '0')}`, 'magic', r))).flat();
    expect(mergeFloorGround(wide, 9, [])).toHaveLength(40);
    expect(mergeFloorGround([], 4, [snap('e0000000000001', 'rare', 7)])[0].roomId).toBe(7);
    expect(groundOfRoom(floor, 2).map((s) => s.item.uid)).toEqual(['a0000000000002', 'a0000000000003']);
    expect(rarePlusCount(floor)).toBe(1);
    expect([isRarePlus('magic'), isRarePlus('rare'), isRarePlus('mythic')]).toEqual([false, true, true]);
  });
});

describe('refillPotions (A; final): the Ichor Font and any refill of flasks (SPEC §6.8, §3.6)', () => {
  it('refills to potionMax (the deep-flask stat included), or by whole charges; drops the fill when full; returns the charges added', () => {
    const { w, hero } = makeDungeonWorld({ heroSpec: { equipped: { belt: sampleInc2Item('deepFlaskBelt'), weapon: sampleInc2Item('enhanced3') } } });
    const st = hero!.player!;
    expect(st.potionMax).toBe(4);
    st.potionCharges = 1;
    st.potionFill = 0.5;
    expect(refillPotions(w, hero!, 1)).toBe(1);
    expect([st.potionCharges, st.potionFill]).toEqual([2, 0.5]);
    expect(refillPotions(w, hero!)).toBe(2);
    expect([st.potionCharges, st.potionFill]).toEqual([4, 0]);
    expect(refillPotions(w, hero!, 'full')).toBe(0);
    expect(refillPotions(w, { ...hero!, player: undefined } as typeof hero & object)).toBe(0);
  });
});

describe('Forge Enhance data and preview (A; final, SPEC §7.9, ITEM_DESIGN §6)', () => {
  it('ENHANCE_COSTS: 10 × n² Ash, n − 5 Embers from +6; +0 → +10 = 3 850 Ash + 15 Embers', () => {
    expect(ENHANCE_COSTS).toHaveLength(ENHANCE_MAX);
    expect([ENHANCE_COSTS[0], ENHANCE_COSTS[4], ENHANCE_COSTS[5], ENHANCE_COSTS[9]]).toEqual([
      { ash: 10, embers: 0 }, { ash: 250, embers: 0 }, { ash: 360, embers: 1 }, { ash: 1000, embers: 5 },
    ]);
    expect(ENHANCE_COSTS.reduce((s, c) => s + c.ash, 0)).toBe(3850);
    expect(ENHANCE_COSTS.reduce((s, c) => s + c.embers, 0)).toBe(15);
  });

  it('enhancePreview = itemStatLines now and on a clone at the target level; null at +10, for no gain or an unknown base', () => {
    const it3 = sampleInc2Item('enhanced3');
    const p = enhancePreview(it3)!;
    expect(p.before).toEqual(itemStatLines(it3));
    expect(p.after).toEqual(itemStatLines({ ...it3, enhance: 4 }));
    expect(p.after.weapon!.max).toBeGreaterThan(p.before.weapon!.max);
    expect(enhancePreview(it3, 10)!.after).toEqual(itemStatLines({ ...it3, enhance: 10 }));
    expect(it3.enhance).toBe(3);
    expect(enhancePreview(sampleInc2Item('enhanced10'))).toBeNull();
    expect(enhancePreview(it3, 3)).toBeNull();
    expect(enhancePreview(it3, 11)).toBeNull();
    expect(enhancePreview({ ...it3, baseId: 'unknown_base' })).toBeNull();
  });
});

describe('strikeResolved / potionDrunk emitters (A, Inc 2): REPLACED — the W0 "nothing emits" stub is gone', () => {
  // Details: tests/hit-strike-resolved.test.ts (R14, every ability) and tests/potion-charges.test.ts (potionDrunk).
  it('a hero swinging and drinking in a dungeon world raises both events', () => {
    const { w, hero } = makeDungeonWorld({ seed: 4 });
    let strikes = 0, drinks = 0;
    w.events.on('strikeResolved', () => { strikes++; });
    w.events.on('potionDrunk', () => { drinks++; });
    hero!.health!.hp = hero!.health!.max * 0.5;
    for (let i = 0; i < 120; i++) stepWorld(w, { ...emptyIntent(), attackHeld: true, attackPressed: i % 20 === 0, potionPressed: i === 5 }, SIM_DT);
    expect(hero!.player!.stats.potionsUsed).toBeGreaterThan(0);
    expect(strikes).toBeGreaterThan(0);
    expect(drinks).toBe(hero!.player!.stats.potionsUsed);
  });
});

describe('tests/fixtures/items/sampleInc2.ts (A after W0): legal under the real content', () => {
  it('eleven items: unique 14-char uids, pool ≤ inc2 bases, required level, frozen originals', () => {
    const items = sampleInc2Items();
    expect(items).toHaveLength(11);
    expect(new Set(items.map((i) => i.uid)).size).toBe(11);
    for (const i of items) {
      expect(i.uid).toMatch(/^[0-9a-z]{14}$/);
      const b = baseDef(i.baseId)!;
      expect(b, i.baseId).toBeDefined();
      expect(i.requiredLevel).toBe(requiredLevelFor(b, i.baseTier, i.itemLevel));
      expect(i.sockets.glyphs).toHaveLength(i.sockets.max);
    }
    // Every non-Forge sample exercises Inc 2 content: an inc2 base or an inc2 affix family.
    const inc2 = (i: ItemInstance): boolean => baseDef(i.baseId)!.pool === 'inc2' || i.affixes.some((a) => affixDef(a.family)!.pool === 'inc2');
    expect(items.filter((i) => i.enhance === 0).every(inc2)).toBe(true);
    expect(items.filter((i) => baseDef(i.baseId)!.pool === 'inc2').map((i) => baseDef(i.baseId)!.doc)).toEqual([7, 20, 14, 18, 2]);
    expect(items.map((i) => i.enhance).filter((e) => e > 0)).toEqual([3, 10]);
    const a = sampleInc2Item('heater');
    a.flags.junk = true;
    expect(sampleInc2Item('heater').flags.junk).toBe(false);
  });

  for (const name of SAMPLE_INC2_NAMES) {
    it(`${name}: families, tiers, exact ranges, groups and sockets`, () => {
      const item = sampleInc2Item(name);
      const base = baseDef(item.baseId)!;
      const caps = item.rarity === 'magic' ? { prefix: 1, suffix: 1 } : item.rarity === 'common' ? { prefix: 0, suffix: 0 } : { prefix: 3, suffix: 3 };
      expect(affixProblems(base, item.itemLevel, item.affixes, caps)).toEqual([]);
      if (item.rarity === 'rare') expect(item.affixes).toHaveLength(4);
      for (const a of item.affixes) {
        const f = affixDef(a.family)!;
        expect(['inc1', 'inc2']).toContain(f.pool);
        const [lo, hi] = affixRange(f, tierDef(f, a.tier)!, base.slotCode, item.rarity === 'magic');
        expect(a.value, `${a.family} in [${lo}, ${hi}]`).toBeGreaterThanOrEqual(lo);
        expect(a.value).toBeLessThanOrEqual(hi);
      }
      const max = base.maxSockets[0];
      const allowed = item.rarity === 'common' ? max : item.rarity === 'magic' ? Math.max(0, max - 1) : Math.max(0, max - 2);
      expect(item.sockets.max).toBeLessThanOrEqual(allowed);
    });
  }
});
