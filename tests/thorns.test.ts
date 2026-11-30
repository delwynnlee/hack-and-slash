/**
 * Thorns (SPEC §3.6, family 45 Thorned; M2_PLAN §3.8 `thorns`, stream A): a 'melee' hit that dealt damage to a surviving
 * defender with thorns > 0 deals that much physical damage back — unscaled, no crit, tag 'proc', procDepth 1 — so it
 * never answers thorns. No RNG is drawn.
 */
import { describe, expect, it } from 'vitest';
import { dealDamage, thornsSpec } from '../src/sim/combat';
import { itemModifierList } from '../src/sim/items/stats';
import type { DamageSpec, Entity, Tag } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { makeWorld, spawnFighter, spawnPlayer } from './helpers/combatHarness';
import { sampleInc2Item } from './fixtures/items/sampleInc2';

const blow = (tags: Tag[], physical = 15): DamageSpec => ({ base: { physical }, tags, canCrit: false, stagger: 0, knockback: 0, procDepth: 0 });

function setup(thorns: number, foeThorns = 0) {
  const w = makeWorld(16, 16, 3);
  const hero = spawnPlayer(w, { pos: { x: 6, y: 8 }, stats: { thorns, damage: 5 /* +500 %: unscaled thorns ignore it */ } });
  const foe = spawnFighter(w, { pos: { x: 7, y: 8 }, life: 200, stats: { thorns: foeThorns } });
  const hits: { source: Entity | null; target: Entity; spec: DamageSpec; total: number }[] = [];
  w.events.on('damageTaken', ({ source, target, spec, result }) => { hits.push({ source, target, spec, total: result.total }); });
  return { w, hero, foe, hits };
}

describe('thorns (SPEC §3.6)', () => {
  it('a melee hit on the hero reflects the hero\'s thorns as an unscaled physical proc, depth 1, without RNG', () => {
    const { w, hero, foe, hits } = setup(12);
    const s0 = w.rng.state;
    dealDamage(w, foe, hero, blow(['attack', 'melee']));
    expect(hits).toHaveLength(2);
    const back = hits[1];
    expect(back.source).toBe(hero);
    expect(back.target).toBe(foe);
    expect(back.spec.tags).toEqual(['proc']);
    expect(back.spec.procDepth).toBe(1);
    expect(back.spec.unscaled).toBe(true);
    expect(back.spec.canCrit).toBe(false);
    expect(back.total).toBe(12); // unscaled: the hero's +500 % damage pool does not apply; the foe has no armour
    expect(foe.health!.hp).toBe(188);
    expect(w.rng.state).toBe(s0);
    expect(thornsSpec(7)).toMatchObject({ base: { physical: 7 }, stagger: 0, knockback: 0 });
  });

  it('only melee hits that dealt damage; never spells, projectiles, DoTs, evaded or fully blocked hits', () => {
    for (const spec of [blow(['spell', 'aoe']), blow(['attack', 'ranged', 'projectile']), { ...blow(['dot']), unscaled: true }, blow(['attack', 'melee'], 0)]) {
      const { w, hero, foe, hits } = setup(12);
      dealDamage(w, foe, hero, spec);
      expect(hits.filter((h) => h.target === foe), spec.tags.join()).toHaveLength(0);
      void w;
    }
    const ev = setup(12);
    ev.hero.invulnerableUntil = 50;
    dealDamage(ev.w, ev.foe, ev.hero, blow(['attack', 'melee']));
    expect(ev.foe.health!.hp).toBe(200);
  });

  it('thorns never answer thorns (the reflection is a proc, not melee) and a dead defender reflects nothing', () => {
    const { w, hero, foe, hits } = setup(12, 9);
    dealDamage(w, foe, hero, blow(['attack', 'melee']));
    expect(hits).toHaveLength(2); // the blow and one reflection; the foe's thorns ignore the proc
    expect(foe.health!.hp).toBe(188);
    const k = setup(12);
    k.hero.health!.hp = 5;
    dealDamage(k.w, k.foe, k.hero, blow(['attack', 'melee'], 50));
    expect(k.hero.alive).toBe(false);
    expect(k.foe.health!.hp).toBe(200);
  });

  it('the reflection is a proc: it never heals the thorned defender through lifeOnHit or lifeSteal', () => {
    // Review fix: the reflection's source is the defender, and attacker sustain used to run on it (90 HP below, not 85).
    const hp = (thorns: number): { hero: number; foe: number } => {
      const w = makeWorld(16, 16, 3);
      const hero = spawnPlayer(w, { pos: { x: 6, y: 8 }, life: 100, stats: { thorns, lifeOnHit: 5, lifeSteal: 0.5 } });
      const foe = spawnFighter(w, { pos: { x: 7, y: 8 }, life: 200 });
      dealDamage(w, foe, hero, blow(['attack', 'melee'], 15));
      return { hero: hero.health!.hp, foe: foe.health!.hp };
    };
    expect(hp(10)).toEqual({ hero: 85, foe: 190 });
    expect(hp(0)).toEqual({ hero: 85, foe: 200 });
    // The hero's own (non-proc) hits still sustain: + 5 + 0.5 × 15.
    const w = makeWorld(16, 16, 3);
    const hero = spawnPlayer(w, { pos: { x: 6, y: 8 }, life: 100, stats: { lifeOnHit: 5, lifeSteal: 0.5 } });
    hero.health!.hp = 50;
    dealDamage(w, hero, spawnFighter(w, { pos: { x: 7, y: 8 }, life: 200 }), blow(['attack', 'melee'], 15));
    expect(hero.health!.hp).toBeCloseTo(62.5, 6);
  });

  it('a thorned item gives the hero thorns that hit back in a dungeon world', () => {
    const chest = sampleInc2Item('thornedChest'); // Thorned T5 × 1.3 (Magic): 5
    expect(itemModifierList(chest, 'chest').filter((m) => m.stat === 'thorns').map((m) => m.value)).toEqual([5]);
    const { w, hero } = makeDungeonWorld({ seed: 2, heroSpec: { equipped: { weapon: sampleInc2Item('enhanced3'), chest } } });
    expect(hero!.stats!.get('thorns')).toBe(5);
    const foe = spawnFighter(w, { pos: { x: hero!.pos.x + 1, y: hero!.pos.y }, life: 100 });
    dealDamage(w, foe, hero!, blow(['attack', 'melee'], 10));
    expect(foe.health!.hp).toBe(95);
  });
});
