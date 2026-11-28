/**
 * W0 expectations of stream F's bag control in the touch layout (M2_PLAN §2.4; SPEC §2.4, §7.3): computed beside
 * pause, mirrored, hit-testable only when included. Seeded by the lead at W0; OWNER: stream F (fold it into
 * `input-bag-layout`).
 */
import { describe, expect, it } from 'vitest';
import { ALL_CONTROLS, computeLayout, hitTestControl, WITHOUT_BAG } from '../src/input/math/layout';

describe('input/math/layout: bag control (F after W0)', () => {
  it('computed beside pause, mirrored, hit-testable only when included', () => {
    for (const leftHanded of [false, true]) {
      const l = computeLayout({ width: 874, height: 402, safe: { top: 0, right: 62, bottom: 21, left: 62 }, controlScale: 1, leftHanded });
      expect(l.bag.r).toBe(l.pause.r);
      expect(l.bag.y).toBe(l.pause.y);
      expect(Math.abs(l.bag.x - l.pause.x)).toBeCloseTo(2 * l.pause.hit + 8, 6);
      expect(leftHanded ? l.bag.x > l.pause.x : l.bag.x < l.pause.x).toBe(true);
      expect(hitTestControl(l, l.bag.x, l.bag.y, WITHOUT_BAG)).toBeNull();
      expect(hitTestControl(l, l.bag.x, l.bag.y, ALL_CONTROLS)).toBe('bag');
      expect(hitTestControl(l, l.pause.x, l.pause.y, WITHOUT_BAG)).toBe('pause');
    }
  });
});
