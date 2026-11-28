/**
 * Hero parity (SPEC §3.5, M2_PLAN §2.8 C): a fresh Lv 1 hero wearing only the starter Rusted Greatsword equals the
 * Hollow lab Revenant — life, armour, poise, Rage and weapon 9–15 identical, every other stat identical except
 * the greatsword's +8 % area implicit and −5 % stagger drawback, the same abilities and pools, and the estimated
 * combo DPS within ±5 % (identical here: neither difference enters Strike).
 */
import { describe, expect, it } from 'vitest';
import { newHeroDoc, heroSpecOf, starterKitWeapon } from '../src/meta/profile';
import { createArenaMap } from '../src/sim/arena';
import { createHero } from '../src/sim/hero/create';
import { estimate, strikeOf, toughnessOf } from '../src/sim/items/estimate';
import { createPlayer } from '../src/sim/player/create';
import { STAT_IDS } from '../src/sim/types';
import type { StatId } from '../src/sim/types';
import { World } from '../src/sim/world';

const POS = { x: 13, y: 13 };

function pair() {
  const a = new World(createArenaMap(), 7);
  const b = new World(createArenaMap(), 7);
  const lab = createPlayer(a, { ...POS }, 'hollow');
  const hero = createHero(b, { ...POS }, { heroId: 'hp', level: 1, xp: 0, equipped: { weapon: starterKitWeapon('hp', 0) }, carry: null });
  return { a, b, lab, hero };
}

describe('hero parity: Lv 1 + starter kit = the Hollow Revenant', () => {
  it('pools, weapon 9–15 and every stat except the two greatsword lines', () => {
    const { lab, hero } = pair();
    expect(hero.health?.max).toBe(lab.health?.max);
    expect(hero.health?.hp).toBe(lab.health?.hp);
    expect(hero.poise?.max).toBe(lab.poise?.max);
    expect(hero.resource?.max).toBe(lab.resource?.max);
    expect(hero.resource?.current).toBe(0);
    expect(hero.stats?.get('weaponMin')).toBe(9);
    expect(hero.stats?.get('weaponMax')).toBe(15);
    expect(hero.stats?.get('armor')).toBe(20);
    expect(hero.stats?.get('maxLife')).toBe(120);
    const differ: StatId[] = [];
    for (const id of STAT_IDS) if (Math.abs((hero.stats?.get(id) ?? 0) - (lab.stats?.get(id) ?? 0)) > 1e-12) differ.push(id);
    expect(differ.sort()).toEqual(['areaOfEffect', 'staggerPower']);
    expect(hero.stats?.get('areaOfEffect')).toBeCloseTo(0.08, 12);
    expect(hero.stats?.get('staggerPower')).toBeCloseTo(0.95, 12);
  });

  it('the same loadout, flasks, dodges and tier; the hero fields are set', () => {
    const { lab, hero } = pair();
    const ps = hero.player!;
    const ls = lab.player!;
    expect(ps.primaryId).toBe(ls.primaryId);
    expect(ps.slots.map((s) => s?.abilityId)).toEqual(['ruinous_leap', 'reaping_gale', 'earthsplitter']);
    expect(ps.slots.map((s) => s?.cooldownMax)).toEqual(ls.slots.map((s) => s?.cooldownMax));
    expect([ps.potionCharges, ps.potionMax, ps.dodgeCharges, ps.dodgeMax]).toEqual([ls.potionCharges, ls.potionMax, ls.dodgeCharges, ls.dodgeMax]);
    expect(ps.powerTier).toBe('hollow');
    expect(ps.level).toBe(1);
    expect(ps.heroId).toBe('hp');
    expect(ps.xp).toBe(0);
    expect(ps.xpToNext).toBe(200);
    expect(ls.heroId).toBeUndefined();
  });

  it('estimated combo DPS within ±5 % at every courtyard area (and Toughness equal)', () => {
    const { lab, hero } = pair();
    for (const area of [1, 2, 3, 4]) {
      const sh = strikeOf(hero.stats!, area);
      const sl = strikeOf(lab.stats!, area);
      expect(sh).toBeGreaterThan(0);
      expect(Math.abs(sh / sl - 1)).toBeLessThanOrEqual(0.05);
      expect(toughnessOf(hero.stats!, area)).toBeCloseTo(toughnessOf(lab.stats!, area), 9);
    }
  });

  it('the profile path builds the same hero (newHeroDoc → heroSpecOf → createHero) and estimate agrees with the entity', () => {
    const doc = newHeroDoc('hq', 42, 1000);
    const spec = heroSpecOf(doc, null);
    expect(Object.keys(spec.equipped)).toEqual(['weapon']);
    expect(spec.equipped.weapon).toMatchObject({ baseId: 'greatsword', rarity: 'common', itemLevel: 1, affixes: [], sockets: { max: 0 }, acquired: { source: 'start' } });
    const w = new World(createArenaMap(), 3);
    const h = createHero(w, { ...POS }, spec);
    const est = estimate(1, spec.equipped, 2);
    expect(est.strike).toBeCloseTo(strikeOf(h.stats!, 2), 9);
    expect(est.toughness).toBeCloseTo(toughnessOf(h.stats!, 2), 9);
  });

  it('a spec without a weapon item (test worlds) swings the M1 9–15 instead of 0, and the estimate agrees', () => {
    const w = new World(createArenaMap(), 3);
    const h = createHero(w, { ...POS }, { heroId: 'nw', level: 1, xp: 0, equipped: {}, carry: null });
    expect([h.stats!.get('weaponMin'), h.stats!.get('weaponMax')]).toEqual([9, 15]);
    expect(estimate(1, {}, 2).strike).toBeCloseTo(strikeOf(h.stats!, 2), 9);
    expect(estimate(1, {}, 2).strike).toBeCloseTo(estimate(1, { weapon: starterKitWeapon('nw', 0) }, 2).strike, 9);
  });
});
