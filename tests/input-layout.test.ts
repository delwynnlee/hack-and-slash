import { describe, expect, it } from 'vitest';
import { JOY_ZONE_FRACTION } from '../src/input/constants';
import {
  CONTROL_IDS, computeLayout, controlCircle, fitScale, hitTestControl, inRect, mirrorLayout, type CircleControl, type ControlLayout,
} from '../src/input/math/layout';
import type { Insets } from '../src/input/types';

const IPHONE_PRO: Insets = { top: 0, right: 59, bottom: 21, left: 59 };
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

const DEVICES: { name: string; w: number; h: number; safe: Insets }[] = [
  { name: 'iPhone 15 Pro (island)', w: 852, h: 393, safe: IPHONE_PRO },
  { name: 'iPhone 15 Pro Max', w: 932, h: 430, safe: IPHONE_PRO },
  { name: 'iPhone SE', w: 667, h: 375, safe: NO_INSETS },
  { name: 'iPhone 13 mini', w: 812, h: 375, safe: { top: 0, right: 50, bottom: 21, left: 50 } },
  { name: 'short desktop window', w: 900, h: 300, safe: NO_INSETS },
];

/** Deep comparison with a float tolerance (mirroring twice reintroduces round-off). */
function expectClose(a: unknown, b: unknown, path = 'layout'): void {
  if (typeof a === 'number' && typeof b === 'number') { expect(a, path).toBeCloseTo(b, 9); return; }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    expect(Object.keys(a).sort(), path).toEqual(Object.keys(b).sort());
    for (const k of Object.keys(a)) expectClose((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
    return;
  }
  expect(a, path).toEqual(b);
}

const circles = (l: ControlLayout): [string, CircleControl][] => CONTROL_IDS.map((id) => [id, controlCircle(l, id)]);

describe('touch layout', () => {
  for (const d of DEVICES) {
    for (const scale of [0.8, 1, 1.3]) {
      for (const leftHanded of [false, true]) {
        it(`${d.name} @${scale}${leftHanded ? ' left-handed' : ''}: inside the safe area, no overlaps`, () => {
          const l = computeLayout({ width: d.w, height: d.h, safe: d.safe, controlScale: scale, leftHanded });
          const all = circles(l);
          for (const [, c] of all) {
            expect(c.x - c.r).toBeGreaterThanOrEqual(d.safe.left - 1e-6);
            expect(c.x + c.r).toBeLessThanOrEqual(d.w - d.safe.right + 1e-6);
            expect(c.y - c.r).toBeGreaterThanOrEqual(d.safe.top - 1e-6);
            expect(c.y + c.r).toBeLessThanOrEqual(d.h - d.safe.bottom + 1e-6);
            expect(c.hit).toBeGreaterThanOrEqual(c.r * 1.2 - 1e-9);
          }
          // Visual circles never overlap.
          for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
            const a = all[i][1], b = all[j][1];
            expect(Math.hypot(a.x - b.x, a.y - b.y), `${all[i][0]} vs ${all[j][0]}`).toBeGreaterThan(a.r + b.r);
          }
          // The potion's (and pause's) hit areas are isolated, so they are hard to hit by accident.
          for (const iso of ['potion', 'pause']) {
            const p = controlCircle(l, iso as 'potion' | 'pause');
            for (const [id, c] of all) {
              if (id === iso) continue;
              expect(Math.hypot(p.x - c.x, p.y - c.y), `${iso} vs ${id}`).toBeGreaterThanOrEqual(p.hit + c.hit);
            }
          }
          // Buttons stay out of the joystick zone.
          for (const [, c] of all) expect(inRect(l.joystick.zone, c.x, c.y)).toBe(false);
        });
      }
    }
  }

  it('uses the reference sizes on the reference phone at scale 1', () => {
    const l = computeLayout({ width: 852, height: 393, safe: IPHONE_PRO, controlScale: 1, leftHanded: false });
    expect(l.scale).toBe(1);
    expect(l.attack.r * 2).toBe(84);
    expect(l.abilities[0].r * 2).toBe(62);
    expect(l.dodge.r * 2).toBe(58);
    expect(l.potion.r * 2).toBe(50);
    expect(l.pause.hit * 2).toBeGreaterThanOrEqual(44);
    expect(l.joystick.radius).toBe(60);
    // Attack bottom-right, abilities arc to its left/top, pause top-right, joystick zone left 45 %.
    expect(l.attack.x).toBeGreaterThan(852 * 0.8);
    expect(l.attack.y).toBeGreaterThan(393 * 0.7);
    for (const a of l.abilities) expect(Math.hypot(a.x - l.attack.x, a.y - l.attack.y)).toBeCloseTo(87, 6);
    expect(l.pause.y).toBeLessThan(60);
    expect(l.pause.x).toBeGreaterThan(852 * 0.85);
    expect(l.joystick.zone.x1).toBeCloseTo(852 * JOY_ZONE_FRACTION, 6);
    expect(l.joystick.ghostX).toBeLessThan(852 * 0.25);
    expect(l.joystick.ghostY).toBeGreaterThan(393 * 0.6);
  });

  it('shrinks controls on short screens instead of overlapping', () => {
    expect(fitScale({ width: 852, height: 393, safe: IPHONE_PRO, controlScale: 1.3, leftHanded: false })).toBeCloseTo(1.3, 6);
    const s = fitScale({ width: 900, height: 300, safe: NO_INSETS, controlScale: 1.3, leftHanded: false });
    expect(s).toBeLessThan(1.3);
    expect(fitScale({ width: 852, height: 393, safe: IPHONE_PRO, controlScale: 5, leftHanded: false })).toBeLessThanOrEqual(1.3);
    expect(fitScale({ width: 852, height: 393, safe: IPHONE_PRO, controlScale: 0.1, leftHanded: false })).toBe(0.8);
  });
});

describe('left-handed mirroring', () => {
  it('mirroring twice is the identity', () => {
    const l = computeLayout({ width: 852, height: 393, safe: { top: 0, right: 59, bottom: 21, left: 30 }, controlScale: 1.1, leftHanded: false });
    expectClose(mirrorLayout(mirrorLayout(l)), l);
  });

  it('mirrors every control horizontally (x → width − x) with symmetric insets', () => {
    const r = computeLayout({ width: 852, height: 393, safe: IPHONE_PRO, controlScale: 1, leftHanded: false });
    const lh = computeLayout({ width: 852, height: 393, safe: IPHONE_PRO, controlScale: 1, leftHanded: true });
    expect(lh.leftHanded).toBe(true);
    for (const id of CONTROL_IDS) {
      const a = controlCircle(r, id), b = controlCircle(lh, id);
      expect(b.x).toBeCloseTo(852 - a.x, 9);
      expect(b.y).toBeCloseTo(a.y, 9);
      expect(b.r).toBe(a.r);
    }
    expect(lh.joystick.zone.x0).toBeCloseTo(852 * (1 - JOY_ZONE_FRACTION), 9);
    expect(lh.joystick.zone.x1).toBe(852);
    expect(lh.joystick.ghostX).toBeCloseTo(852 - r.joystick.ghostX, 9);
  });

  it('honours the real insets on each side when they differ', () => {
    const safe: Insets = { top: 0, right: 0, bottom: 21, left: 59 };
    const lh = computeLayout({ width: 852, height: 393, safe, controlScale: 1, leftHanded: true });
    expect(lh.safe).toEqual(safe);
    // Buttons are now on the left, next to the 59 pt inset.
    expect(lh.attack.x - lh.attack.r).toBeGreaterThanOrEqual(59);
    expect(lh.attack.x).toBeLessThan(852 / 2);
    // Equals mirroring the right-handed layout computed with swapped insets.
    const swapped = computeLayout({ width: 852, height: 393, safe: { top: 0, right: 59, bottom: 21, left: 0 }, controlScale: 1, leftHanded: false });
    expect(mirrorLayout(swapped)).toEqual(lh);
  });
});

describe('hit testing', () => {
  const l = computeLayout({ width: 852, height: 393, safe: IPHONE_PRO, controlScale: 1, leftHanded: false });

  it('finds controls at their centres and inside the generous hit area', () => {
    for (const id of CONTROL_IDS) {
      const c = controlCircle(l, id);
      expect(hitTestControl(l, c.x, c.y)).toBe(id);
    }
    expect(hitTestControl(l, l.attack.x + l.attack.r * 1.15, l.attack.y)).toBe('attack');
  });

  it('returns null on empty ground and in the joystick zone', () => {
    expect(hitTestControl(l, 426, 200)).toBeNull();
    expect(hitTestControl(l, 150, 300)).toBeNull();
  });

  it('splits overlapping hit areas by relative distance', () => {
    const a = l.abilities[0], b = l.abilities[1];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const nearA = { x: mx + (a.x - mx) * 0.3, y: my + (a.y - my) * 0.3 };
    expect(hitTestControl(l, nearA.x, nearA.y)).toBe('ability0');
  });
});
