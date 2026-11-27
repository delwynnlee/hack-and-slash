import { describe, expect, it } from 'vitest';
import { clampLength, composeIntent, IntentAccumulator, type ContinuousInput } from '../src/input/intent';

function idle(over: Partial<ContinuousInput> = {}): ContinuousInput {
  return {
    moveX: 0, moveY: 0, aim: null, attackHeld: false, abilityHeld: [false, false, false], slotAim: ['location', 'none', 'direction'],
    ...over,
  };
}

describe('sample() edge-trigger semantics', () => {
  it('reports each press in exactly one sample', () => {
    const acc = new IntentAccumulator();
    acc.pressAttack();
    acc.pressDodge();
    acc.pressPotion();
    acc.pressAbility(1, null);
    acc.selectAt({ x: 4, y: 5 });
    const a = composeIntent(acc, idle());
    expect(a.attackPressed).toBe(true);
    expect(a.dodgePressed).toBe(true);
    expect(a.potionPressed).toBe(true);
    expect(a.abilityPressed).toEqual([false, true, false]);
    expect(a.selectAt).toEqual({ x: 4, y: 5 });
    const b = composeIntent(acc, idle());
    expect(b.attackPressed).toBe(false);
    expect(b.dodgePressed).toBe(false);
    expect(b.potionPressed).toBe(false);
    expect(b.abilityPressed).toEqual([false, false, false]);
    expect(b.selectAt).toBeNull();
  });

  it('coalesces repeated presses between samples into one edge', () => {
    const acc = new IntentAccumulator();
    acc.pressAttack();
    acc.pressAttack();
    expect(composeIntent(acc, idle()).attackPressed).toBe(true);
    expect(composeIntent(acc, idle()).attackPressed).toBe(false);
  });

  it('keeps held state independent of the press edge (tap within one frame = press without hold)', () => {
    const acc = new IntentAccumulator();
    acc.pressAttack();
    const tap = composeIntent(acc, idle({ attackHeld: false }));
    expect(tap.attackPressed).toBe(true);
    expect(tap.attackHeld).toBe(false);
    const hold = composeIntent(acc, idle({ attackHeld: true }));
    expect(hold.attackPressed).toBe(false);
    expect(hold.attackHeld).toBe(true);
  });

  it('carries the aim of the latest press and clears it with the edge', () => {
    const acc = new IntentAccumulator();
    acc.pressAbility(0, { x: 1, y: 0 });
    acc.pressAbility(0, { x: 0, y: 0.5 });
    const a = composeIntent(acc, idle());
    expect(a.abilityAim[0]).toEqual({ x: 0, y: 0.5 });
    expect(composeIntent(acc, idle()).abilityAim[0]).toBeNull();
    acc.pressAbility(2, null);
    expect(composeIntent(acc, idle()).abilityAim[2]).toBeNull();
  });

  it('copies aim vectors so later mutation by the caller cannot leak in', () => {
    const acc = new IntentAccumulator();
    const v = { x: 1, y: 0 };
    acc.pressAbility(2, v);
    v.x = 99;
    expect(composeIntent(acc, idle()).abilityAim[2]).toEqual({ x: 1, y: 0 });
  });

  it('ignores invalid slots', () => {
    const acc = new IntentAccumulator();
    acc.pressAbility(3, null);
    acc.pressAbility(-1, null);
    expect(acc.hasPending).toBe(false);
  });

  it('drops pending edges on clear (menus opened)', () => {
    const acc = new IntentAccumulator();
    acc.pressAttack();
    acc.pressAbility(0, { x: 1, y: 0 });
    acc.selectAt({ x: 1, y: 1 });
    expect(acc.hasPending).toBe(true);
    acc.clear();
    const i = composeIntent(acc, idle());
    expect(i.attackPressed).toBe(false);
    expect(i.abilityPressed).toEqual([false, false, false]);
    expect(i.selectAt).toBeNull();
  });

  it('returns a fresh object every sample', () => {
    const acc = new IntentAccumulator();
    const a = composeIntent(acc, idle({ moveX: 0.3 }));
    const b = composeIntent(acc, idle({ moveX: 0.6 }));
    expect(a).not.toBe(b);
    expect(a.move).not.toBe(b.move);
    expect(a.move.x).toBeCloseTo(0.3, 9);
  });
});

describe('continuous input', () => {
  it('reports ability holds only for non-aimed (channel) slots', () => {
    const acc = new IntentAccumulator();
    const i = composeIntent(acc, idle({ abilityHeld: [true, true, true] }));
    expect(i.abilityHeld).toEqual([false, true, false]);
  });

  it('clamps the combined move vector to length 1', () => {
    const acc = new IntentAccumulator();
    const i = composeIntent(acc, idle({ moveX: 0.9, moveY: 0.9 }));
    expect(Math.hypot(i.move.x, i.move.y)).toBeCloseTo(1, 9);
    expect(i.move.x).toBeCloseTo(i.move.y, 9);
    const small = composeIntent(acc, idle({ moveX: 0.2, moveY: -0.1 }));
    expect(small.move).toEqual({ x: 0.2, y: -0.1 });
  });

  it('passes aim through as a copy', () => {
    const acc = new IntentAccumulator();
    const aim = { x: 0, y: 1 };
    const i = composeIntent(acc, idle({ aim }));
    expect(i.aim).toEqual(aim);
    expect(i.aim).not.toBe(aim);
  });

  it('clampLength leaves short vectors alone', () => {
    const out = { x: 0, y: 0 };
    expect(clampLength(3, 4, 10, out)).toEqual({ x: 3, y: 4 });
    expect(clampLength(3, 4, 1, out)).toEqual({ x: 0.6, y: 0.8 });
    expect(clampLength(0, 0, 1, out)).toEqual({ x: 0, y: 0 });
  });
});
