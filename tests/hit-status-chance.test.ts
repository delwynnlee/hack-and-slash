/**
 * Item status chances (SPEC §3.6; M2_PLAN §3.8 `hit-status-chance`, stream A): bleedChance / poisonChance / burnChance
 * roll in `combat.dealDamage` after a landed attack hit, drawing world.rng ONLY when the chance is > 0, with the default
 * magnitudes Bleed 3 s at 20 %/s of the hit, Poison 3 s at 10 %/s per stack, Burn 3 s at 15 %/s.
 */
import { describe, expect, it } from 'vitest';
import { ITEM_STATUS_CHANCES, dealDamage } from '../src/sim/combat';
import { baseDef } from '../src/sim/items/catalog';
import { getStatus } from '../src/sim/status';
import type { DamageSpec, StatId, Tag } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { makeWorld, spawnFighter, spawnPlayer } from './helpers/combatHarness';
import { rollItem } from '../src/sim/items/roll';
import { Rng } from '../src/core/rng';

const hit = (tags: Tag[], physical = 20): DamageSpec => ({ base: { physical }, tags, canCrit: false, stagger: 0, knockback: 0 });

function pair(seed: number, stats: Partial<Record<StatId, number>>, foeLife = 1000) {
  const w = makeWorld(16, 16, seed);
  const hero = spawnPlayer(w, { pos: { x: 6, y: 8 }, stats });
  const foe = spawnFighter(w, { pos: { x: 7, y: 8 }, life: foeLife });
  return { w, hero, foe };
}

describe('item status chances on attack hits (SPEC §3.6)', () => {
  it('the table is the SPEC default magnitudes', () => {
    expect(ITEM_STATUS_CHANCES).toEqual([
      { stat: 'bleedChance', status: 'bleed', duration: 3, perSecond: 0.2 },
      { stat: 'poisonChance', status: 'poison', duration: 3, perSecond: 0.1 },
      { stat: 'burnChance', status: 'burn', duration: 3, perSecond: 0.15 },
    ]);
  });

  it('draws world.rng only when a chance is > 0 (one draw per positive chance)', () => {
    const none = pair(9, {});
    const s0 = none.w.rng.state;
    dealDamage(none.w, none.hero, none.foe, hit(['attack', 'melee']));
    expect(none.w.rng.state).toBe(s0); // no crit (canCrit false), no block, no chance: no draw
    const one = pair(9, { bleedChance: 0.3 });
    const ref = pair(9, {});
    dealDamage(one.w, one.hero, one.foe, hit(['attack', 'melee']));
    ref.w.rng.next();
    expect(one.w.rng.state).toBe(ref.w.rng.state);
    const three = pair(9, { bleedChance: 0.3, poisonChance: 0.2, burnChance: 0.1 });
    dealDamage(three.w, three.hero, three.foe, hit(['attack']));
    const ref3 = pair(9, {});
    ref3.w.rng.next(); ref3.w.rng.next(); ref3.w.rng.next();
    expect(three.w.rng.state).toBe(ref3.w.rng.state);
  });

  it('applies each status with its default duration and magnitude (a fraction of the hit per second)', () => {
    const { w, hero, foe } = pair(2, { bleedChance: 1, poisonChance: 1, burnChance: 1 });
    const r = dealDamage(w, hero, foe, hit(['attack', 'melee'], 20))!;
    expect(r.total).toBe(20);
    expect(getStatus(foe, 'bleed')).toMatchObject({ remaining: 3, magnitude: 4, stacks: 1, sourceId: hero.id });
    expect(getStatus(foe, 'poison')).toMatchObject({ remaining: 3, magnitude: 2, stacks: 1 });
    expect(getStatus(foe, 'burn')).toMatchObject({ remaining: 3, magnitude: 3 });
  });

  it('never on a spell, a DoT tick, a proc hit, an evaded or zero hit, or a killing blow (and no draw then)', () => {
    const cases: { spec: DamageSpec; foeLife?: number; evade?: boolean }[] = [
      { spec: hit(['spell', 'aoe']) },
      { spec: { ...hit(['attack', 'dot']), unscaled: true } },
      { spec: { ...hit(['attack', 'proc']), procDepth: 1 } },
      { spec: hit(['attack']), evade: true },
      { spec: hit(['attack'], 0) },
      { spec: hit(['attack'], 50), foeLife: 10 },
    ];
    for (const c of cases) {
      const { w, hero, foe } = pair(4, { bleedChance: 1, poisonChance: 0.5 }, c.foeLife ?? 1000);
      if (c.evade) foe.invulnerableUntil = 99;
      const s0 = w.rng.state;
      dealDamage(w, hero, foe, c.spec);
      expect(getStatus(foe, 'bleed'), c.spec.tags.join()).toBeUndefined();
      expect(getStatus(foe, 'poison')).toBeUndefined();
      expect(w.rng.state, c.spec.tags.join()).toBe(s0);
    }
  });

  it('the bleed / poison implicits (#2 Great Axe, #8 Hatchet, #13 Iron Talon) reach the hero sheet and bleed foes', () => {
    expect(baseDef('great_axe')!.implicit.find((l) => l.stat === 'bleedChance')!.values[0]).toBe(10);
    expect(baseDef('hatchet')!.implicit.find((l) => l.stat === 'bleedChance')!.values[0]).toBe(10);
    expect(baseDef('talon')!.implicit.find((l) => l.stat === 'poisonChance')!.values[0]).toBe(10);
    const talon = rollItem(new Rng(3), { uid: 'talontest00001', rarity: 'common', itemLevel: 5, source: 'kill', areaId: 'ossuary', areaLevel: 4, heroLevel: 5, playSec: 0, baseId: 'talon' });
    const { w, hero } = makeDungeonWorld({ seed: 6, heroLevel: 5, heroSpec: { equipped: { weapon: talon } } });
    expect(hero!.stats!.get('poisonChance')).toBeCloseTo(0.1, 10);
    const foe = spawnFighter(w, { pos: { x: hero!.pos.x + 1, y: hero!.pos.y }, life: 100_000 });
    let poisoned = 0;
    for (let i = 0; i < 200; i++) {
      dealDamage(w, hero!, foe, hit(['attack', 'melee'], 10));
      if (getStatus(foe, 'poison')) { poisoned++; foe.statuses.length = 0; }
    }
    expect(poisoned).toBeGreaterThan(5);
    expect(poisoned).toBeLessThan(45);
  });
});
