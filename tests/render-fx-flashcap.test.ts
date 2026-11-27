import { describe, expect, it } from 'vitest';
import { capFlash, createFlashGuard, FLASH_BUDGET, FLASH_GUARD_RADIUS, FLASH_NEAR_SCALE, nearPlayerScale, refillFlashGuard } from '../src/render/fx/flashCap';

describe('additive flash cap near the player (polish round 2, D7)', () => {
  it('leaves flashes away from the player untouched, and everything when there is no player', () => {
    const g = createFlashGuard();
    expect(capFlash(g, 0, 0, 0.6)).toBe(0.6);
    g.active = true;
    expect(capFlash(g, FLASH_GUARD_RADIUS + 0.01, 0, 0.6)).toBe(0.6);
    expect(g.used).toBe(0);
  });

  it('dims a flash with proximity (strongest cut on the player)', () => {
    const g = createFlashGuard();
    g.active = true;
    const on = capFlash(g, 0, 0, 0.5);
    expect(on).toBeCloseTo(0.5 * FLASH_NEAR_SCALE, 9);
    g.used = 0;
    const mid = capFlash(g, FLASH_GUARD_RADIUS / 2, 0, 0.5);
    expect(mid).toBeGreaterThan(on);
    expect(mid).toBeLessThan(0.5);
  });

  it('a burst of crit flares around the player never adds up past the budget', () => {
    const g = createFlashGuard();
    g.active = true; g.x = 10; g.y = 10;
    let total = 0;
    // Ascendant: one swing crits six foes 1–1.4 u away; each spawns a hit flash and a crit flare.
    for (let i = 0; i < 6; i++) {
      const a = i, d = 1 + (i % 2) * 0.4;
      total += capFlash(g, 10 + Math.cos(a) * d, 10 + Math.sin(a) * d, 0.55);
      total += capFlash(g, 10 + Math.cos(a) * d, 10 + Math.sin(a) * d, 0.6);
    }
    expect(total).toBeLessThanOrEqual(FLASH_BUDGET + 1e-9);
    expect(total).toBeGreaterThan(0.3);
  });

  it('the budget refills over a fraction of a second', () => {
    const g = createFlashGuard();
    g.active = true;
    g.used = FLASH_BUDGET;
    expect(capFlash(g, 0.5, 0, 0.5)).toBe(0);
    refillFlashGuard(g, 0.2);
    expect(g.used).toBe(0);
    expect(capFlash(g, 0.5, 0, 0.5)).toBeGreaterThan(0);
  });

  it('shock fronts are dimmed by proximity alone (no budget spent)', () => {
    const g = createFlashGuard();
    expect(nearPlayerScale(g, 0, 0)).toBe(1); // no player
    g.active = true; g.x = 5; g.y = 5;
    expect(nearPlayerScale(g, 5, 5)).toBeCloseTo(FLASH_NEAR_SCALE, 9); // a Leap lands on the Revenant
    expect(nearPlayerScale(g, 5 + 1.2, 5)).toBeGreaterThan(FLASH_NEAR_SCALE); // a Slam 1.2 u ahead
    expect(nearPlayerScale(g, 5 + FLASH_GUARD_RADIUS, 5)).toBe(1);
    expect(g.used).toBe(0);
  });
});
