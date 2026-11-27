import { describe, expect, it } from 'vitest';
import type { StatusInstance } from '../src/sim/types';
import { mixColor, mulColor, statusEmitInterval, statusTint } from '../src/render/entities/status';
import { liftAmbient } from '../src/render/lighting/ambient';

const st = (id: StatusInstance['id']): StatusInstance => ({ id, sourceId: null, stacks: 1, remaining: 1, duration: 1, magnitude: 1, tickTimer: 0 });

describe('colour helpers', () => {
  it('multiplies and mixes channel-wise', () => {
    expect(mulColor(0xffffff, 0x123456)).toBe(0x123456);
    expect(mulColor(0x000000, 0xabcdef)).toBe(0);
    expect(mulColor(0x808080, 0x808080)).toBe(0x404040);
    expect(mixColor(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(mixColor(0x000000, 0xffffff, 1)).toBe(0xffffff);
    expect(mixColor(0x000000, 0xff0000, 0.5)).toBe(0x800000);
    expect(mixColor(0x102030, 0x405060, 2)).toBe(0x405060);
  });

  it('status tint is neutral without statuses and multiplies the elite tint', () => {
    expect(statusTint(null, [], 0)).toBe(0xffffff);
    expect(statusTint(0xff8080, [], 0)).toBe(0xff8080);
    const chilled = statusTint(null, [st('chill')], 0);
    expect(chilled & 0xff).toBeGreaterThan((chilled >> 16) & 0xff); // bluish
    const both = statusTint(0xff8080, [st('chill')], 0);
    expect((both >> 16) & 0xff).toBeLessThanOrEqual(0xff);
    expect(statusTint(null, [st('stun')], 0)).toBe(0xffffff); // stun shows particles, not a tint
  });

  it('declares particle cadences for visible statuses', () => {
    expect(statusEmitInterval('burn')).toBeGreaterThan(0);
    expect(statusEmitInterval('bleed')).toBeGreaterThan(0);
    expect(statusEmitInterval('fortify')).toBe(0);
  });

  it('lifts very dark ambient colours to a readable floor while keeping hue', () => {
    const lifted = liftAmbient(0x1a1620, 0.235);
    const r = (lifted >> 16) & 255, g = (lifted >> 8) & 255, b = lifted & 255;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    expect(lum).toBeGreaterThan(0.22);
    expect(b).toBeGreaterThan(g); // still cool / violet
    expect(liftAmbient(0x808080, 0.2)).toBe(0x808080); // already bright enough
    expect(liftAmbient(0x000000, 0.2)).toBe(0x333333);
  });
});
