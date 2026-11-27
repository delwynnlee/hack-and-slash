import { describe, expect, it } from 'vitest';
import { actionForKey, createKeyHeld, keyMoveVector } from '../src/input/keyboard';

describe('keyboard bindings', () => {
  it('maps WASD / arrows, Q E R / 1 2 3, Space, F, Esc / P', () => {
    expect(actionForKey('KeyW')).toBe('up');
    expect(actionForKey('ArrowLeft')).toBe('left');
    expect(actionForKey('KeyQ')).toBe('ability0');
    expect(actionForKey('Digit2')).toBe('ability1');
    expect(actionForKey('KeyR')).toBe('ability2');
    expect(actionForKey('Space')).toBe('dodge');
    expect(actionForKey('KeyF')).toBe('potion');
    expect(actionForKey('Escape')).toBe('pause');
    expect(actionForKey('KeyP')).toBe('pause');
    expect(actionForKey('KeyZ')).toBeNull();
    expect(actionForKey('toString')).toBeNull();
  });
});

describe('keyboard movement', () => {
  it('produces screen-space unit vectors (+y down)', () => {
    const h = createKeyHeld();
    const out = { x: 0, y: 0 };
    expect(keyMoveVector(h, out)).toEqual({ x: 0, y: 0 });
    h.up = true;
    expect(keyMoveVector(h, out)).toEqual({ x: 0, y: -1 });
    h.right = true;
    const d = keyMoveVector(h, out);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1, 9);
    expect(d.x).toBeGreaterThan(0);
    expect(d.y).toBeLessThan(0);
  });

  it('cancels opposite keys', () => {
    const h = createKeyHeld();
    h.left = h.right = true;
    expect(keyMoveVector(h, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    h.down = true;
    expect(keyMoveVector(h, { x: 0, y: 0 })).toEqual({ x: 0, y: 1 });
  });
});
