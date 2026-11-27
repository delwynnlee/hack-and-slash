import { describe, expect, it } from 'vitest';
import { combatIntensity } from '../src/audio/policy/intensity';
import { dbToGain, gainToDb, semitonesToRate, volumeToGain } from '../src/audio/policy/levels';
import { DEFAULT_SPATIAL, distanceGain, isoScreenOffset, panFor, spatialize, type SpatialResult } from '../src/audio/policy/spatial';

const P = DEFAULT_SPATIAL;
const origin = { x: 10, y: 10 };

describe('iso pan', () => {
  it('follows the iso screen x axis (x − y)', () => {
    expect(isoScreenOffset(origin, { x: 13, y: 10 })).toBe(3);
    expect(isoScreenOffset(origin, { x: 10, y: 13 })).toBe(-3);
    // Straight down the screen (dx = dy) is centred.
    expect(isoScreenOffset(origin, { x: 14, y: 14 })).toBe(0);
    expect(panFor(origin, { x: 14, y: 14 })).toBe(0);
  });

  it('pans +x right and +y left, symmetrically', () => {
    const right = panFor(origin, { x: 12, y: 10 });
    const left = panFor(origin, { x: 10, y: 12 });
    expect(right).toBeGreaterThan(0);
    expect(left).toBeCloseTo(-right, 12);
  });

  it('is linear inside panWidth and capped at maxPan beyond it', () => {
    expect(panFor(origin, { x: 10 + P.panWidth / 2, y: 10 })).toBeCloseTo(P.maxPan / 2, 12);
    expect(panFor(origin, { x: 10 + P.panWidth, y: 10 })).toBeCloseTo(P.maxPan, 12);
    expect(panFor(origin, { x: 10 + 5 * P.panWidth, y: 10 })).toBe(P.maxPan);
    expect(panFor(origin, { x: 10, y: 10 + 5 * P.panWidth })).toBe(-P.maxPan);
    expect(P.maxPan).toBeLessThan(1);
  });

  it('is relative to the listener', () => {
    expect(panFor({ x: 100, y: 50 }, { x: 102, y: 50 })).toBeCloseTo(panFor(origin, { x: 12, y: 10 }), 12);
  });
});

describe('distance attenuation', () => {
  it('is full level inside the reference distance', () => {
    expect(distanceGain(0)).toBe(1);
    expect(distanceGain(P.refDistance)).toBe(1);
  });

  it('rolls off gently and monotonically', () => {
    let prev = 1;
    for (let d = 0; d <= P.maxDistance + 2; d += 0.25) {
      const g = distanceGain(d);
      expect(g).toBeLessThanOrEqual(prev + 1e-12);
      expect(g).toBeGreaterThanOrEqual(0);
      prev = g;
    }
    // Half a screen away is still clearly audible.
    expect(distanceGain(8)).toBeGreaterThan(0.6);
    expect(distanceGain(12)).toBeGreaterThan(0.45);
    expect(distanceGain(12)).toBeLessThan(0.6);
  });

  it('is continuous at the fade start and reaches silence at maxDistance', () => {
    const at = distanceGain(P.fadeStart);
    expect(distanceGain(P.fadeStart + 1e-6)).toBeCloseTo(at, 5);
    expect(distanceGain(P.maxDistance)).toBe(0);
    expect(distanceGain(P.maxDistance + 50)).toBe(0);
    expect(distanceGain(P.maxDistance - 0.01)).toBeGreaterThan(0);
  });

  it('handles invalid distances', () => {
    expect(distanceGain(Number.NaN)).toBe(0);
    expect(distanceGain(-1)).toBe(1);
  });
});

describe('spatialize', () => {
  it('writes pan and gain into the caller-owned result', () => {
    const out: SpatialResult = { pan: 0, gain: 0 };
    const r = spatialize(origin, { x: 10 + 12, y: 10 }, P, out);
    expect(r).toBe(out);
    expect(out.gain).toBeCloseTo(distanceGain(12), 12);
    expect(out.pan).toBe(P.maxPan);
  });

  it('culls sources beyond hearing range', () => {
    const out: SpatialResult = { pan: 0, gain: 1 };
    spatialize(origin, { x: 40, y: 40 }, P, out);
    expect(out.gain).toBe(0);
  });
});

describe('levels', () => {
  it('maps volume sliders through a square law, clamped', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(1)).toBe(1);
    expect(volumeToGain(0.5)).toBeCloseTo(0.25, 12);
    expect(volumeToGain(2)).toBe(1);
    expect(volumeToGain(-1)).toBe(0);
    expect(volumeToGain(Number.NaN)).toBe(0);
  });

  it('converts decibels and semitones', () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
    expect(gainToDb(dbToGain(-9))).toBeCloseTo(-9, 9);
    expect(gainToDb(0)).toBe(-Infinity);
    expect(semitonesToRate(12)).toBeCloseTo(2, 12);
    expect(semitonesToRate(-12)).toBeCloseTo(0.5, 12);
    expect(semitonesToRate(0)).toBe(1);
  });
});

describe('combatIntensity', () => {
  it('rises with living enemies while fighting and rests between waves', () => {
    expect(combatIntensity({ phase: 'fighting', enemiesAlive: 0 })).toBeCloseTo(0.45, 12);
    expect(combatIntensity({ phase: 'fighting', enemiesAlive: 3 })).toBeCloseTo(0.66, 12);
    expect(combatIntensity({ phase: 'fighting', enemiesAlive: 12 })).toBe(1);
    expect(combatIntensity({ phase: 'intermission', enemiesAlive: 0 })).toBe(0.15);
    expect(combatIntensity({ phase: 'intro', enemiesAlive: 0 })).toBe(0.15);
    expect(combatIntensity({ phase: 'victory', enemiesAlive: 0 })).toBe(0);
    expect(combatIntensity({ phase: 'defeat', enemiesAlive: 5 })).toBe(0);
  });
});
