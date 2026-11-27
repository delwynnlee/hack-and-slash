import { describe, expect, it } from 'vitest';
import { easePlate, nameplateAlpha, NAMEPLATE_FADE_SEC, NAMEPLATE_SPAWN_SEC } from '../src/render/entities/nameplate';

describe('elite name plates (polish round 2, D8)', () => {
  it('only elites carry plates', () => {
    expect(nameplateAlpha(false, true, 0)).toBe(0);
    expect(nameplateAlpha(false, false, 0.2)).toBe(0);
  });

  it('show for about 1.5 s after the elite appears, then fade out', () => {
    expect(NAMEPLATE_SPAWN_SEC).toBeGreaterThanOrEqual(1.2);
    expect(NAMEPLATE_SPAWN_SEC).toBeLessThanOrEqual(2);
    expect(nameplateAlpha(true, false, 0)).toBe(1);
    expect(nameplateAlpha(true, false, NAMEPLATE_SPAWN_SEC)).toBe(1);
    const mid = nameplateAlpha(true, false, NAMEPLATE_SPAWN_SEC + NAMEPLATE_FADE_SEC / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(nameplateAlpha(true, false, NAMEPLATE_SPAWN_SEC + NAMEPLATE_FADE_SEC)).toBe(0);
    expect(nameplateAlpha(true, false, 30)).toBe(0);
  });

  it('the targeted elite always shows its plate', () => {
    expect(nameplateAlpha(true, true, 30)).toBe(1);
  });

  it('with three elites on the field long after spawning, only the targeted one shows', () => {
    const shown = [1, 2, 3].map((id) => nameplateAlpha(true, id === 2, 10)).filter((a) => a > 0);
    expect(shown).toEqual([1]);
  });

  it('eases toward the wanted opacity and settles exactly', () => {
    let a = 0;
    for (let i = 0; i < 60; i++) a = easePlate(a, 1, 1 / 60);
    expect(a).toBe(1);
    for (let i = 0; i < 90; i++) a = easePlate(a, 0, 1 / 60);
    expect(a).toBe(0);
    expect(easePlate(0.5, 1, 0)).toBe(0.5);
  });
});
