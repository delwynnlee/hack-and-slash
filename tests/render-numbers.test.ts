import { describe, expect, it } from 'vitest';
import { displayText, formatAmount, parseAmount, stackLifts, type StackItem } from '../src/render/fx/numberLayout';

describe('floating number text', () => {
  it('shows integers only; anything above 0 and below 1 shows "1"', () => {
    expect(formatAmount(5.4)).toBe('5');
    expect(formatAmount(5.5)).toBe('6');
    expect(formatAmount(1.3)).toBe('1');
    expect(formatAmount(0.2)).toBe('1');
    expect(formatAmount(0.999)).toBe('1');
    expect(formatAmount(482)).toBe('482');
    expect(formatAmount(0)).toBe('0');
    expect(displayText('5.4')).toBe('5');
    expect(displayText('1.3')).toBe('1');
    expect(displayText('0.4')).toBe('1');
    expect(displayText('12')).toBe('12');
  });

  it('passes words through untouched', () => {
    for (const w of ['Evaded', 'Blocked', 'Stunned', 'Immune!']) expect(displayText(w)).toBe(w);
    expect(parseAmount('Blocked')).toBeNull();
    expect(parseAmount('1,204')).toBe(1204);
    expect(parseAmount('-3')).toBeNull();
  });
});

describe('number stacking', () => {
  const item = (cx: number, bottom: number, w = 30, h = 20): StackItem => ({ cx, bottom, w, h });
  const overlap = (a: StackItem, la: number, b: StackItem, lb: number): boolean => {
    const ab = a.bottom - la, bb = b.bottom - lb;
    return Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 && ab - a.h < bb && bb - b.h < ab;
  };

  it('leaves separated numbers where they are', () => {
    const items = [item(100, 200), item(300, 200), item(100, 120)];
    expect(stackLifts(items, [])).toEqual([0, 0, 0]);
  });

  it('lifts older numbers above newer ones at the same spot into a column', () => {
    const items = [item(100, 200), item(104, 198), item(96, 202), item(100, 200)];
    const lifts = stackLifts(items, []);
    expect(lifts[0]).toBe(0);
    for (let i = 0; i < items.length; i++) {
      expect(lifts[i]).toBeGreaterThanOrEqual(0);
      for (let j = 0; j < i; j++) expect(overlap(items[i], lifts[i], items[j], lifts[j])).toBe(false);
    }
    // Each older number sits higher than the one placed before it.
    expect(items[1].bottom - lifts[1]).toBeLessThan(items[0].bottom - lifts[0]);
    expect(items[3].bottom - lifts[3]).toBeLessThan(items[2].bottom - lifts[2]);
  });

  it('resolves chains (moving above one number may hit another)', () => {
    const items = [item(100, 200), item(100, 178), item(100, 205)];
    const lifts = stackLifts(items, []);
    for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) expect(overlap(items[i], lifts[i], items[j], lifts[j])).toBe(false);
  });
});
