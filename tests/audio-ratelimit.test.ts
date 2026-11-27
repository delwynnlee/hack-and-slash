import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/audio/policy/rateLimiter';

describe('RateLimiter', () => {
  it('allows maxEvents inside one window and refuses the next', () => {
    const r = new RateLimiter(12, 1000);
    for (let i = 0; i < 12; i++) expect(r.tryAcquire(i * 10)).toBe(true);
    expect(r.tryAcquire(120)).toBe(false);
    expect(r.available(120)).toBe(0);
  });

  it('slides: units come back exactly one window after they were taken', () => {
    const r = new RateLimiter(3, 1000);
    expect(r.tryAcquire(0)).toBe(true);
    expect(r.tryAcquire(400)).toBe(true);
    expect(r.tryAcquire(800)).toBe(true);
    expect(r.tryAcquire(999)).toBe(false);
    expect(r.tryAcquire(1000)).toBe(true);
    expect(r.tryAcquire(1001)).toBe(false);
    expect(r.available(1400)).toBe(1);
    expect(r.available(5000)).toBe(3);
  });

  it('never allows more than maxEvents in any window over a long burst', () => {
    const r = new RateLimiter(12, 1000);
    const accepted: number[] = [];
    for (let t = 0; t < 5000; t += 7) if (r.tryAcquire(t)) accepted.push(t);
    for (let i = 0; i < accepted.length; i++) {
      const inWindow = accepted.filter((t) => t > accepted[i] - 1000 && t <= accepted[i]).length;
      expect(inWindow).toBeLessThanOrEqual(12);
    }
    // Throughput still reaches the cap: ~12 per second over 5 s.
    expect(accepted.length).toBeGreaterThanOrEqual(58);
  });

  it('charges multi-unit costs atomically', () => {
    const r = new RateLimiter(5, 1000);
    expect(r.tryAcquire(0, 2)).toBe(true);
    expect(r.tryAcquire(0, 2)).toBe(true);
    expect(r.available(0)).toBe(1);
    // A 2-unit request that does not fit consumes nothing.
    expect(r.tryAcquire(0, 2)).toBe(false);
    expect(r.available(0)).toBe(1);
    expect(r.tryAcquire(0, 1)).toBe(true);
    expect(r.tryAcquire(0, 9)).toBe(false);
  });

  it('treats non-positive costs as one unit and resets cleanly', () => {
    const r = new RateLimiter(2, 100);
    expect(r.tryAcquire(0, 0)).toBe(true);
    expect(r.available(0)).toBe(1);
    r.reset();
    expect(r.available(0)).toBe(2);
  });

  it('rejects an invalid capacity', () => {
    expect(() => new RateLimiter(0, 1000)).toThrow();
  });
});
