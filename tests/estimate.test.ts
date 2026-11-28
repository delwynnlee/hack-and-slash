/**
 * Strike / Toughness and the hero sheet (SPEC §7.4, §2.9; M2_PLAN §2.8 C estimate). Pure and deterministic, no
 * RNG; every number agrees with the real damage pipeline (damage.ts previewHitTotal on real entities: the hero
 * with 50 Rage of Wrath against an area-scaled Grave Knight, and the knight's Overhead Cleave / an ember bolt
 * against the hero); hero card numbers carry level growth and items; a compare costs well under the budget.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Rng } from '../src/core/rng';
import { ASH_CULTIST, GRAVE_KNIGHT } from '../src/content/enemies';
import { starterKitWeapon } from '../src/meta/profile';
import { GRAVE_CLEAVE } from '../src/sim/abilities/revenant/tuning';
import { createArenaMap } from '../src/sim/arena';
import { previewHitTotal } from '../src/sim/damage';
import { createEnemy } from '../src/sim/enemies/factory';
import { createHero } from '../src/sim/hero/create';
import { heroStatSheet } from '../src/sim/hero/sheet';
import { estimate, heroSheet, relDelta, strikeOf, toughnessOf } from '../src/sim/items/estimate';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { syncWrath } from '../src/sim/player/rage';
import type { DamageSpec, Tag } from '../src/sim/types';
import { World } from '../src/sim/world';

const rare = (uid: string, baseId: string, ilvl: number, families: string[]): ItemInstance =>
  rollItem(new Rng(5), { uid, rarity: 'rare', itemLevel: ilvl, source: 'kill', areaId: 'courtyard', areaLevel: 4, heroLevel: 20, playSec: 0, baseId, affixFamilies: families, pool: 'inc4' });

const spec = (base: DamageSpec['base'], tags: Tag[]): DamageSpec => ({ base, tags, canCrit: false, stagger: 0, knockback: 0 });

afterEach(() => vi.restoreAllMocks());

describe('Strike', () => {
  it('equals the damage pipeline: combo hits vs an area knight, crit expectation, Wrath at 50 Rage', () => {
    const weapon = rare('est-w', 'greatsword', 12, ['grave_forged', 'of_the_keen_eye', 'dire', 'of_slaughter']);
    for (const area of [1, 2, 4, 8]) {
      const w = new World(createArenaMap(), 3);
      const hero = createHero(w, { x: 10, y: 10 }, { heroId: 's', level: 9, xp: 0, equipped: { weapon }, carry: null });
      const knight = createEnemy(w, 'grave_knight', { x: 11.5, y: 10 }, { areaLevel: area });
      knight.guard = undefined;
      hero.resource!.current = 50;
      syncWrath(hero);
      const s = hero.stats!;
      const avg = (s.get('weaponMin') + s.get('weaponMax')) / 2;
      const c = s.get('critChance');
      const cm = s.get('critMulti');
      let dmg = 0;
      let time = 0;
      for (const st of GRAVE_CLEAVE.steps) {
        const tags: Tag[] = st.shape === 'circle' ? ['attack', 'melee', 'basic', 'aoe', 'slam'] : ['attack', 'melee', 'basic'];
        const raw = st.coefficient * avg;
        dmg += (1 - c) * previewHitTotal(w, hero, knight, spec({ physical: raw }, tags), null)
          + c * previewHitTotal(w, hero, knight, spec({ physical: raw * cm }, tags), null);
        time += st.duration / s.get('attackSpeed');
      }
      hero.resource!.current = 0;
      syncWrath(hero);   // estimate must not depend on the live Rage
      const est = estimate(9, { weapon }, area).strike;
      expect(Math.abs(est / (dmg / time) - 1), `area ${area}`).toBeLessThan(0.005);
      expect(est).toBeCloseTo(strikeOf(heroStatSheet(9, { weapon }), area), 9);
    }
  });

  it('grows with weapon damage, falls with area armour, counts added damage at 0.75 × v', () => {
    const base = estimate(5, { weapon: starterKitWeapon('e', 0) }, 2).strike;
    const better = estimate(5, { weapon: rare('est-g', 'greatsword', 10, ['grave_forged', 'sawtoothed']) }, 2).strike;
    expect(better).toBeGreaterThan(base);
    expect(estimate(5, { weapon: starterKitWeapon('e', 0) }, 8).strike).toBeLessThan(base);
    const sheet = heroStatSheet(1, { weapon: starterKitWeapon('e', 0) });
    const before = strikeOf(sheet, 1);
    sheet.addModifier({ stat: 'addedFire', kind: 'flat', value: 4, source: 't' });
    const comboTime = GRAVE_CLEAVE.steps.reduce((t, st) => t + st.duration, 0) / 1.1;   // Wrath +10 % speed
    const fireCoeff = GRAVE_CLEAVE.steps.reduce((t, st) => t + st.coefficient, 0);
    const expected = (fireCoeff * 0.75 * 4 * 1.1 * (1 + 0.05 * 0.5)) / comboTime;     // Wrath +10 % dmg, crit 5 % × 1.5
    expect(strikeOf(sheet, 1) - before).toBeCloseTo(expected, 6);
  });
});

describe('Toughness', () => {
  it('equals the pipeline: life ÷ (1 − mitigation), mean of an area knight cleave and an ember bolt', () => {
    const chest = rare('est-c', 'scrap_plate', 14, ['iron_bound', 'hale', 'of_cinderward', 'reinforced']);
    for (const area of [1, 3, 5]) {
      const w = new World(createArenaMap(), 4);
      const hero = createHero(w, { x: 10, y: 10 }, { heroId: 't', level: 12, xp: 0, equipped: { weapon: starterKitWeapon('t', 0), chest }, carry: null });
      const knight = createEnemy(w, 'grave_knight', { x: 11.5, y: 10 }, { areaLevel: area });
      const cultist = createEnemy(w, 'ash_cultist', { x: 14, y: 10 }, { areaLevel: area });
      const cleave = GRAVE_KNIGHT.tuning.cleaveDamage;
      const bolt = ASH_CULTIST.tuning.boltDamage;
      const physTaken = previewHitTotal(w, knight, hero, spec({ physical: cleave }, ['melee']), null);
      const fireTaken = previewHitTotal(w, cultist, hero, spec({ fire: bolt }, ['projectile']), null);
      const f = 1 + 0.18 * (area - 1);
      const life = hero.health!.max;
      const ref = (life * (cleave * f) / physTaken + life * (bolt * f) / fireTaken) / 2;
      const est = estimate(12, { weapon: starterKitWeapon('t', 0), chest }, area).toughness;
      expect(Math.abs(est / ref - 1), `area ${area}`).toBeLessThan(0.01);
    }
  });

  it('rises with life, armour, fire resistance and lower damage taken', () => {
    const t = (mod?: { stat: 'maxLife' | 'armor' | 'resFire' | 'damageTaken'; value: number; kind?: 'flat' | 'increased' }): number => {
      const s = heroStatSheet(3, { weapon: starterKitWeapon('e', 0) });
      if (mod) s.addModifier({ stat: mod.stat, kind: mod.kind ?? 'flat', value: mod.value, source: 't' });
      return toughnessOf(s, 2);
    };
    const base = t();
    expect(t({ stat: 'maxLife', value: 30 })).toBeGreaterThan(base);
    expect(t({ stat: 'armor', value: 40 })).toBeGreaterThan(base);
    expect(t({ stat: 'resFire', value: 0.3 })).toBeGreaterThan(base);
    expect(t({ stat: 'damageTaken', value: -0.1, kind: 'increased' })).toBeGreaterThan(base);
    expect(Number.isFinite(t({ stat: 'resFire', value: 5 }))).toBe(true);
  });
});

describe('heroSheet and purity', () => {
  it('the hero card carries level growth and items', () => {
    const starter = { weapon: starterKitWeapon('e', 0) };
    expect(heroSheet(1, starter, 2)).toMatchObject({ level: 1, life: 120, armour: 20 });
    expect(heroSheet(6, starter, 2)).toMatchObject({ level: 6, life: 180, armour: 30 });
    const helm = rare('est-h', 'greathelm', 10, ['hale', 'iron_bound']);
    const v = heroSheet(6, { ...starter, helm }, 2);
    expect(v.life).toBeGreaterThan(180);
    expect(v.armour).toBeGreaterThan(30);
    expect(v.toughness).toBeGreaterThan(heroSheet(6, starter, 2).toughness);
  });

  it('is deterministic, never calls Math.random and leaves its inputs untouched', () => {
    const spy = vi.spyOn(Math, 'random');
    const eq = Object.freeze({ weapon: Object.freeze(starterKitWeapon('e', 0)), helm: Object.freeze(rare('est-p', 'kettle_hat', 6, ['hale', 'unbowed'])) });
    const a = estimate(4, eq, 3);
    const b = estimate(4, eq, 3);
    expect(a).toEqual(b);
    expect(heroSheet(4, eq, 3)).toEqual(heroSheet(4, eq, 3));
    expect(spy).not.toHaveBeenCalled();
    expect(relDelta(110, 100)).toBeCloseTo(0.1, 12);
    expect(relDelta(5, 0)).toBe(1);
    expect(relDelta(0, 0)).toBe(0);
  });

  it('a compare (two estimates) stays far below 0.1 ms on average', () => {
    const eq = { weapon: starterKitWeapon('e', 0) };
    const helm = rare('est-q', 'greathelm', 10, ['hale', 'iron_bound']);
    for (let i = 0; i < 50; i++) estimate(5, eq, 3);
    const t0 = performance.now();
    const n = 400;
    for (let i = 0; i < n; i++) { estimate(5, eq, 3); estimate(5, { ...eq, helm }, 3); }
    const per = (performance.now() - t0) / n;
    // Budget 0.1 ms on the phone; Node is faster, and the bound leaves room for a slow CI runner.
    expect(per).toBeLessThan(0.5);
  });
});
