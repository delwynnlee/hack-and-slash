import { describe, expect, it } from 'vitest';
import { DEFAULT_GOVERNOR, ResolutionGovernor, STEP_GAIN_REQUIRED } from '../src/render/governor';

const GOOD = 1 / 60;
const SLOW = 1 / 30;

/** Feed `seconds` of frames, `missEvery`-th of them slow (0 = none). Returns seconds until the first change, or -1. */
function run(g: ResolutionGovernor, seconds: number, missEvery: number): number {
  let t = 0, i = 0;
  while (t < seconds) {
    const slow = missEvery > 0 && i % missEvery === 0;
    const dt = slow ? SLOW : GOOD;
    t += dt;
    i++;
    if (g.sample(dt)) return t;
  }
  return -1;
}

describe('ResolutionGovernor', () => {
  it('stays at full resolution while frames fit the budget', () => {
    const g = new ResolutionGovernor();
    expect(run(g, 30, 0)).toBe(-1);
    expect(g.scale).toBe(1);
    // Occasional single misses (≈ 3 %) are tolerated.
    expect(run(g, 30, 30)).toBe(-1);
    expect(g.scale).toBe(1);
  });

  it('steps down after ~2 s of p90 over budget, one level at a time', () => {
    const g = new ResolutionGovernor();
    const t = run(g, 10, 3);
    expect(t).toBeGreaterThan(1.8);
    expect(t).toBeLessThan(2.5);
    expect(g.scale).toBe(DEFAULT_GOVERNOR.levels[1]);
    const t2 = run(g, 10, 3);
    expect(t2).toBeGreaterThan(1.8);
    expect(g.scale).toBe(DEFAULT_GOVERNOR.levels[2]);
    // Bottom level holds (the steps helped: 33 % misses above, 17 % here, still over the 10 % line).
    expect(run(g, 20, 6)).toBe(-1);
    expect(g.scale).toBe(0.7);
  });

  it('steps back up only after ~6 s of headroom', () => {
    const g = new ResolutionGovernor();
    run(g, 10, 2);
    expect(g.level).toBe(1);
    const t = run(g, 20, 0);
    expect(t).toBeGreaterThanOrEqual(6);
    expect(t).toBeLessThan(6.6);
    expect(g.level).toBe(0);
  });

  it('backs off when a step up fails again quickly (no fast oscillation)', () => {
    const g = new ResolutionGovernor();
    run(g, 10, 2); // down to 1
    run(g, 20, 0); // up to 0 after 6 s
    expect(g.level).toBe(0);
    run(g, 10, 2); // fails again within 12 s: down, wait doubles
    expect(g.level).toBe(1);
    expect(g.stepUpWait).toBe(12);
    const t = run(g, 30, 0);
    expect(t).toBeGreaterThanOrEqual(12);
    expect(g.level).toBe(0);
    // Over any 60 s of alternating load the level changes at most a handful of times.
    const g2 = new ResolutionGovernor();
    let changes = 0, time = 0;
    for (let k = 0; k < 20; k++) {
      for (const miss of [2, 0]) {
        let tt = 0, i = 0;
        while (tt < 3) { const dt = miss && i % miss === 0 ? SLOW : GOOD; tt += dt; time += dt; i++; if (g2.sample(dt)) changes++; }
      }
    }
    expect(time).toBeGreaterThan(110);
    expect(changes).toBeLessThanOrEqual(8);
  });

  it('ignores pauses (backgrounded tab) and invalid intervals', () => {
    const g = new ResolutionGovernor();
    for (let i = 0; i < 20; i++) expect(g.sample(2)).toBe(false);
    expect(g.sample(0)).toBe(false);
    expect(g.sample(Number.NaN)).toBe(false);
    expect(g.scale).toBe(1);
  });

  it('can be disabled (automated tests) and then always reports full scale', () => {
    const g = new ResolutionGovernor();
    run(g, 10, 2);
    expect(g.scale).toBeLessThan(1);
    g.setEnabled(false);
    expect(g.scale).toBe(1);
    expect(run(g, 10, 2)).toBe(-1);
    expect(g.scale).toBe(1);
  });

  /** Feed `seconds` of frames whose miss rate depends on the current level: every `missEvery[level]`-th is slow. */
  function runByLevel(g: ResolutionGovernor, seconds: number, missEvery: number[]): number[] {
    const changes: number[] = [];
    let t = 0;
    const counters = missEvery.map(() => 0);
    while (t < seconds) {
      const lv = g.level;
      const k = missEvery[lv];
      const slow = k > 0 && counters[lv]++ % k === 0;
      const dt = slow ? SLOW : GOOD;
      t += dt;
      if (g.sample(dt)) changes.push(g.level);
    }
    return changes;
  }

  it('undoes steps that do not reduce misses and never goes below that level again (iPhone 2026-11-28)', () => {
    const g = new ResolutionGovernor();
    // 12.5 % misses at every resolution: the cost is not pixels.
    const changes = runByLevel(g, 40, [8, 8, 8]);
    expect(changes.slice(0, 2)).toEqual([1, 2]); // the noisy window still triggers the first steps…
    expect(g.level).toBe(0); // …but both are undone once measured
    expect(g.lowestAllowed).toBe(0);
    expect(g.missRate(0)).toBeGreaterThan(0.1);
    // Locked at full resolution: another minute of the same load changes nothing.
    expect(runByLevel(g, 60, [8, 8, 8])).toEqual([]);
    expect(g.scale).toBe(1);
  });

  it('keeps a step that cuts misses by at least a quarter', () => {
    const g = new ResolutionGovernor();
    // 20 % misses at full resolution, 5 % one level down (a genuinely GPU-bound load).
    runByLevel(g, 30, [5, 20, 20]);
    expect(g.level).toBe(1);
    expect(g.lowestAllowed).toBe(2);
    expect(g.missRate(1)).toBeLessThan(g.missRate(0) * STEP_GAIN_REQUIRED);
  });

  it('an undo marks itself (for the playtest report) and reset() clears the lock', () => {
    const g = new ResolutionGovernor();
    let undoSeen = false;
    let t = 0, i = 0;
    while (t < 30) {
      const dt = i++ % 8 === 0 ? SLOW : GOOD;
      t += dt;
      if (g.sample(dt) && g.undone) undoSeen = true;
    }
    expect(undoSeen).toBe(true);
    g.reset();
    expect(g.lowestAllowed).toBe(DEFAULT_GOVERNOR.levels.length - 1);
    expect(g.undone).toBe(false);
    expect(Number.isNaN(g.missRate(0))).toBe(true);
  });
});
