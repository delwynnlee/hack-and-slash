/**
 * Inc 3 W0 delta, the A-LEAD — loot (M2_PLAN §4.2, §4.4 rows 6 and 8; SPEC §3.7, §4.3, §4.5–4.6, §13 Q2; docs/
 * M2_INC3_HANDOFF.md R2). Seeded by the lead; OWNER: the A-lead. When you replace a stub or flip a gate, edit only this
 * file:
 *  - DECISION R2: `ACTIVE_POOL` stays 'inc2' at the W0 tag (flipping it would drop named items whose powers are W0 no-op
 *    stubs, build-wide); `NAMED_POOL` 'inc3' and `worldLootPool(namedEnabled)` gate named drops PER WORLD through the new
 *    `LootContext.pool` (F sets it from the `named` flag; the runtime passes it to `rollDrops`). The lead flips ACTIVE_POOL
 *    to 'inc3' at the integration, with `named` 'on' — update the first case then;
 *  - `LEGENDARY_ANCHOR_MODE` = 'playedTime' (Q2's default under the owner ruling); `ANCHORS_LIVE` was false at W0 — the
 *    A-lead turned the anchors on with the harness v2 (Inc 3; pin updated);
 *  - the day-2 fixture tests/fixtures/items/sampleNamed.ts (one item per named def) is legal under the real content.
 */
import { describe, expect, it } from 'vitest';
import { NAMED } from '../src/content/items/named';
import { ACTIVE_POOL, NAMED_POOL, POOL_ORDER, worldLootPool } from '../src/content/items/pools';
import { ANCHORS_LIVE, LEGENDARY_ANCHOR_MODE, PITY_HARD_AT } from '../src/content/loot/rules';
import { affixRange, roundStep, tierDef } from '../src/sim/items/affixes';
import { affixDef, baseDef, namedDef } from '../src/sim/items/catalog';
import { affixProblems } from '../src/sim/items/eligibility';
import { requiredLevelFor } from '../src/sim/items/roll';
import { createLedger } from '../src/sim/loot/ledger';
import { dropFrom, installLoot, lootView } from '../src/sim/loot/runtime';
import type { LootContext } from '../src/sim/loot/types';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import { SAMPLE_NAMED_NAMES, sampleNamedItem, sampleNamedItems, veiledNamedItem } from './fixtures/items/sampleNamed';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';

describe('the Inc 3 pool gate (decision R2)', () => {
  it("ACTIVE_POOL includes named items; every named item is pool 'inc3' = NAMED_POOL", () => {
    expect(ACTIVE_POOL).toBe('inc3');
    expect(NAMED_POOL).toBe('inc3');
    expect(new Set(NAMED.map((n) => n.pool))).toEqual(new Set(['inc3']));
    expect(POOL_ORDER).toEqual(['inc1', 'inc2', 'inc3', 'inc4']);
  });

  it('worldLootPool: the active pool with named items enabled, else capped below NAMED_POOL', () => {
    expect([worldLootPool(true), worldLootPool(false)]).toEqual(['inc3', 'inc2']);
    expect([worldLootPool(true, 'inc3'), worldLootPool(false, 'inc3')]).toEqual(['inc3', 'inc2']);
    expect([worldLootPool(true, 'inc4'), worldLootPool(false, 'inc4')]).toEqual(['inc4', 'inc2']);
    expect(worldLootPool(false, 'inc1')).toBe('inc1');
  });

  it('rolls the Vigil at its arena area without raising other drops in the floor world', () => {
    const { w, hero } = makeChamberWorld({ heroLevel: 6 });
    installLoot(w, {
      ledger: createLedger(42), ctx: {
        areaId: 'ossuary', areaLevel: 4, descent: 1, floor: 3, classId: 'revenant',
        playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
      },
      sink: new FakeLootSink(40), filter: { commonBelow: 0, magicBelow: 0 }, gather: false, autoPickup: false,
    });
    dropFrom(w, { kind: 'boss', key: 'vigil', descent: 1, pos: hero!.pos, roomId: 13 });
    dropFrom(w, { kind: 'chest', key: 'chest', pos: hero!.pos, roomId: 4 });
    const drops = lootView(w)!.ground.map(g => g.item.acquired);
    expect(drops.find(a => a.source === 'boss')?.areaLevel).toBe(5);
    expect(drops.find(a => a.source === 'chest')?.areaLevel).toBe(4);
  });

  it('LootContext.pool reaches rollDrops: a hard-pity elite roll at area 4 is a named Legendary only in an inc3 world', () => {
    const run = (pool?: 'inc2' | 'inc3'): string[] => {
      const { w, hero } = makeChamberWorld({ layout: undefined, heroLevel: 6 });
      const ledger = createLedger(42);
      ledger.rollsSinceLegendary = PITY_HARD_AT;
      const ctx: LootContext = {
        areaId: 'ossuary', areaLevel: 4, descent: 1, floor: 3, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
        ...(pool ? { pool } : {}),
      };
      installLoot(w, { ledger, ctx, sink: new FakeLootSink(40), filter: { commonBelow: 0, magicBelow: 0 }, gather: false, autoPickup: false });
      dropFrom(w, { kind: 'elite', key: 'o:1:d1:f3:r5:s2', pos: { x: hero!.pos.x + 2, y: hero!.pos.y }, roomId: 0 });
      stepWorld(w, emptyIntent(), SIM_DT);
      return lootView(w)!.ground.map((g) => g.item.rarity);
    };
    expect(run('inc3')[0]).toBe('legendary');
    expect(run('inc2')).not.toContain('legendary');
    expect(run()[0]).toBe('legendary');
  });
});

describe('anchors (SPEC §4.6; Q2 default)', () => {
  it("LEGENDARY_ANCHOR_MODE is 'playedTime'; ANCHORS_LIVE is true (flipped by the A-lead with harness v2, Inc 3)", () => {
    expect(LEGENDARY_ANCHOR_MODE).toBe('playedTime');
    expect(ANCHORS_LIVE).toBe(true);
  });
});

describe('tests/fixtures/items/sampleNamed.ts (A-lead after W0): legal under the real content', () => {
  it('fifteen revealed items, one per named def in NAMED order, unique uids; veiledNamedItem gives the ground form', () => {
    const items = sampleNamedItems();
    expect(items.map((i) => i.namedId)).toEqual(NAMED.map((n) => n.id));
    expect(new Set(items.map((i) => i.uid)).size).toBe(15);
    expect(items.every((i) => !i.veiled && i.uid.length === 14)).toBe(true);
    const v = veiledNamedItem('lastMartyr');
    expect([v.veiled, v.flags.seen, v.rarity]).toEqual([true, false, 'mythic']);
    const a = sampleNamedItem('faultline');
    a.powerRolls!.rift = 0;
    expect(sampleNamedItem('faultline').powerRolls!.rift).not.toBe(0);
  });

  for (const name of SAMPLE_NAMED_NAMES) {
    it(`${name}: base, rarity, power rolls (keys, range, step), affixes, sockets, required level`, () => {
      const item = sampleNamedItem(name);
      const def = namedDef(item.namedId!)!;
      const base = baseDef(def.baseId)!;
      expect([item.baseId, item.rarity, item.baseTier]).toEqual([def.baseId, def.rarity, 1]);
      expect(item.requiredLevel).toBe(requiredLevelFor(base, 1, item.itemLevel));
      expect(item.acquired.areaLevel).toBeGreaterThanOrEqual(def.minArea);
      expect(Object.keys(item.powerRolls ?? {}).sort()).toEqual(Object.keys(def.power.rolls).sort());
      for (const [k, r] of Object.entries(def.power.rolls)) {
        const v = item.powerRolls![k];
        expect(v).toBeGreaterThanOrEqual(Math.min(...r.range));
        expect(v).toBeLessThanOrEqual(Math.max(...r.range));
        expect(roundStep(v, r.step)).toBeCloseTo(v, 9);
      }
      expect(affixProblems(base, item.itemLevel, item.affixes, { prefix: 3, suffix: 3 })).toEqual([]);
      expect(item.affixes).toHaveLength(def.fixedAffixes.length + def.randomAffixes);
      for (const fx of def.fixedAffixes) expect(item.affixes.map((a) => a.family)).toContain(fx.family);
      for (const a of item.affixes) {
        const f = affixDef(a.family)!;
        const [lo, hi] = affixRange(f, tierDef(f, a.tier)!, base.slotCode, false);
        expect(a.value).toBeGreaterThanOrEqual(lo);
        expect(a.value).toBeLessThanOrEqual(hi);
      }
      expect(item.sockets.max).toBe(def.sockets);
      expect(item.marks).toEqual(def.rarity === 'legendary' ? { left: 2, max: 2 } : { left: 0, max: 0 });
    });
  }
});
