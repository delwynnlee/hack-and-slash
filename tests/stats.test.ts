import { describe, expect, it } from 'vitest';
import { STAT_DEFAULTS, Stats, createStats, isPoolStat, moreMultiplier } from '../src/sim/stats';
import type { StatBreakdown, StatId, StatModifier, StatSheet } from '../src/sim/types';

const mod = (stat: StatId, kind: StatModifier['kind'], value: number, source = 'test'): StatModifier => ({ stat, kind, value, source });

describe('Stats defaults', () => {
  it('uses documented defaults and 0 for everything else', () => {
    const s = new Stats();
    expect(s.get('attackSpeed')).toBe(1);
    expect(s.get('castSpeed')).toBe(1);
    expect(s.get('critChance')).toBe(0.05);
    expect(s.get('critMulti')).toBe(1.5);
    expect(s.get('moveSpeed')).toBe(5);
    expect(s.get('dodgeRecharge')).toBe(1.6);
    expect(s.get('staggerPower')).toBe(1);
    expect(s.get('knockback')).toBe(1);
    expect(s.get('damageTaken')).toBe(1);
    expect(s.get('maxLife')).toBe(0);
    expect(s.get('fireDamage')).toBe(0);
    expect(STAT_DEFAULTS.critMulti).toBe(1.5);
  });

  it('constructor overrides defaults; setBase/getBase round-trip', () => {
    const s = createStats({ maxLife: 120, critChance: 0.12 });
    expect(s).toBeInstanceOf(Stats);
    expect(s.get('maxLife')).toBe(120);
    expect(s.get('critChance')).toBe(0.12);
    s.setBase('armor', 20);
    expect(s.getBase('armor')).toBe(20);
    expect(s.get('armor')).toBe(20);
  });
});

describe('scalar stats', () => {
  it('final = (base + Σflat) × (1 + Σincreased) × Π(1 + more)', () => {
    const s = new Stats({ maxLife: 100 });
    s.addModifier(mod('maxLife', 'flat', 20));
    s.addModifier(mod('maxLife', 'increased', 0.5));
    s.addModifier(mod('maxLife', 'increased', 0.25));
    s.addModifier(mod('maxLife', 'more', 0.2));
    s.addModifier(mod('maxLife', 'more', 0.1));
    expect(s.get('maxLife')).toBeCloseTo(120 * 1.75 * 1.2 * 1.1, 9);
  });

  it('attackSpeed with increased and more modifiers', () => {
    const s = new Stats();
    s.addModifier(mod('attackSpeed', 'increased', 0.25));
    s.addModifier(mod('attackSpeed', 'more', 0.2));
    expect(s.get('attackSpeed')).toBeCloseTo(1.5, 9);
  });

  it('breakdown reports components, uncapped and final', () => {
    const s = new Stats({ maxLife: 100 });
    s.addModifier(mod('maxLife', 'flat', 10));
    s.addModifier(mod('maxLife', 'increased', 0.1));
    s.addModifier(mod('maxLife', 'more', 0.5));
    const b: StatBreakdown = s.breakdown('maxLife');
    expect(b.base).toBe(100);
    expect(b.flat).toBe(10);
    expect(b.increased).toBeCloseTo(0.1, 9);
    expect(b.more).toEqual([0.5]);
    expect(b.uncapped).toBeCloseTo(110 * 1.1 * 1.5, 9);
    expect(b.final).toBeCloseTo(b.uncapped, 9);
  });
});

describe('pool stats', () => {
  it('get() = base + Σflat + Σincreased and excludes more', () => {
    const s = new Stats();
    s.addModifier(mod('fireDamage', 'flat', 0.1));
    s.addModifier(mod('fireDamage', 'increased', 0.2));
    s.addModifier(mod('fireDamage', 'more', 0.5));
    s.addModifier(mod('fireDamage', 'more', 0.2));
    expect(s.get('fireDamage')).toBeCloseTo(0.3, 9);
    const b = s.breakdown('fireDamage');
    expect(b.more).toEqual([0.5, 0.2]);
    expect(b.uncapped).toBeCloseTo(0.3, 9);
    expect(moreMultiplier(s, 'fireDamage')).toBeCloseTo(1.8, 9);
  });

  it('critChance pool adds to the 5 % default', () => {
    const s = new Stats();
    s.addModifier(mod('critChance', 'flat', 0.07));
    expect(s.get('critChance')).toBeCloseTo(0.12, 9);
  });

  it('classifies pool vs scalar stats', () => {
    for (const id of ['resFire', 'critChance', 'damage', 'meleeDamage', 'lifeSteal', 'blockChance', 'cooldownRecovery'] as StatId[]) expect(isPoolStat(id)).toBe(true);
    for (const id of ['maxLife', 'armor', 'attackSpeed', 'critMulti', 'moveSpeed', 'blockReduction', 'damageTaken'] as StatId[]) expect(isPoolStat(id)).toBe(false);
  });

  it('moreMultiplier works on foreign StatSheet implementations via breakdown()', () => {
    const sheet: StatSheet = {
      get: () => 0, setBase: () => undefined, getBase: () => 0, addModifier: () => undefined, removeBySource: () => undefined,
      breakdown: () => ({ base: 0, flat: 0, increased: 0, more: [0.5, 1], uncapped: 0, final: 0 }),
    };
    expect(moreMultiplier(sheet, 'damage')).toBeCloseTo(3, 9);
  });
});

describe('modifier lifecycle and caching', () => {
  it('removeBySource removes only that source and invalidates the cache', () => {
    const s = new Stats({ armor: 10 });
    s.addModifier(mod('armor', 'flat', 5, 'helm'));
    s.addModifier(mod('armor', 'increased', 1, 'chest'));
    s.addModifier(mod('maxLife', 'flat', 50, 'helm'));
    expect(s.get('armor')).toBe(30);
    expect(s.get('maxLife')).toBe(50);
    expect(s.hasSource('helm')).toBe(true);
    s.removeBySource('helm');
    expect(s.get('armor')).toBe(20);
    expect(s.get('maxLife')).toBe(0);
    expect(s.hasSource('helm')).toBe(false);
    s.removeBySource('chest');
    expect(s.get('armor')).toBe(10);
  });

  it('setBase invalidates the cached final and bumps version', () => {
    const s = new Stats({ maxLife: 100 });
    s.addModifier(mod('maxLife', 'increased', 0.5));
    expect(s.get('maxLife')).toBe(150);
    const v = s.version;
    s.setBase('maxLife', 200);
    expect(s.version).toBeGreaterThan(v);
    expect(s.get('maxLife')).toBe(300);
  });

  it('throws on unknown stat ids', () => {
    const s = new Stats();
    expect(() => s.get('nope' as StatId)).toThrow(/Unknown stat/);
    expect(() => s.addModifier(mod('bogus' as StatId, 'flat', 1))).toThrow(/Unknown stat/);
  });
});

describe('clamps', () => {
  it('attackSpeed and castSpeed never drop below 0.2', () => {
    const s = new Stats();
    s.addModifier(mod('attackSpeed', 'increased', -5));
    s.addModifier(mod('castSpeed', 'more', -0.99));
    expect(s.get('attackSpeed')).toBe(0.2);
    expect(s.get('castSpeed')).toBe(0.2);
    expect(s.breakdown('attackSpeed').uncapped).toBeLessThan(0);
  });

  it('critChance is clamped to 0..1 and critMulti ≥ 1', () => {
    const s = new Stats();
    s.addModifier(mod('critChance', 'flat', 3));
    s.addModifier(mod('critMulti', 'flat', -4));
    expect(s.get('critChance')).toBe(1);
    expect(s.get('critMulti')).toBe(1);
    s.removeBySource('test');
    s.addModifier(mod('critChance', 'flat', -1));
    expect(s.get('critChance')).toBe(0);
  });

  it('moveSpeed ≥ 0.5 for mobile entities; immobile (base 0) stays 0', () => {
    const s = new Stats();
    s.addModifier(mod('moveSpeed', 'increased', -3));
    expect(s.get('moveSpeed')).toBe(0.5);
    const dummy = new Stats({ moveSpeed: 0 });
    expect(dummy.get('moveSpeed')).toBe(0);
  });

  it('resists floor at -1 but stay uncapped above 0.75 (cap is applied in damage)', () => {
    const s = new Stats({ resFire: 0.9, resCold: -3 });
    expect(s.get('resFire')).toBeCloseTo(0.9, 9);
    expect(s.breakdown('resFire').uncapped).toBeCloseTo(0.9, 9);
    expect(s.get('resCold')).toBe(-1);
  });

  it('blockChance 0..0.75, damageTaken ≥ 0.1, life/armor never negative or NaN', () => {
    const s = new Stats({ blockChance: 2, damageTaken: 0.01, maxLife: -10, armor: NaN });
    expect(s.get('blockChance')).toBe(0.75);
    expect(s.get('damageTaken')).toBe(0.1);
    expect(s.get('maxLife')).toBe(0);
    expect(s.get('armor')).toBe(0);
    s.addModifier(mod('lifeRegen', 'flat', NaN));
    expect(s.get('lifeRegen')).toBe(0);
  });
});
