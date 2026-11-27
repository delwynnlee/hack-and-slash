import { describe, expect, it } from 'vitest';
import { fillFront, MID_PULSE_AT, midPulse, NORMAL_FILL_START, telegraphLook } from '../src/render/fx/telegraphLook';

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

describe('telegraph readability from the first frame (polish round 2, D3)', () => {
  it('a normal telegraph is at least 40 % filled on its first frame and fills to the rim at impact', () => {
    const first = telegraphLook(false, 'enemy', 0, 0);
    expect(first.front).toBeGreaterThanOrEqual(0.4);
    expect(fillFront(false, 0)).toBeCloseTo(NORMAL_FILL_START, 9);
    expect(NORMAL_FILL_START).toBeGreaterThanOrEqual(0.4);
    expect(fillFront(false, 1)).toBe(1);
    // Monotonic growth.
    let prev = -1;
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const f = fillFront(false, p);
      expect(f).toBeGreaterThanOrEqual(prev);
      prev = f;
    }
  });

  it('heavy telegraphs keep their look (fill from zero, thicker double rim, halo)', () => {
    expect(fillFront(true, 0)).toBe(0);
    expect(fillFront(true, 0.5)).toBeCloseTo(0.5, 9);
    for (let p = 0; p <= 1; p += 0.1) {
      const n = telegraphLook(false, 'enemy', p, 0.3), h = telegraphLook(true, 'enemy', p, 0.3);
      expect(h.rimW).toBeGreaterThan(n.rimW);
      expect(h.pulse).toBe(0);
      expect(h.double && !n.double).toBe(true);
    }
  });

  it('pulses once at the half-way mark', () => {
    expect(midPulse(false, MID_PULSE_AT)).toBeCloseTo(1, 9);
    expect(midPulse(false, 0.3)).toBeLessThan(0.01);
    expect(midPulse(false, 0.7)).toBeLessThan(0.01);
    expect(midPulse(false, 0)).toBe(0);
    const mid = telegraphLook(false, 'enemy', 0.5, 0), before = telegraphLook(false, 'enemy', 0.35, 0);
    expect(mid.rimW).toBeGreaterThan(before.rimW);
    expect(mid.fillA).toBeGreaterThan(before.fillA);
    expect(mid.edgeA).toBeGreaterThan(before.edgeA);
  });

  it('draws an edge pass above bodies that is visible from the first frame', () => {
    for (const heavy of [false, true]) {
      for (let p = 0; p <= 1; p += 0.1) {
        const l = telegraphLook(heavy, 'enemy', p, 1.7);
        expect(l.edgeA).toBeGreaterThanOrEqual(0.35);
        expect(l.edgeA).toBeLessThanOrEqual(1);
      }
    }
  });
});
