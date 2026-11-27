import { describe, expect, it } from 'vitest';
import { telegraphLook } from '../src/render/fx/telegraphLook';

describe('telegraph look (creative note 8)', () => {
  it('fills toward impact: the growing fill and the light-map glow strengthen with progress', () => {
    for (const heavy of [false, true]) {
      const a = telegraphLook(heavy, 'enemy', 0.1, 0);
      const b = telegraphLook(heavy, 'enemy', 0.8, 0);
      expect(b.fillA).toBeGreaterThan(a.fillA);
      expect(b.glowA).toBeGreaterThan(a.glowA);
      expect(a.fillA).toBeGreaterThan(a.baseA);
    }
  });

  it('is readable from the first frame: visible area, crisp rim, real light', () => {
    for (const heavy of [false, true]) {
      const l = telegraphLook(heavy, 'enemy', 0, 0);
      expect(l.baseA).toBeGreaterThanOrEqual(0.15);
      expect(l.rimA).toBeGreaterThanOrEqual(0.6);
      expect(l.rimW).toBeGreaterThanOrEqual(2);
      expect(l.glowA).toBeGreaterThanOrEqual(0.3);
    }
  });

  it('distinguishes heavy from normal at a glance (colour, rim, halo)', () => {
    const n = telegraphLook(false, 'enemy', 0.5, 1);
    const h = telegraphLook(true, 'enemy', 0.5, 1);
    expect(h.color).not.toBe(n.color);
    expect(h.edge).not.toBe(n.edge);
    expect(h.rimW).toBeGreaterThan(n.rimW);
    expect(h.double).toBe(true);
    expect(n.double).toBe(false);
    expect(h.halo).toBeGreaterThan(0);
    expect(n.halo).toBe(0);
  });

  it('flashes only in the last 10 % of the wind-up', () => {
    expect(telegraphLook(false, 'enemy', 0.85, 0).flash).toBe(0);
    expect(telegraphLook(false, 'enemy', 0.95, 0).flash).toBeCloseTo(0.5, 6);
    expect(telegraphLook(true, 'enemy', 1, 0).flash).toBeCloseTo(1, 6);
  });

  it('never exceeds full opacity', () => {
    for (let p = 0; p <= 1; p += 0.05) for (let t = 0; t < 3; t += 0.37) {
      const l = telegraphLook(true, 'enemy', p, t);
      for (const v of [l.baseA, l.fillA, l.rimA, l.halo, l.glowA]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});
