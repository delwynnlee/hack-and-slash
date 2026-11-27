import { describe, expect, it } from 'vitest';
import { AIM_SHAPES, aimShapeFor, createAimPreview, fillAimPreview, isoScreenDirToWorld } from '../src/input/aim';
import { ABILITY_RADIUS, AIM_FULL_DRAG, CANCEL_RADIUS_FRAC, TAP_SLOP } from '../src/input/constants';
import {
  cancelRadiusFor, classifyAbilityDrag, cooldownLabelKey, cooldownLabelText, distanceAimFraction, dragAimFraction, isSelectTap,
} from '../src/input/math/gesture';

const cancelR = cancelRadiusFor(ABILITY_RADIUS);

describe('tap vs drag classification', () => {
  it('uses a 12 pt slop', () => {
    expect(TAP_SLOP).toBe(12);
    expect(classifyAbilityDrag(0, 5, 5, cancelR)).toBe('tap');
    expect(classifyAbilityDrag(11.9, 40, 0, cancelR)).toBe('tap');
    expect(classifyAbilityDrag(12, 40, 0, cancelR)).toBe('aim');
  });

  it('classifies by maximum travel, so a wobble that comes home is still a drag', () => {
    // Travelled 30 pt out and came back next to the centre → cancel, not tap.
    expect(classifyAbilityDrag(30, 2, 1, cancelR)).toBe('cancel');
  });
});

describe('cancel zone', () => {
  it('is the inner circle of the button', () => {
    expect(cancelR).toBeCloseTo(ABILITY_RADIUS * CANCEL_RADIUS_FRAC, 9);
  });

  it('cancels inside the inner circle and aims outside it', () => {
    expect(classifyAbilityDrag(50, cancelR - 0.5, 0, cancelR)).toBe('cancel');
    expect(classifyAbilityDrag(50, 0, -(cancelR + 0.5), cancelR)).toBe('aim');
    expect(classifyAbilityDrag(50, cancelR * 0.7, cancelR * 0.7, cancelR)).toBe('cancel');
  });
});

describe('drag → aim fraction', () => {
  it('scales location aim with drag length, full at 90 pt', () => {
    expect(AIM_FULL_DRAG).toBe(90);
    expect(dragAimFraction('location', 45)).toBeCloseTo(0.5, 9);
    expect(dragAimFraction('location', 90)).toBe(1);
    expect(dragAimFraction('location', 300)).toBe(1);
    expect(dragAimFraction('location', 0)).toBe(0);
  });

  it('always uses full range for direction aim and none for non-aimed', () => {
    expect(dragAimFraction('direction', 20)).toBe(1);
    expect(dragAimFraction('direction', 200)).toBe(1);
    expect(dragAimFraction('none', 60)).toBe(0);
  });

  it('maps a mouse distance to a fraction of range', () => {
    expect(distanceAimFraction(3.5, 7)).toBeCloseTo(0.5, 9);
    expect(distanceAimFraction(14, 7)).toBe(1);
    expect(distanceAimFraction(2, 0)).toBe(0);
  });
});

describe('target-selection taps', () => {
  it('requires little movement and a short press', () => {
    expect(isSelectTap(3, 120)).toBe(true);
    expect(isSelectTap(15, 120)).toBe(false);
    expect(isSelectTap(3, 900)).toBe(false);
  });
});

describe('cooldown label', () => {
  const label = (s: number): string => cooldownLabelText(cooldownLabelKey(s));
  it('shows whole seconds above 3 s and one decimal from 3 s down, rounding up', () => {
    expect(label(9)).toBe('9');
    expect(label(6.2)).toBe('7');
    expect(label(3.01)).toBe('4');
    expect(label(3)).toBe('3.0');
    expect(label(2.95)).toBe('3.0');
    expect(label(2.9)).toBe('2.9');
    expect(label(0.42)).toBe('0.5');
    expect(label(0.01)).toBe('0.1');
    expect(label(0)).toBe('');
    expect(label(-1)).toBe('');
  });

  it('keys change exactly when the text changes', () => {
    expect(cooldownLabelKey(2.91)).toBe(cooldownLabelKey(2.99));
    expect(cooldownLabelKey(2.89)).not.toBe(cooldownLabelKey(2.91));
    expect(cooldownLabelKey(4.2)).toBe(cooldownLabelKey(4.9));
  });
});

describe('aim previews', () => {
  it('uses spec sizes for known abilities and defaults otherwise', () => {
    expect(aimShapeFor('ruinous_leap', 'location')).toEqual({ shape: 'circle', radius: 2.6 });
    expect(aimShapeFor('earthsplitter', 'direction')).toEqual({ shape: 'line', radius: 0.9 });
    expect(aimShapeFor('mystery', 'location').shape).toBe('circle');
    expect(aimShapeFor(null, 'direction').shape).toBe('line');
    expect(Object.keys(AIM_SHAPES).length).toBeGreaterThan(0);
  });

  it('places circles at frac × range and lines at full range', () => {
    const p = createAimPreview();
    fillAimPreview(p, AIM_SHAPES.ruinous_leap, { x: 3, y: 4 }, 1, 0, 0.5, 7, true);
    expect(p).toEqual({ shape: 'circle', origin: { x: 3, y: 4 }, dir: { x: 1, y: 0 }, length: 3.5, radius: 2.6, valid: true });
    fillAimPreview(p, AIM_SHAPES.earthsplitter, { x: 0, y: 0 }, 0, 1, 0.2, 8, false);
    expect(p.length).toBe(8);
    expect(p.valid).toBe(false);
  });

  it('converts screen directions to world directions with the iso projection', () => {
    const right = isoScreenDirToWorld({ x: 1, y: 0 });
    expect(right.x).toBeCloseTo(Math.SQRT1_2, 9);
    expect(right.y).toBeCloseTo(-Math.SQRT1_2, 9);
    const down = isoScreenDirToWorld({ x: 0, y: 1 });
    expect(down.x).toBeCloseTo(Math.SQRT1_2, 9);
    expect(down.y).toBeCloseTo(Math.SQRT1_2, 9);
    expect(isoScreenDirToWorld({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});
