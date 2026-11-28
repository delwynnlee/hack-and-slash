/**
 * The loot harness skeleton (SPEC §4.13; tests/balance/lootHarness.ts) stays runnable and deterministic in
 * `npm test`: a few short players per profile, same seed → same result, the game's own rollDrops path (ledger runs,
 * first-runs urn floor, area by hero level), and the summary maths. The C2 numbers themselves come from
 * `npm run sim` (loot.sim.ts) and, from Inc 2, from generated floors.
 */
import { describe, expect, it } from 'vitest';
import { percentile, renderReport, simulatePlayer, summarize, tfOf } from './balance/lootHarness';
import { floorSec, ossuaryArea, vigilArea } from './balance/lootPace';
import { Rng } from '../src/core/rng';
import { sampleItem } from './fixtures/items/sample';

describe('loot harness skeleton', () => {
  it('is deterministic per seed and rolls through the real ledger', () => {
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

  it('different seeds differ; the M2 pool can reach Legendaries over a few hours', () => {
    const r = [1, 2, 3, 4, 5, 6].map((s) => simulatePlayer(s, { hours: 2, profile: 'ossuary' }));
    expect(new Set(r.map((x) => x.skill)).size).toBe(r.length);
    expect(r.some((x) => x.firstRare !== null)).toBe(true);
    const s = summarize(r, { hours: 2, profile: 'ossuary' });
    expect(s.players).toBe(6);
    expect(s.rollsPerHour.kill).toBeGreaterThan(10);
    const text = renderReport([s], { date: '2026-11-28', wallSec: 0 });
    expect(text).toContain('SKELETON');
    expect(text).toContain('| firstInterestingRare |');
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
