import { describe, expect, it } from 'vitest';
import { BakeScheduler, type BakeJob } from '../src/audio/engine/BakeScheduler';
import { CRIT_LAYER_VOLUME, HEAVY_KILL_LAYER_VOLUME, HEAVY_LAYER_VOLUME, routeFx, type FxSink } from '../src/audio/engine/fxRouting';
import type { FxEvent } from '../src/sim/types';

type Call = [string, { x: number; y: number } | undefined, number, number];
function sink(): FxSink & { calls: Call[] } {
  const calls: Call[] = [];
  return { calls, play: (id, pos, volume, pitch) => { calls.push([id, pos, volume, pitch]); } };
}

const hit = (over: Partial<Extract<FxEvent, { type: 'hit' }>>): FxEvent => ({
  type: 'hit', pos: { x: 1, y: 2 }, targetId: 2, sourceId: 1, amount: 10, damageType: 'physical',
  crit: false, blocked: false, killed: false, heavy: false, dir: { x: 1, y: 0 }, ...over,
});

describe('routeFx', () => {
  it('plays sfx events with their position, volume and pitch', () => {
    const s = sink();
    routeFx([
      { type: 'sfx', id: 'hit_flesh', pos: { x: 3, y: 4 } },
      { type: 'sfx', id: 'rage_full', volume: 0.5, pitch: 1.2 },
    ], s);
    expect(s.calls).toEqual([
      ['hit_flesh', { x: 3, y: 4 }, 1, 1],
      ['rage_full', undefined, 0.5, 1.2],
    ]);
  });

  it('clamps nonsense volume and pitch', () => {
    const s = sink();
    routeFx([
      { type: 'sfx', id: 'slam', volume: 9, pitch: 100 },
      { type: 'sfx', id: 'slam', volume: -1, pitch: 0 },
      { type: 'sfx', id: 'slam', volume: Number.NaN, pitch: 0.01 },
    ], s);
    expect(s.calls.map((c) => [c[2], c[3]])).toEqual([[2, 4], [1, 1], [1, 0.25]]);
  });

  it('layers a sub thump under unblocked heavy hits and a transient on crits', () => {
    const s = sink();
    routeFx([
      hit({ heavy: true }),
      hit({ heavy: true, killed: true }),
      hit({ heavy: true, blocked: true }),
      hit({ crit: true }),
      hit({}),
    ], s);
    expect(s.calls).toEqual([
      ['layer_heavy', { x: 1, y: 2 }, HEAVY_LAYER_VOLUME, 1],
      ['layer_heavy', { x: 1, y: 2 }, HEAVY_KILL_LAYER_VOLUME, 1],
      ['layer_crit', { x: 1, y: 2 }, CRIT_LAYER_VOLUME, 1],
    ]);
  });

  it('ignores deaths, announcements and visual-only events', () => {
    const s = sink();
    routeFx([
      { type: 'death', entityId: 1, pos: { x: 0, y: 0 }, rig: 'husk', overkill: true, dir: { x: 1, y: 0 } },
      { type: 'announce', text: 'Wave 1', style: 'wave' },
      { type: 'shake', intensity: 0.5, duration: 0.2 },
      { type: 'haptic', pattern: 'heavy' },
    ], s);
    expect(s.calls).toEqual([]);
  });
});

/** A job that needs `steps` calls and records them. */
function job(key: string, steps: number, log: string[]): BakeJob {
  let n = 0;
  return { key, step: () => { log.push(key); return ++n >= steps; } };
}

function harness(budgetMs: number) {
  let clock = 0;
  const deferred: (() => void)[] = [];
  const s = new BakeScheduler({
    budgetMs, gapMs: 8,
    now: () => clock,
    defer: (fn) => { deferred.push(fn); },
  });
  return {
    s, deferred,
    tick: (ms: number) => { clock += ms; },
    runDeferred: () => { const fns = deferred.splice(0); for (const fn of fns) fn(); },
  };
}

describe('BakeScheduler', () => {
  it('runs jobs in FIFO order across slices bounded by the time budget', () => {
    const h = harness(4);
    const log: string[] = [];
    const costly = (key: string, steps: number): BakeJob => {
      const inner = job(key, steps, log);
      return { key, step: () => { h.tick(2); return inner.step(); } };
    };
    h.s.enqueue(costly('a', 3));
    h.s.enqueue(costly('b', 1));
    expect(h.deferred).toHaveLength(1);
    h.runDeferred();
    expect(log).toEqual(['a', 'a']);
    h.runDeferred();
    expect(log).toEqual(['a', 'a', 'a', 'b']);
    expect(h.s.pending).toBe(0);
    expect(h.deferred).toHaveLength(0);
  });

  it('schedules at most one pending slice', () => {
    const h = harness(4);
    const log: string[] = [];
    h.s.enqueue(job('a', 1, log));
    h.s.enqueue(job('b', 1, log));
    h.s.enqueue(job('c', 1, log));
    expect(h.deferred).toHaveLength(1);
    h.runDeferred();
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('flush(key) completes a queued job synchronously and keeps the rest in order', () => {
    const h = harness(4);
    const log: string[] = [];
    h.s.enqueue(job('a', 2, log));
    h.s.enqueue(job('b', 3, log));
    h.s.enqueue(job('c', 1, log));
    expect(h.s.has('b')).toBe(true);
    expect(h.s.flush('b')).toBe(true);
    expect(log).toEqual(['b', 'b', 'b']);
    expect(h.s.has('b')).toBe(false);
    expect(h.s.flush('b')).toBe(false);
    h.runDeferred();
    expect(log).toEqual(['b', 'b', 'b', 'a', 'a', 'c']);
  });

  it('pause() stops slices until resume(); flushAll() finishes everything', () => {
    const h = harness(4);
    const log: string[] = [];
    h.s.enqueue(job('a', 1, log));
    h.s.pause();
    h.runDeferred();
    expect(log).toEqual([]);
    h.s.resume();
    h.runDeferred();
    expect(log).toEqual(['a']);
    h.s.enqueue(job('b', 2, log));
    h.s.enqueue(job('c', 2, log));
    h.s.flushAll();
    expect(log).toEqual(['a', 'b', 'b', 'c', 'c']);
    expect(h.s.pending).toBe(0);
    h.s.enqueue(job('d', 1, log));
    h.s.clear();
    h.runDeferred();
    expect(log).toEqual(['a', 'b', 'b', 'c', 'c']);
  });
});
