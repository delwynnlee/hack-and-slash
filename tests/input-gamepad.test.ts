import { describe, expect, it } from 'vitest';
import { GamepadReader, PAD_BUTTON, type PadLike } from '../src/input/gamepad';

function pad(pressed: number[] = [], axes: number[] = [0, 0, 0, 0]): PadLike {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 }));
  return { connected: true, axes, buttons };
}

describe('gamepad mapping', () => {
  it('does not fire edges on the first poll (buttons held before polling began)', () => {
    const r = new GamepadReader();
    const f = r.read([pad([PAD_BUTTON.A, PAD_BUTTON.RB])]);
    expect(f.connected).toBe(true);
    expect(f.attackHeld).toBe(true);
    expect(f.attackPressed).toBe(false);
    expect(f.dodgePressed).toBe(false);
  });

  it('maps A / X / Y / B / RB / LB / Start with one-poll edges', () => {
    const r = new GamepadReader();
    r.read([pad()]);
    const f = r.read([pad([PAD_BUTTON.A, PAD_BUTTON.X, PAD_BUTTON.Y, PAD_BUTTON.B, PAD_BUTTON.RB, PAD_BUTTON.LB, PAD_BUTTON.START])]);
    expect(f.attackPressed).toBe(true);
    expect(f.attackHeld).toBe(true);
    expect(f.abilityPressed).toEqual([true, true, true]);
    expect(f.abilityHeld).toEqual([true, true, true]);
    expect(f.dodgePressed).toBe(true);
    expect(f.potionPressed).toBe(true);
    expect(f.pausePressed).toBe(true);
    expect(f.activity).toBe(true);
    const g = r.read([pad([PAD_BUTTON.A, PAD_BUTTON.X, PAD_BUTTON.Y, PAD_BUTTON.B, PAD_BUTTON.RB, PAD_BUTTON.LB, PAD_BUTTON.START])]);
    expect(g.attackPressed).toBe(false);
    expect(g.abilityPressed).toEqual([false, false, false]);
    expect(g.dodgePressed).toBe(false);
    expect(g.attackHeld).toBe(true);
  });

  it('maps X → slot 1, Y → slot 2, B → slot 3', () => {
    const r = new GamepadReader();
    r.read([pad()]);
    expect(r.read([pad([PAD_BUTTON.Y])]).abilityPressed).toEqual([false, true, false]);
  });

  it('suppresses edges for buttons still held after reset (menu closed while holding)', () => {
    const r = new GamepadReader();
    r.read([pad()]);
    r.read([pad([PAD_BUTTON.A])]);
    r.reset();
    expect(r.read([pad([PAD_BUTTON.A])]).attackPressed).toBe(false);
  });

  it('masks the held level of buttons still down after reset until they are released once', () => {
    const r = new GamepadReader();
    r.read([pad()]);
    r.read([pad([PAD_BUTTON.A, PAD_BUTTON.Y])]);
    r.reset(); // a menu closed by pressing A while Y (Reaping Gale) was held
    let f = r.read([pad([PAD_BUTTON.A, PAD_BUTTON.Y])]);
    expect(f.attackHeld).toBe(false);
    expect(f.abilityHeld).toEqual([false, false, false]);
    f = r.read([pad([PAD_BUTTON.A, PAD_BUTTON.Y])]);
    expect(f.attackHeld).toBe(false);
    expect(f.abilityHeld[1]).toBe(false);
    // Release A only: A is live again on its next press; Y stays masked while still held.
    f = r.read([pad([PAD_BUTTON.Y])]);
    expect(f.attackHeld).toBe(false);
    f = r.read([pad([PAD_BUTTON.A, PAD_BUTTON.Y])]);
    expect(f.attackPressed).toBe(true);
    expect(f.attackHeld).toBe(true);
    expect(f.abilityHeld[1]).toBe(false);
    f = r.read([pad([PAD_BUTTON.A])]);
    f = r.read([pad([PAD_BUTTON.A, PAD_BUTTON.Y])]);
    expect(f.abilityPressed[1]).toBe(true);
    expect(f.abilityHeld[1]).toBe(true);
  });

  it('a button pressed after reset (not held through it) reads as held normally', () => {
    const r = new GamepadReader();
    r.read([pad()]);
    r.reset();
    r.read([pad()]);
    const f = r.read([pad([PAD_BUTTON.A])]);
    expect(f.attackPressed).toBe(true);
    expect(f.attackHeld).toBe(true);
  });

  it('applies dead zones to the sticks and reports aim', () => {
    const r = new GamepadReader();
    const idle = r.read([pad([], [0.1, -0.1, 0.2, 0.1])]);
    expect(idle.moveX).toBe(0);
    expect(idle.moveY).toBe(0);
    expect(idle.aimMag).toBe(0);
    expect(idle.activity).toBe(false);
    const f = r.read([pad([], [1, 0, 0, -1])]);
    expect(f.moveX).toBe(1);
    expect(f.moveY).toBe(0);
    expect(f.aimX).toBeCloseTo(0, 9);
    expect(f.aimY).toBe(-1);
    expect(f.aimMag).toBe(1);
    expect(f.activity).toBe(true);
  });

  it('merges several pads and ignores disconnected ones', () => {
    const r = new GamepadReader();
    r.read([null, pad()]);
    const off: PadLike = { ...pad([PAD_BUTTON.A]), connected: false };
    const f = r.read([off, pad([], [0, 0.8, 0, 0])]);
    expect(f.attackHeld).toBe(false);
    expect(f.moveY).toBeGreaterThan(0.5);
    expect(r.read([]).connected).toBe(false);
    expect(r.read(null).connected).toBe(false);
  });
});
