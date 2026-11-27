import { describe, expect, it } from 'vitest';
import { jitter, pickVariation } from '../src/audio/policy/variation';
import { VoiceLimiter } from '../src/audio/policy/voices';

function limiter(globalMax: number) {
  const stolen: string[] = [];
  const lim = new VoiceLimiter<string>(globalMax, (h) => stolen.push(h));
  const start = (key: string, perKey: number, prio: number, now: number, end: number, handle: string): boolean => {
    if (!lim.admit(key, perKey, prio, now)) return false;
    expect(lim.add(key, prio, now, end, handle)).toBe(true);
    return true;
  };
  return { lim, stolen, start };
}

describe('VoiceLimiter', () => {
  it('admits voices up to the per-key cap, then steals the oldest voice of that key', () => {
    const { lim, stolen, start } = limiter(24);
    expect(start('hit', 3, 1, 0.0, 10, 'a')).toBe(true);
    expect(start('hit', 3, 1, 0.1, 10, 'b')).toBe(true);
    expect(start('hit', 3, 1, 0.2, 10, 'c')).toBe(true);
    expect(stolen).toEqual([]);
    expect(start('hit', 3, 1, 0.3, 10, 'd')).toBe(true);
    expect(stolen).toEqual(['a']);
    expect(lim.countOf('hit')).toBe(3);
    expect(start('hit', 3, 1, 0.4, 10, 'e')).toBe(true);
    expect(stolen).toEqual(['a', 'b']);
  });

  it('per-key stealing never touches other keys', () => {
    const { lim, stolen, start } = limiter(24);
    start('swing', 4, 1, 0, 10, 'swing0');
    start('hit', 1, 1, 0.1, 10, 'hit0');
    start('hit', 1, 1, 0.2, 10, 'hit1');
    expect(stolen).toEqual(['hit0']);
    expect(lim.countOf('swing')).toBe(1);
    expect(lim.count).toBe(2);
  });

  it('prunes voices whose end time has passed without reporting them as stolen', () => {
    const { lim, stolen, start } = limiter(4);
    start('a', 4, 1, 0, 0.5, 'a0');
    start('a', 4, 1, 0, 2.0, 'a1');
    lim.prune(1.0);
    expect(lim.count).toBe(1);
    expect(stolen).toEqual([]);
    lim.prune(2.0);
    expect(lim.count).toBe(0);
  });

  it('at the global cap steals the oldest voice of the lowest priority', () => {
    const { lim, stolen, start } = limiter(3);
    start('cue', 4, 2, 0.0, 10, 'cue0');
    start('hit', 4, 1, 0.1, 10, 'hit0');
    start('hit', 4, 1, 0.2, 10, 'hit1');
    expect(start('swing', 4, 1, 0.3, 10, 'swing0')).toBe(true);
    expect(stolen).toEqual(['hit0']);
    // A cue outranks the remaining normal voices: the oldest normal voice goes, never the cue.
    expect(start('cue', 4, 2, 0.4, 10, 'cue1')).toBe(true);
    expect(stolen).toEqual(['hit0', 'hit1']);
    expect(lim.count).toBe(3);
  });

  it('rejects a newcomer when every playing voice outranks it', () => {
    const { lim, stolen, start } = limiter(2);
    start('cue', 4, 2, 0, 10, 'c0');
    start('cue', 4, 2, 0.1, 10, 'c1');
    expect(lim.admit('hit', 4, 1, 0.2)).toBe(false);
    expect(stolen).toEqual([]);
    expect(lim.count).toBe(2);
  });

  it('frees space by time before stealing anything', () => {
    const { stolen, start } = limiter(2);
    start('a', 4, 1, 0, 0.3, 'a0');
    start('a', 4, 1, 0, 5, 'a1');
    expect(start('b', 4, 1, 1, 5, 'b0')).toBe(true);
    expect(stolen).toEqual([]);
  });

  it('counts recent starts of a key inside a window', () => {
    const { lim, start } = limiter(8);
    start('hit', 4, 1, 1.0, 5, 'h0');
    start('hit', 4, 1, 1.02, 5, 'h1');
    start('hit', 4, 1, 1.2, 5, 'h2');
    expect(lim.recentCount('hit', 1.025, 0.03)).toBe(2);
    expect(lim.recentCount('hit', 1.21, 0.03)).toBe(1);
    expect(lim.recentCount('other', 1.21, 0.03)).toBe(0);
  });

  it('rejects keys with a zero cap and forgets everything on clear()', () => {
    const { lim, stolen, start } = limiter(4);
    expect(lim.admit('muted', 0, 1, 0)).toBe(false);
    start('a', 4, 1, 0, 10, 'a0');
    lim.clear();
    expect(lim.count).toBe(0);
    expect(stolen).toEqual([]);
  });

  it('forget() drops a voice by handle without reporting a steal', () => {
    const { lim, stolen, start } = limiter(4);
    start('a', 4, 1, 0, 10, 'a0');
    start('a', 4, 1, 0.1, 10, 'a1');
    expect(lim.forget('a0')).toBe(true);
    expect(lim.forget('a0')).toBe(false);
    expect(lim.countOf('a')).toBe(1);
    expect(stolen).toEqual([]);
  });

  it('add() reports failure when no slot is free', () => {
    const lim = new VoiceLimiter<number>(1);
    expect(lim.add('a', 1, 0, 1, 1)).toBe(true);
    expect(lim.add('b', 1, 0, 1, 2)).toBe(false);
  });
});

describe('pickVariation', () => {
  it('returns 0 for single-variation sounds', () => {
    expect(pickVariation(1, 0, 0.7)).toBe(0);
    expect(pickVariation(0, -1, 0.3)).toBe(0);
  });

  it('never repeats the previous variation and reaches every other one', () => {
    for (let count = 2; count <= 4; count++) {
      for (let last = 0; last < count; last++) {
        const seen = new Set<number>();
        for (let i = 0; i < 100; i++) {
          const v = pickVariation(count, last, i / 100);
          expect(v).not.toBe(last);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(count);
          seen.add(v);
        }
        expect(seen.size).toBe(count - 1);
      }
    }
  });

  it('treats an unknown previous variation as no constraint and clamps r', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) seen.add(pickVariation(4, -1, i / 40));
    expect(seen.size).toBe(4);
    expect(pickVariation(3, 0, 1)).toBe(2);
    expect(pickVariation(3, 2, -0.5)).toBe(0);
  });

  it('jitter maps [0, 1) symmetrically onto ±amount', () => {
    expect(jitter(2, 0)).toBe(-2);
    expect(jitter(2, 0.5)).toBe(0);
    expect(jitter(2, 0.75)).toBe(1);
  });
});
