import { describe, expect, it } from 'vitest';
import { DEFAULT_GOVERNOR, ResolutionGovernor } from '../src/render/governor';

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
    // Bottom level holds.
    expect(run(g, 10, 2)).toBe(-1);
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
});
