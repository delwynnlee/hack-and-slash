/**
 * The loot harness v1 (SPEC §4.13; tests/balance/lootHarness.ts) stays runnable and deterministic in `npm test`: short
 * players per profile, same seed → same result, the game's own rollDrops path on real layouts (keys, rosters, chests, the
 * urn, the secret), the C7 proxy and session bookkeeping, the calibration seam (lootPace.ts) and the summary maths. The
 * numbers themselves come from `npm run sim` (loot.sim.ts → docs/LOOT_REPORT.md) and the loot-ci guard.
 */
import { describe, expect, it } from 'vitest';
import { fallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { Rng } from '../src/core/rng';
import { fixedLayouts, generatorLayouts, percentile, renderReport, simulatePlayer, summarize, tfOf, walkOrder } from './balance/lootHarness';
import { FALLBACK_ROLE_SEC, adaptRoleSeconds, floorSec, ossuaryArea, roleSeconds, vigilArea } from './balance/lootPace';
import { sampleItem } from './fixtures/items/sample';

describe('loot harness v1', () => {
  it('is deterministic per seed and rolls through the real ledger (courtyard first, then real Ossuary floors)', () => {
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

  it('an Ossuary expedition walks every regular room of the real layouts: kills, elites, chests, the urn once, 3 floors', () => {
    // Record the layouts the harness actually walks (the real generator since stream B landed), so the kill count is
    // checked against the rosters of those floors rather than the W0 authored floors.
    const used: import('../src/sim/dungeon/types').DungeonLayout[] = [];
    const spy: import('./balance/lootHarness').LayoutSource = (s, d, f) => { const l = generatorLayouts(s, d, f); used.push(l); return l; };
    const r = simulatePlayer(7, { hours: 0.3, profile: 'ossuary', layouts: spy });
    expect(r.expeditions).toBeGreaterThanOrEqual(1);
    expect(r.floors.slice(0, 3).map((f) => [f.descent, f.floor])).toEqual([[1, 1], [1, 2], [1, 3]]);
    const kills = used.slice(0, 3).map((l) => l.rooms.reduce((a, room) => a + (room.encounter?.packs.reduce((s, p) => s + p.defs.length, 0) ?? 0), 0));
    expect(r.floors.slice(0, 3).map((f) => f.kills)).toEqual(kills);
    expect(r.floors[0].elites).toBeGreaterThanOrEqual(1);
    expect(r.floors[0].chests).toBeGreaterThanOrEqual(1);
    expect(r.rollsBySource.urn).toBe(r.expeditions); // one opening urn per expedition
    expect(r.sessions).toHaveLength(r.expeditions);
    expect(r.sessions[0].sec).toBeCloseTo(r.floors[0].sec + r.floors[1].sec, 6);
    // Inc 2: no Vigil; completing floor 3 unlocks the next Descent.
    expect(r.rollsBySource.boss ?? 0).toBe(0);
    if (r.expeditions > 1) expect(r.floors[3].descent).toBe(2);
    expect(r.report.anchorRare + r.report.anchorLegendary).toBe(0); // anchors off by default
  });

  it('different seeds differ; the C7 proxy and the session guarantees are computed', () => {
    const r = [1, 2, 3, 4, 5, 6].map((s) => simulatePlayer(s, { hours: 1, profile: 'ossuary' }));
    expect(new Set(r.map((x) => x.skill)).size).toBe(r.length);
    const s = summarize(r, { hours: 1, profile: 'ossuary' });
    expect(s.players).toBe(6);
    expect(s.pool).toBe('inc2');
    expect(s.rollsPerHour.kill).toBeGreaterThan(10);
    expect(s.floors).toBeGreaterThan(10);
    expect(s.floorC7).toBeGreaterThan(0);
    expect(s.floorC7).toBeGreaterThanOrEqual(Math.max(s.floorMixed, s.floorCompeting));
    expect(s.floorEliteAndChest).toBe(1);
    expect(s.legendaryPerHour).toBe(0); // pool inc2: no named item
    const text = renderReport([s], { date: '2026-12-04', wallSec: 0, paceSource: 'fallback', layoutSource: 'test' });
    expect(text).toContain('report v1');
    expect(text).toContain('| firstInterestingRare |');
    expect(text).toContain('C7 decision candidate');
  });

  it('the M2 end-state preview (pool inc4, anchors and the Vigil on) still runs', () => {
    const r = simulatePlayer(3, { hours: 1.5, profile: 'ossuary', pool: 'inc4', anchors: true, vigil: true });
    expect(r.rollsBySource.boss).toBeGreaterThan(0);
  });

  it('layouts: the generator cache is keyed by run seed mod 300; a fixed list picks by floor index', () => {
    expect(generatorLayouts(5, 1, 2)).toBe(generatorLayouts(305, 1, 2));
    const list = [fallbackLayout(1, 2, 1), fallbackLayout(2, 3, 3)];
    expect(fixedLayouts(list)(9, 1, 3).floor).toBe(3);
    expect(walkOrder(fallbackLayout(0, 1, 1)).some((r) => r.role === 'secret')).toBe(false);
    expect(walkOrder(fallbackLayout(0, 1, 1))[0].role).toBe('entry');
  });

  it('pace calibration seam: B\'s table shapes are accepted, the fallback is the SPEC constants', () => {
    expect(adaptRoleSeconds({ combat: 30, elite: 50 })).toEqual({ combat: 30, elite: 50 });
    expect(adaptRoleSeconds({ clearSec: { combat: { mean: 28 }, transit: { p50: 9 } } })).toEqual({ combat: 28, transit: 9 });
    expect(adaptRoleSeconds({ elite: 50 })).toBeNull();
    expect(adaptRoleSeconds(42)).toBeNull();
    expect(FALLBACK_ROLE_SEC.combat).toBeCloseTo(6 + 3.5 * 6.5, 10);
    expect(roleSeconds().sec.combat).toBeGreaterThan(0);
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
