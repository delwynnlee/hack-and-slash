import { describe, expect, it } from 'vitest';
import { JOY_DEAD_ZONE, JOY_RADIUS, JOY_SATURATION } from '../src/input/constants';
import {
  clampInto, createJoystick, joystickBegin, joystickEnd, joystickMove, responseCurve, stickVector, type JoystickConfig,
} from '../src/input/math/joystick';
import type { Rect } from '../src/input/types';

const cfg: JoystickConfig = { radius: JOY_RADIUS, deadZone: JOY_DEAD_ZONE, saturation: JOY_SATURATION, follow: true };
const wide: Rect = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 };

describe('responseCurve', () => {
  it('is zero inside the dead zone and exactly at its edge', () => {
    expect(responseCurve(0, 0.12, 0.92)).toBe(0);
    expect(responseCurve(0.1, 0.12, 0.92)).toBe(0);
    expect(responseCurve(0.12, 0.12, 0.92)).toBe(0);
  });

  it('reaches 1 at the saturation point and stays there', () => {
    expect(responseCurve(0.92, 0.12, 0.92)).toBe(1);
    expect(responseCurve(1, 0.12, 0.92)).toBe(1);
    expect(responseCurve(3, 0.12, 0.92)).toBe(1);
  });

  it('is monotonic, continuous and S-shaped between the dead zone and saturation', () => {
    let prev = 0;
    for (let m = 0.12; m <= 0.92; m += 0.01) {
      const v = responseCurve(m, 0.12, 0.92);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v - prev).toBeLessThan(0.03);
      prev = v;
    }
    expect(responseCurve(0.52, 0.12, 0.92)).toBeCloseTo(0.5, 6);
    // Gentler than linear near zero, steeper in the middle.
    expect(responseCurve(0.2, 0.12, 0.92)).toBeLessThan(0.1);
  });

  it('treats NaN as no input', () => {
    expect(responseCurve(Number.NaN, 0.12, 0.92)).toBe(0);
  });
});

describe('dynamic joystick', () => {
  it('starts neutral where the thumb lands (no movement on touch)', () => {
    const s = createJoystick();
    joystickBegin(s, 100, 300, wide, cfg);
    expect(s.active).toBe(true);
    expect(s.mag).toBe(0);
    expect(s.baseX).toBe(100);
    expect(s.baseY).toBe(300);
  });

  it('ignores movement inside the 0.12 dead zone', () => {
    const s = createJoystick();
    joystickBegin(s, 100, 300, wide, cfg);
    joystickMove(s, 100 + JOY_RADIUS * 0.11, 300, wide, cfg);
    expect(s.mag).toBe(0);
    expect(s.dirX).toBe(0);
    expect(s.knobDX).toBeCloseTo(JOY_RADIUS * 0.11, 6);
  });

  it('outputs a unit screen direction and full magnitude at the rim', () => {
    const s = createJoystick();
    joystickBegin(s, 100, 300, wide, cfg);
    joystickMove(s, 100 + 36, 300 - 48, wide, cfg); // length 60 = radius
    expect(s.mag).toBe(1);
    expect(s.dirX).toBeCloseTo(0.6, 9);
    expect(s.dirY).toBeCloseTo(-0.8, 9);
    expect(Math.hypot(s.dirX, s.dirY)).toBeCloseTo(1, 9);
  });

  it('gives partial magnitude mid-way and clamps the knob to the radius', () => {
    const s = createJoystick();
    joystickBegin(s, 0, 0, wide, cfg);
    joystickMove(s, JOY_RADIUS * 0.5, 0, wide, cfg);
    expect(s.mag).toBeGreaterThan(0.3);
    expect(s.mag).toBeLessThan(0.6);
    joystickMove(s, 0, JOY_RADIUS * 3, wide, cfg);
    expect(Math.hypot(s.knobDX, s.knobDY)).toBeCloseTo(JOY_RADIUS, 6);
  });

  it('drags the origin along when the finger leaves the radius (follow)', () => {
    const s = createJoystick();
    joystickBegin(s, 0, 0, wide, cfg);
    joystickMove(s, 100, 0, wide, cfg);
    expect(s.originX).toBeCloseTo(100 - JOY_RADIUS, 6);
    // Reversing now responds immediately: crossing back past the new origin flips direction.
    joystickMove(s, 100 - JOY_RADIUS - 30, 0, wide, cfg);
    expect(s.dirX).toBe(-1);
    expect(s.mag).toBeGreaterThan(0.3);
  });

  it('does not follow when follow is off', () => {
    const s = createJoystick();
    joystickBegin(s, 0, 0, wide, { ...cfg, follow: false });
    joystickMove(s, 200, 0, wide, { ...cfg, follow: false });
    expect(s.originX).toBe(0);
    expect(s.mag).toBe(1);
  });

  it('clamps the visual base into the bounds but keeps the logical origin at the touch', () => {
    const bounds: Rect = { x0: 110, y0: 60, x1: 380, y1: 320 };
    const s = createJoystick();
    joystickBegin(s, 20, 380, bounds, cfg);
    expect(s.baseX).toBe(110);
    expect(s.baseY).toBe(320);
    expect(s.mag).toBe(0);
    joystickMove(s, 20, 380 - 50, bounds, cfg);
    expect(s.dirY).toBe(-1);
    expect(s.knobDY).toBeCloseTo(-50, 6);
  });

  it('resets outputs on end', () => {
    const s = createJoystick();
    joystickBegin(s, 0, 0, wide, cfg);
    joystickMove(s, 50, 0, wide, cfg);
    joystickEnd(s);
    expect(s.active).toBe(false);
    expect(s.mag).toBe(0);
    expect(s.knobDX).toBe(0);
    joystickMove(s, 80, 0, wide, cfg);
    expect(s.mag).toBe(0);
  });

  it('clampInto collapses a degenerate rectangle to its centre', () => {
    const out = { x: 0, y: 0 };
    clampInto(5, 5, { x0: 10, y0: 0, x1: 4, y1: 10 }, out);
    expect(out).toEqual({ x: 7, y: 5 });
  });
});

describe('stickVector (gamepad)', () => {
  it('applies a radial dead zone and preserves direction', () => {
    const out = { x: 0, y: 0 };
    expect(stickVector(0.1, 0.1, 0.18, 0.95, out)).toBe(0);
    expect(out).toEqual({ x: 0, y: 0 });
    const m = stickVector(0, -1, 0.18, 0.95, out);
    expect(m).toBe(1);
    expect(out.x).toBeCloseTo(0, 9);
    expect(out.y).toBe(-1);
    const half = stickVector(0.4, 0.3, 0.18, 0.95, out);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(0.5);
    expect(out.x / out.y).toBeCloseTo(0.4 / 0.3, 9);
  });
});
