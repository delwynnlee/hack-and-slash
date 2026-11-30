/**
 * Added damage (SPEC §3.3 range families 4–9, §3.6; M2_PLAN §3.8 `hit-added-damage`, stream A): on an attack strike each
 * added type with v > 0 adds `lerp(v/2, v, t) × coefficient`, t = the weapon roll's own fraction — and draws NO extra
 * RNG. A world without the stats is bit-identical (lab golden covers the lab; here the rng state is compared directly).
 */
import { describe, expect, it } from 'vitest';
import { ADDED_DAMAGE, applyAddedDamage, makeHitSpec, strikeOne, weaponRollFraction } from '../src/sim/abilities/revenant/shared';
import { itemModifierList } from '../src/sim/items/stats';
import { SIM_DT, stepWorld } from '../src/sim/step';
import type { DamageType, Entity, StatId } from '../src/sim/types';
import { emptyIntent } from '../src/sim/types';
import { makeWorld, spawnFighter, spawnPlayer } from './helpers/combatHarness';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { sampleInc2Item } from './fixtures/items/sampleInc2';

const ATTACK = ['attack', 'melee'] as const;

function duel(seed: number, stats: Partial<Record<StatId, number>>): { w: ReturnType<typeof makeWorld>; hero: Entity; foe: Entity } {
  const w = makeWorld(16, 16, seed);
  const hero = spawnPlayer(w, { pos: { x: 6, y: 8 }, stats: { weaponMin: 10, weaponMax: 20, critChance: 0, ...stats } });
  const foe = spawnFighter(w, { pos: { x: 7, y: 8 }, life: 10_000 });
  return { w, hero, foe };
}

describe('added damage on attack strikes (SPEC §3.3, §3.6)', () => {
  it('adds lerp(v/2, v, t) × coefficient of each type, t = the weapon roll fraction', () => {
    const { w, hero, foe } = duel(3, { addedFire: 8, addedVoid: 4 });
    const spec = makeHitSpec({ abilityId: 'test', tags: [...ATTACK], stagger: 0, knockback: 0 });
    const r = strikeOne(w, hero, foe, spec, 1.5, null)!;
    const roll = spec.base.physical! / 1.5;
    const t = (roll - 10) / 10;
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(1);
    expect(spec.base.fire).toBeCloseTo((4 + 4 * t) * 1.5, 10);
    expect(spec.base.void).toBeCloseTo((2 + 2 * t) * 1.5, 10);
    expect(spec.base.cold).toBeUndefined();
    // No resistances on the foe: the result carries the added types (rounded to 0.1).
    expect(r.byType.fire).toBeCloseTo((4 + 4 * t) * 1.5, 1);
    expect(r.byType.void).toBeCloseTo((2 + 2 * t) * 1.5, 1);
  });

  it('draws no extra RNG: the rng state after a strike equals the state without added damage', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const a = duel(seed, {});
      const b = duel(seed, { addedFire: 8, addedCold: 5, addedLightning: 3, addedVoid: 2, addedPoison: 6, addedBlood: 4 });
      const sa = makeHitSpec({ abilityId: 'test', tags: [...ATTACK], stagger: 0, knockback: 0 });
      const sb = makeHitSpec({ abilityId: 'test', tags: [...ATTACK], stagger: 0, knockback: 0 });
      strikeOne(a.w, a.hero, a.foe, sa, 1, null);
      strikeOne(b.w, b.hero, b.foe, sb, 1, null);
      expect(b.w.rng.state).toBe(a.w.rng.state);
      expect(sb.base.physical).toBe(sa.base.physical);
      // Without the stats nothing is written: the spec stays physical-only.
      expect(Object.keys(sa.base)).toEqual(['physical']);
    }
  });

  it('every added stat maps to its own damage type, and t is clamped / 0.5 for an empty range', () => {
    expect(ADDED_DAMAGE.map((a) => `${a.stat}:${a.type}`)).toEqual([
      'addedFire:fire', 'addedCold:cold', 'addedLightning:lightning', 'addedVoid:void', 'addedPoison:poison', 'addedBlood:blood',
    ]);
    const w = makeWorld();
    const flat = spawnPlayer(w, { stats: { weaponMin: 12, weaponMax: 12 } });
    expect(weaponRollFraction(flat, 12)).toBe(0.5);
    const ranged = spawnPlayer(w, { stats: { weaponMin: 10, weaponMax: 20 } });
    expect(weaponRollFraction(ranged, 10)).toBe(0);
    expect(weaponRollFraction(ranged, 20)).toBe(1);
    expect(weaponRollFraction(ranged, 25)).toBe(1);
    for (const a of ADDED_DAMAGE) {
      const e = spawnPlayer(w, { stats: { weaponMin: 10, weaponMax: 20, [a.stat]: 10 } });
      const spec = makeHitSpec({ abilityId: 'test', tags: ['attack'], stagger: 0, knockback: 0 });
      applyAddedDamage(e, spec, 20, 2);
      expect(spec.base[a.type as DamageType]).toBe(20); // t = 1 → v × coefficient
      applyAddedDamage(e, spec, 10, 2);
      expect(spec.base[a.type as DamageType]).toBe(10); // t = 0 → v/2 × coefficient
    }
  });

  it('only attack strikes get it; a reused spec resets a type the next caster does not have', () => {
    const { w, hero, foe } = duel(7, { addedFire: 8 });
    const spell = makeHitSpec({ abilityId: 'test', tags: ['spell', 'aoe'], stagger: 0, knockback: 0 });
    strikeOne(w, hero, foe, spell, 1, null);
    expect(spell.base.fire).toBeUndefined();
    const spec = makeHitSpec({ abilityId: 'test', tags: ['attack'], stagger: 0, knockback: 0 });
    strikeOne(w, hero, foe, spec, 1, null);
    expect(spec.base.fire).toBeGreaterThan(0);
    const plain = spawnPlayer(w, { pos: { x: 6, y: 9 }, stats: { weaponMin: 10, weaponMax: 20 } });
    strikeOne(w, plain, foe, spec, 1, null);
    expect(spec.base.fire).toBe(0);
  });

  it('a hero wearing an added-fire item deals fire with Grave Cleave (item → stat → strike)', () => {
    const ring = sampleInc2Item('addedFireRing'); // Smouldering T5: adds 1–2 fire
    expect(itemModifierList(ring, 'ring1').some((m) => m.stat === 'addedFire' && m.value === 2)).toBe(true);
    const { w, hero } = makeDungeonWorld({ seed: 5, heroSpec: { equipped: { weapon: sampleInc2Item('enhanced3'), ring1: ring } } });
    expect(hero!.stats!.get('addedFire')).toBe(2);
    const foe = spawnFighter(w, { pos: { x: hero!.pos.x + 1.2, y: hero!.pos.y }, life: 10_000 });
    let fire = 0, hits = 0;
    w.events.on('hitLanded', ({ source, target, result }) => {
      if (source === hero && target === foe) { hits++; fire += result.byType.fire ?? 0; }
    });
    hero!.facing = 0;
    for (let i = 0; i < 90; i++) stepWorld(w, { ...emptyIntent(), attackHeld: true, attackPressed: i === 0, aim: { x: 1, y: 0 } }, SIM_DT);
    expect(hits).toBeGreaterThan(0);
    expect(fire).toBeGreaterThan(0);
  });
});
