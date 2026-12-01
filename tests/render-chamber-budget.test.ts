/**
 * Chamber texture budget (SPEC §6.10, §10; M2_PLAN §3.8 `render-chamber-budget`). Owner: stream D.
 *
 * Resident chamber floor RenderTextures ≤ 48 MB: a bake LRU of 2 covers backtracking (A → B → A) only while both bakes
 * fit; otherwise it drops to LRU 1 for that pair, destroying the older bake BEFORE the new one is created. The LRU never
 * survives a context loss. The chunk plan (what MapView.bake creates) is pure, so every fixture chamber's cost is checked
 * here: a 1 × 1 chamber at res 1.5 makes two fit (LRU 2), two 2 × 1 chambers do not (LRU 1).
 */
import { describe, expect, it } from 'vitest';
import { BakeLru, CHAMBER_RT_BUDGET_MB, LRU_MAX, MB } from '../src/render/map/bakeLru';
import { chamberChunkPlan, chunkBytes, FAR_CHUNK_RES, planBytes } from '../src/render/map/chunks';
import { planOuterZone } from '../src/render/map/outerPlan';
import { createArenaMap } from '../src/sim/arena';
import { roomMap } from '../src/sim/dungeon/stamp';
import { fixtureLayout } from './fixtures/layouts';

interface E { key: string; bytes: number; countsDrop?: boolean }

function lruWithLog(budgetMB = CHAMBER_RT_BUDGET_MB): { lru: BakeLru<E>; log: string[] } {
  const log: string[] = [];
  const lru = new BakeLru<E>((e) => log.push(`destroy ${e.key}`), LRU_MAX, budgetMB * MB);
  return { lru, log };
}

/** What MapView.bake does for a miss: reserve, then create (logged), then add. */
function bake(l: { lru: BakeLru<E>; log: string[] }, key: string, mb: number): E {
  const hit = l.lru.get(key);
  if (hit) { l.log.push(`reuse ${key}`); return hit; }
  l.lru.reserve(mb * MB);
  l.log.push(`create ${key}`);
  const e = { key, bytes: mb * MB };
  l.lru.add(e);
  return e;
}

describe('chamber bake LRU', () => {
  it('LRU 2 within the budget: A → B → A reuses A (0 ms), no drop', () => {
    const l = lruWithLog();
    bake(l, 'A', 19.1); bake(l, 'B', 19.1); bake(l, 'A', 19.1);
    expect(l.log).toEqual(['create A', 'create B', 'reuse A']);
    expect(l.lru.size).toBe(2);
    expect(l.lru.bytes).toBeLessThanOrEqual(CHAMBER_RT_BUDGET_MB * MB);
    expect(l.lru.drops).toBe(0);
  });

  it('a third chamber evicts the least recently used (capacity, not a budget drop)', () => {
    const l = lruWithLog();
    bake(l, 'A', 19.1); bake(l, 'B', 19.1); bake(l, 'A', 19.1); bake(l, 'C', 19.1);
    expect(l.log).toEqual(['create A', 'create B', 'reuse A', 'destroy B', 'create C']);
    expect(l.lru.entries.map((e) => e.key)).toEqual(['A', 'C']);
    expect(l.lru.drops).toBe(0);
    expect(l.lru.evictions).toBe(1);
  });

  it('LRU 2 → 1 above the budget: the older bake is destroyed before the new one is created, counted as a drop', () => {
    const l = lruWithLog();
    bake(l, 'A', 26.4); bake(l, 'B', 26.4);
    expect(l.log).toEqual(['create A', 'destroy A', 'create B']);
    expect(l.lru.size).toBe(1);
    expect(l.lru.drops).toBe(1);
    // Resident bytes never exceed the budget at any point (the new bake is created after the eviction).
    expect(l.lru.bytes).toBeLessThanOrEqual(CHAMBER_RT_BUDGET_MB * MB);
  });

  it('only a chamber pair counts a drop: the backdrop arena (countsDrop false) evicted for a chamber, or a chamber for it, does not (QA Q16)', () => {
    const l = lruWithLog();
    l.lru.reserve(27 * MB, false);
    l.lru.add({ key: 'arena', bytes: 27 * MB, countsDrop: false });
    bake(l, 'big', 26.4);
    expect(l.log).toEqual(['destroy arena', 'create big']);
    expect(l.lru.drops).toBe(0);
    expect(l.lru.evictions).toBe(1);
    l.lru.reserve(27 * MB, false);                        // back to the title: the arena evicts the chamber
    expect(l.log[l.log.length - 1]).toBe('destroy big');
    expect(l.lru.drops).toBe(0);
    // Two chambers over budget still count.
    bake(l, 'A', 26.4); bake(l, 'B', 26.4);
    expect(l.lru.drops).toBe(1);
  });

  it('a bake larger than the whole budget evicts everything and is still made (the Vigil probe measures it, Inc 3)', () => {
    const l = lruWithLog();
    bake(l, 'A', 19.1); bake(l, 'V', 60);
    expect(l.log).toEqual(['create A', 'destroy A', 'create V']);
    expect(l.lru.size).toBe(1);
  });

  it('never survives a context loss: clear() destroys every resident bake', () => {
    const l = lruWithLog();
    bake(l, 'A', 19.1); bake(l, 'B', 19.1);
    l.lru.clear();
    expect(l.log.slice(-2).sort()).toEqual(['destroy A', 'destroy B']);
    expect(l.lru.size).toBe(0);
    expect(l.lru.bytes).toBe(0);
    bake(l, 'A', 19.1);
    expect(l.log[l.log.length - 1]).toBe('create A');
  });
});

describe('chamber chunk plans (what MapView.bake creates)', () => {
  const res = 1.5;
  it('every fixture chamber: 1 × 1 rooms fit twice in 48 MB (LRU 2), 2 × 1 rooms alone ≤ 48 MB but not as a pair (LRU 1)', () => {
    let one = 0, two = 0;
    for (const n of [1, 2, 3] as const) {
      const l = fixtureLayout(n);
      for (const r of l.rooms) {
        const m = roomMap(l, r.id);
        const cells = chamberChunkPlan(m, planOuterZone(m), res);
        const bytes = planBytes(cells);
        expect(cells.length).toBeGreaterThan(0);
        for (const c of cells) expect(c.bytes).toBe(chunkBytes(c.full ? res : Math.max(0.5, res * FAR_CHUNK_RES)));
        if (r.cells.w === 1 && r.cells.h === 1) { one = Math.max(one, bytes); expect(2 * bytes).toBeLessThanOrEqual(CHAMBER_RT_BUDGET_MB * MB); }
        else { two = Math.max(two, bytes); expect(bytes).toBeLessThanOrEqual(CHAMBER_RT_BUDGET_MB * MB); }
      }
    }
    expect(one).toBeGreaterThan(10 * MB);
    expect(two).toBeGreaterThan(one);
    expect(2 * two).toBeGreaterThan(CHAMBER_RT_BUDGET_MB * MB);
    // A 1 × 1 chamber and a 2 × 1 chamber still fit together.
    expect(one + two).toBeLessThanOrEqual(CHAMBER_RT_BUDGET_MB * MB);
    // Replay a backtrack through a 2 × 1 room pair with the real costs: LRU 1 for that pair.
    const lg = lruWithLog();
    bake(lg, 'big1', two / MB); bake(lg, 'big2', two / MB);
    expect(lg.lru.drops).toBe(1);
  });

  it('the chunk plan reaches the rock ring and never bakes empty space far from the map', () => {
    const l = fixtureLayout(1);
    const m = roomMap(l, l.entry);
    const cells = chamberChunkPlan(m, planOuterZone(m), res);
    expect(cells.filter((c) => c.full).length).toBeGreaterThan(cells.length / 2);
    expect(cells.length).toBeLessThanOrEqual(12);
    // The M1 arena (no Ossuary) still plans its Inc 1 bake (≈ 27 MB at res 1.5) — the chamber budget is not applied
    // to the courtyard's single resident bake.
    const a = createArenaMap();
    expect(planBytes(chamberChunkPlan(a, planOuterZone(a), res))).toBeLessThanOrEqual(CHAMBER_RT_BUDGET_MB * MB);
  });
});
