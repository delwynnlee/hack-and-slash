/**
 * The loot harness v2 (SPEC §4.13; tests/balance/lootHarness.ts) stays runnable and deterministic in `npm test`: short
 * players per profile, same seed → same result, the game's own rollDrops path on generator layouts (keys, rosters,
 * chests, the urn and the secret’s keeper pack when discovered), the C7 proxy and session bookkeeping, the calibration seam (lootPace.ts) and
 * the summary maths. The numbers themselves come from `npm run sim` (loot.sim.ts → docs/LOOT_REPORT.md) and loot-ci.
 */
import { describe, expect, it } from 'vitest';
import { fallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { Rng } from '../src/core/rng';
import {
  C2_BANDS, c2Verdict, fixedLayouts, generatorLayouts, itemRollsPerFloor, modelReading, parityDescent, percentile, provisionalTags, renderReport, simulatePlayer,
  summarize, tfOf, walkOrder,
} from './balance/lootHarness';
import type { LayoutSource } from './balance/lootHarness';
import type { DungeonLayout } from '../src/sim/dungeon/types';
import {
  DUNGEON_PACE_EXPORT, FALLBACK_PACE, MEAN_COMBAT_BUDGET, combatSec, floorSec, generatorCombatBudget, ossuaryArea,
  resolvePace, roleSeconds, specCombatSec, vigilArea,
} from './balance/lootPace';
import { sampleItem } from './fixtures/items/sample';

/** Kills on a full clear, including a reliquary's keepers only when the player finds the hatch. */
function rosterSize(layout: DungeonLayout, foundSecret: boolean): number {
  const rooms = layout.rooms.filter(room => room.role !== 'boss' && (room.role !== 'secret' || foundSecret));
  return rooms.reduce((kills, room) => kills + (room.encounter?.packs.reduce((n, pack) => n + pack.defs.length, 0) ?? 0), 0);
}

describe('loot harness v2', () => {
  it('is deterministic per seed and rolls through the real ledger (courtyard first, then generator Ossuary floors)', () => {
    const a = simulatePlayer(4, { hours: 0.5, profile: 'courtyardFirst', pool: 'inc1' });
    const b = simulatePlayer(4, { hours: 0.5, profile: 'courtyardFirst', pool: 'inc1' });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.courtyardRuns).toBeGreaterThanOrEqual(2);
    expect(a.expeditions).toBeGreaterThanOrEqual(1);
    expect(a.rollsBySource.urn).toBeGreaterThanOrEqual(a.courtyardRuns);
    expect(a.report.byRarity.legendary).toBe(0); // pool inc1 has no named item
    expect(a.level).toBeGreaterThan(1);
    expect(a.currency.ash).toBeGreaterThan(0);
  });

  it('an Ossuary expedition walks every regular room of the layouts it is given: kills, elites, chests, the urn once, 3 floors', () => {
    // The expected rosters come from the SAME layouts the player walked (recorded from the default generator source),
    // including each secret encounter only on discovery.
    const walked: DungeonLayout[] = [];
    const layouts: LayoutSource = (seed, d, f) => { const l = generatorLayouts(seed, d, f); walked.push(l); return l; };
    const r = simulatePlayer(7, { hours: 0.3, profile: 'ossuary', layouts });
    expect(r.expeditions).toBeGreaterThanOrEqual(1);
    expect(r.floors.slice(0, 3).map((f) => [f.descent, f.floor])).toEqual([[1, 1], [1, 2], [1, 3]]);
    expect(walked.slice(0, 3).map((l) => l.floor)).toEqual([1, 2, 3]);
    expect(r.floors.slice(0, 3).map((f) => f.kills)).toEqual(walked.slice(0, 3).map((layout, i) => rosterSize(layout, r.floors[i].secret)));
    expect(r.floors[0].elites).toBeGreaterThanOrEqual(1);
    expect(r.floors[0].chests).toBeGreaterThanOrEqual(1);
    expect(r.rollsBySource.urn).toBe(r.expeditions); // one opening urn per expedition
    expect(r.sessions).toHaveLength(r.expeditions);
    expect(r.sessions[0].sec).toBeCloseTo(r.floors[0].sec + r.floors[1].sec, 6);
    // Inc 2: no Vigil; completing floor 3 unlocks the next Descent.
    expect(r.rollsBySource.boss ?? 0).toBe(0);
    if (r.expeditions > 1) expect(r.floors[3].descent).toBe(2);
    // Anchors are live (ANCHORS_LIVE) but not yet due in 18 min (the Rare anchor time is ≥ 22 min); pool inc2: no Legendary one.
    expect(r.report.anchorRare + r.report.anchorLegendary).toBe(0);
  });

  it('rolls the keepers as normal kills only on a discovered reliquary', () => {
    const layouts = ([1, 2, 3] as const).map(floor => generatorLayouts(5, 1, floor));
    const skippedAndFound = new Set<boolean>();
    for (const seed of [1, 2, 3, 4]) {
      const player = simulatePlayer(seed, { hours: 0.6, profile: 'ossuary', layouts: fixedLayouts(layouts) });
      for (const floor of player.floors) {
        if (floor.floor === 1) continue;
        const layout = layouts[floor.floor - 1];
        const regularKills = rosterSize(layout, false);
        expect(rosterSize(layout, true) - regularKills).toBe(3);
        expect(floor.kills - regularKills).toBe(floor.secret ? 3 : 0);
        skippedAndFound.add(floor.secret);
      }
    }
    expect(skippedAndFound).toEqual(new Set([false, true]));
  });

  it('a fixed layout list (the authored floors) is walked roster for roster', () => {
    const authored = [1, 2, 3].map((f) => fallbackLayout(0, 1, f));
    const r = simulatePlayer(7, { hours: 0.3, profile: 'ossuary', layouts: fixedLayouts(authored) });
    expect(r.floors.slice(0, 3).map((f) => f.kills)).toEqual(authored.map((layout, i) => rosterSize(layout, r.floors[i].secret)));
  });

  it('different seeds differ; the C7 proxy and the session guarantees are computed', () => {
    // pool 'inc2' explicitly: no named item (independent of the lead's ACTIVE_POOL flip at the Inc 3 integration).
    const r = [1, 2, 3, 4, 5, 6].map((s) => simulatePlayer(s, { hours: 1, profile: 'ossuary', pool: 'inc2' }));
    expect(new Set(r.map((x) => x.skill)).size).toBe(r.length);
    const s = summarize(r, { hours: 1, profile: 'ossuary', pool: 'inc2' });
    expect(s.players).toBe(6);
    expect(s.pool).toBe('inc2');
    expect(s.rollsPerHour.kill).toBeGreaterThan(10);
    expect(s.floors).toBeGreaterThan(10);
    expect(s.floorC7).toBeGreaterThan(0);
    expect(s.floorC7).toBeGreaterThanOrEqual(Math.max(s.floorMixed, s.floorCompeting));
    expect(s.floorEliteAndChest).toBe(1);
    expect(s.legendaryPerHour).toBe(0); // pool inc2: no named item
    const text = renderReport([s], { date: '2026-12-04', wallSec: 0, paceSource: 'fallback', layoutSource: 'test' });
    expect(text).toContain('report v2');
    expect(text).toContain('## C2 (M2_PLAN §4.7)');
    expect(text).toContain('| firstInterestingRare |');
    expect(text).toContain('C7 decision candidate');
  });

  it('verdicts are tagged provisional on the W0 stub floors or the fallback pace (never presented as final evidence)', () => {
    expect(provisionalTags('w0', false)).toEqual(['stub floors', 'fallback pace']);
    expect(provisionalTags('a1b2c3', true)).toEqual([]);
    const s = summarize([1, 2].map((k) => simulatePlayer(k, { hours: 0.5, profile: 'ossuary', c7: false })), { hours: 0.5, profile: 'ossuary' });
    const tagged = renderReport([s], { date: 'd', wallSec: 0, paceSource: 'p', layoutSource: 'l', provisional: provisionalTags('w0', false) });
    const verdicts = tagged.split('\n').filter((l) => l.startsWith('- '));
    expect(verdicts.length).toBeGreaterThanOrEqual(8);
    for (const l of verdicts) expect(l.startsWith('- [stub floors, fallback pace] ')).toBe(true);
    expect(tagged).toContain('**PROVISIONAL:**');
    const final = renderReport([s], { date: 'd', wallSec: 0, paceSource: 'p', layoutSource: 'l', provisional: [] });
    expect(final).not.toContain('PROVISIONAL');
    expect(final.split('\n').filter((l) => l.startsWith('- [')).length).toBe(0);
  });

  it('sensitivities: the Descent held at hero-level parity, and a bag that offers above-level items again on level-up', () => {
    // parity: floor-3 elite / chest items (area + 1) must be equippable (required = ilvl − 3).
    expect(parityDescent({ unlocked: 5, level: 1 })).toBe(1);
    expect(parityDescent({ unlocked: 5, level: 5 })).toBe(2); // area(2, 3) = 7 → required 5
    expect(parityDescent({ unlocked: 1, level: 20 })).toBe(1); // never past the unlocked Descent
    expect(parityDescent({ unlocked: 5, level: 14 })).toBe(5);
    const base = simulatePlayer(11, { hours: 1, profile: 'ossuary' });
    const par = simulatePlayer(11, { hours: 1, profile: 'ossuary', descentPolicy: 'parity' });
    expect(par.floors.map((f) => f.descent).every((d, i) => d <= Math.max(1, base.floors[i]?.descent ?? 5))).toBe(true);
    expect(par.aboveLevel / par.items).toBeLessThan(base.aboveLevel / base.items);
    const bag = simulatePlayer(11, { hours: 1, profile: 'ossuary', bag: true });
    expect(bag.bagKept).toBeGreaterThan(0);
    expect(bag.bagOffered).toBeGreaterThan(0);
    expect(bag.bagOffered).toBeLessThanOrEqual(bag.bagKept);
    expect(base.bagKept + base.bagOffered).toBe(0); // the default model discards them
    const s = summarize([bag], { hours: 1, profile: 'ossuary', bag: true });
    expect([s.bag, s.descentPolicy]).toEqual([true, 'highest']);
    expect(s.descent30).not.toBeNull();
    // The generated reading names the best variant and says whether 80 % is reached.
    const g = summarize([base], { hours: 1, profile: 'ossuary' });
    const text = modelReading(g, [s]);
    expect(text).toMatch(/^Reading \(generated\): /);
    expect(text).toContain(Math.max(g.floorC7, s.floorC7) >= 0.8 ? 'model artefact' : 'still below 80 %');
    expect(itemRollsPerFloor(g)).toBeGreaterThan(1);
  });

  it('the M2 end-state preview (pool inc4, anchors and the Vigil on) still runs', () => {
    const r = simulatePlayer(3, { hours: 1.5, profile: 'ossuary', pool: 'inc4', anchors: true, vigil: true });
    expect(r.rollsBySource.boss).toBeGreaterThan(0);
  });

  it('harness v2 (pool inc3, anchors live, the Vigil): Legendaries drop, the Vigil gives Tears once, C2 verdict and tuning record render', () => {
    const opts = { hours: 1.5, profile: 'ossuary' as const, pool: 'inc3' as const, anchors: true, vigil: true, c7: false };
    const rs = [1, 2, 3, 4, 5, 6].map((k) => simulatePlayer(k, opts));
    expect(rs.every((r) => (r.rollsBySource.boss ?? 0) > 0)).toBe(true);
    expect(rs.every((r) => r.currency.tears === 2)).toBe(true); // first Vigil kill only (SPEC §4.1)
    expect(rs.some((r) => r.firstLegendary !== null)).toBe(true);
    const s = summarize(rs, opts);
    const v = c2Verdict(s);
    expect(typeof v.pass).toBe('boolean');
    expect(C2_BANDS.firstLegendary[1]).toEqual([46, 62]);
    const text = renderReport([s], {
      date: 'd', wallSec: 0, paceSource: 'p', layoutSource: 'l',
      tuning: { rows: [{ step: '1 (P10)', knob: 'rareMinArea', change: '4 → 5', ir: [1, 2, 3], leg: [4, 5, 6], fallbacks: 0 }], measuredOn: 'test' },
    });
    expect(text).toContain('| First Legendary |');
    expect(text).toContain('### Tuning record');
    expect(text).toContain('| 1 (P10) | rareMinArea | 4 → 5 | 1.0 / 2.0 / 3.0 | 4.0 / 5.0 / 6.0 | 0 |');
    expect(text).toMatch(/— \*\*(PASS|FAIL)\*\*/);
  });

  it('layouts: the generator cache is keyed by run seed mod 300; a fixed list picks by floor index', () => {
    expect(generatorLayouts(5, 1, 2)).toBe(generatorLayouts(305, 1, 2));
    const list = [fallbackLayout(1, 2, 1), fallbackLayout(2, 3, 3)];
    expect(fixedLayouts(list)(9, 1, 3).floor).toBe(3);
    expect(walkOrder(fallbackLayout(0, 1, 1)).some((r) => r.role === 'secret')).toBe(false);
    expect(walkOrder(fallbackLayout(0, 1, 1))[0].role).toBe('entry');
    const thirdFloor = generatorLayouts(5, 1, 3);
    const regular = walkOrder(thirdFloor);
    expect(regular).toHaveLength(thirdFloor.rooms.length - 2);
    expect(regular.map(room => room.id)).toContain(thirdFloor.antechamber);
    expect(regular.map(room => room.id)).not.toContain(thirdFloor.boss);
  });

  it('pace calibration seam: only B\'s DUNGEON_PACE export is read (bot seconds × humanPace); anything else throws', () => {
    // The shape of B's generated tests/balance/dungeonPace.ts (`DungeonPace`; values illustrative).
    const role = (firstSec: number) => ({ firstSec, firstP90: firstSec * 1.3, revisitSec: 2, n: 100 });
    const table = {
      bot: 'reactive', seeds: 64, humanPace: 1.3, floors: 128, botFloorSecP50: 121.5, botFloorSecP90: 143.2,
      roles: { entry: role(1.3), combat: role(11.8), elite: role(18.2), treasure: role(6.2), transit: role(4.4), font: role(1.9), exit: role(1.4), secret: role(1.7) },
    };
    expect(DUNGEON_PACE_EXPORT).toBe('DUNGEON_PACE');
    const ref = () => 5.75;
    const cal = resolvePace({ './dungeonPace.ts': { DUNGEON_PACE: table } }, ref);
    expect(cal.measured).toBe(true);
    expect(cal.sec.combat).toBeCloseTo(11.8 * 1.3, 10);
    expect(cal.sec.elite).toBeCloseTo(18.2 * 1.3, 10);
    expect(cal.sec.boss).toBeUndefined();
    expect(cal.combatRefBudget).toBe(5.75); // the generator sample's mean when B reports none
    expect(cal.source).toContain('calibrated');
    expect(resolvePace({ './dungeonPace.ts': { DUNGEON_PACE: { ...table, meanCombatBudget: 6.1 } } }, ref).combatRefBudget).toBe(6.1);
    // No file: the SPEC constants. A file without a fitting DUNGEON_PACE fails loudly (never a silent fallback).
    expect(resolvePace({})).toBe(FALLBACK_PACE);
    expect(FALLBACK_PACE.sec.combat).toBeCloseTo(6 + 3.5 * 6.5, 10);
    expect(FALLBACK_PACE.combatRefBudget).toBe(MEAN_COMBAT_BUDGET);
    expect(() => resolvePace({ './dungeonPace.ts': { DUNGEON_ROOM_SECONDS: table } }, ref)).toThrow(/exports no DUNGEON_PACE/);
    expect(() => resolvePace({ './dungeonPace.ts': { DUNGEON_PACE: { combat: 30, elite: 50 } } }, ref)).toThrow(/humanPace/);
    expect(() => resolvePace({ './dungeonPace.ts': { DUNGEON_PACE: { humanPace: 1.3, roles: { elite: role(18) } } } }, ref)).toThrow(/roles.combat/);
    expect(() => resolvePace({ './dungeonPace.ts': { DUNGEON_PACE: { ...table, roles: { ...table.roles, combat: { firstSec: -1 } } } } }, ref)).toThrow(/firstSec/);
    expect(() => resolvePace({ './dungeonPace.ts': { DUNGEON_PACE: { ...table, meanCombatBudget: 0 } } }, ref)).toThrow(/meanCombatBudget/);
    expect(roleSeconds().sec.combat).toBeGreaterThan(0);
  });

  it('a calibrated combat time is rescaled against the budget it was measured at, not the 6.5 [est]', () => {
    const at = (budget: number, cal?: number, ref?: number): number => combatSec(new Rng(9), budget, 1, cal, ref);
    // Measured 15.34 s at budget 5.75: a budget-5.75 room takes 15.34 s (× the same noise), a budget-8 room the formula's ratio more.
    expect(at(5.75, 15.34, 5.75) / at(5.75)).toBeCloseTo(15.34 / specCombatSec(5.75), 10);
    expect(at(8, 15.34, 5.75) / at(5.75, 15.34, 5.75)).toBeCloseTo(specCombatSec(8) / specCombatSec(5.75), 10);
    // The SPEC fallback is the plain formula (its combat seconds are at the 6.5 reference).
    expect(at(5, FALLBACK_PACE.sec.combat, FALLBACK_PACE.combatRefBudget)).toBeCloseTo(at(5), 10);
    // The generator's mean combat budget (W0 stub: the authored floors) is a real budget, not the [est].
    const g = generatorCombatBudget();
    expect(g).toBeGreaterThanOrEqual(3);
    expect(g).toBeLessThanOrEqual(12);
  });

  it('pace and area helpers (SPEC §5.5, §4.13)', () => {
    expect([1, 2, 3].map((f) => ossuaryArea(1, f))).toEqual([2, 3, 4]);
    expect([1, 2, 3].map((f) => ossuaryArea(5, f))).toEqual([14, 15, 16]);
    expect([1, 2, 3, 4, 5].map(vigilArea)).toEqual([5, 8, 11, 14, 16]);
    const rng = new Rng(7);
    const t = Array.from({ length: 400 }, () => floorSec(rng, 1, { combat: 4, elites: 1, chests: 1, secret: false }));
    const mean = t.reduce((a, b) => a + b, 0) / t.length;
    expect(mean / 60).toBeGreaterThan(3.5);
    expect(mean / 60).toBeLessThan(6.5);
  });

  it('percentile counts "never" as beyond the horizon; TF reads the equipped stat lines', () => {
    expect(percentile([1, 2, 3, null], 0.5)).toBe(2);
    expect(percentile([1, null, null, null], 0.5)).toBeNull();
    const ring = sampleItem('rareRingAboveLevel'); // Gilded T4 +9 % Treasure Find
    expect(tfOf({ ring1: ring })).toBeCloseTo(0.09, 10);
    expect(tfOf({})).toBe(0);
  });
});
