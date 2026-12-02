import { describe, expect, it } from 'vitest';
import { dealDamage } from '../../src/sim/combat';
import { heroCarry } from '../../src/sim/hero/create';
import { installPowers } from '../../src/sim/items/powers';
import { registerLootSource } from '../../src/sim/loot/runtime';
import { applyStatus, getStatus, removeStatus, updateStatuses } from '../../src/sim/status';
import type { DamageSpec, Entity, WorldLike } from '../../src/sim/types';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spawnFighter, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const axe = sampleNamedItem('ninefoldHunger');

function capBleed(w: WorldLike, owner: Entity, target: Entity) {
  applyStatus(w, target, owner, 'bleed', 3, 2, 5);
  for (let i = 0; i < 4; i++) applyStatus(w, target, owner, 'bleed', 3, 2);
}

const tap = spec({ base: { physical: 1 }, tags: ['melee'] });

describe('Ninefold Hunger', () => {
  it('starts boosting on the application after five stacks; the strongest bleed stays the base for four additive steps', () => {
    const { w, hero, foe } = powerWorld();
    const apply = (magnitude: number, stacks = 1) => applyStatus(w, foe, hero, 'bleed', 3, magnitude, stacks)!;
    apply(10, 3);
    apply(8, 2);
    installPowers(w, hero, { weapon: axe });
    const rng = w.rng.state;
    expect(apply(5).magnitude).toBeCloseTo(12);
    expect(apply(11).magnitude).toBeCloseTo(15.4);
    expect(apply(10).magnitude).toBeCloseTo(17.6);
    expect(apply(10).magnitude).toBeCloseTo(19.8);
    expect(apply(10).magnitude).toBeCloseTo(19.8);
    expect(w.rng.state).toBe(rng);

    removeStatus(w, foe, 'bleed');
    expect(apply(10, 5).magnitude).toBe(10);
    applyStatus(w, foe, foe, 'bleed', 3, 10);
    expect(apply(10).magnitude).toBeCloseTo(12);
  });

  it.each([1.2, 1.26, 1.4])('consumes at the cap for the remaining scheduled ticks × %s', burst => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { weapon: { ...axe, powerRolls: { burst } } });
    capBleed(w, hero, foe);
    updateStatuses(w, 0.6); // One tick paid, five remaining.
    const bursts: DamageSpec[] = [];
    w.events.on('damageTaken', ev => { if (ev.spec.fromStatus === 'bleed') bursts.push(ev.spec); });
    const rng = w.rng.state;
    dealDamage(w, hero, foe, { ...tap, tags: ['proc'], procDepth: 1 });
    expect(getStatus(foe, 'bleed')).toBeDefined();
    dealDamage(w, hero, foe, tap);
    expect(bursts).toHaveLength(1);
    expect(bursts[0]).toMatchObject({ tags: ['dot', 'proc'], procDepth: 1, canCrit: false, unscaled: true });
    expect(bursts[0].base.physical).toBeCloseTo(5 * 3.6 * 5 * 0.5 * burst);
    expect(getStatus(foe, 'bleed')).toBeUndefined();
    expect(w.rng.state).toBe(rng);
  });

  it('leaves ordinary hits alone while unequipped; re-equipping keeps the per-target cooldown', () => {
    const { w, hero, foe } = powerWorld();
    const other = spawnFighter(w, { life: 500 });
    installPowers(w, hero, { weapon: axe });
    capBleed(w, hero, foe);
    dealDamage(w, hero, foe, tap);
    capBleed(w, hero, foe);
    installPowers(w, hero, {});
    dealDamage(w, hero, foe, tap);
    expect(getStatus(foe, 'bleed')).toBeDefined();
    installPowers(w, hero, { weapon: axe });
    capBleed(w, hero, other);
    dealDamage(w, hero, other, tap);
    expect(getStatus(other, 'bleed')).toBeUndefined();
    w.time = 0.99;
    dealDamage(w, hero, foe, tap);
    expect(getStatus(foe, 'bleed')).toBeDefined();
    w.time = 1;
    dealDamage(w, hero, foe, tap);
    expect(getStatus(foe, 'bleed')).toBeUndefined();
  });

  it.each([false, true])('restores the timer of the same encounter spawn when a room is rebuilt (JSON = %s)', serialized => {
    const a = powerWorld();
    const spawn = { kind: 'kill' as const, key: 'o:1:d1:f1:r1:s0', pos: a.foe.pos, roomId: 1 };
    registerLootSource(a.foe, spawn);
    installPowers(a.w, a.hero, { weapon: axe });
    capBleed(a.w, a.hero, a.foe);
    dealDamage(a.w, a.hero, a.foe, tap);
    a.w.time = 0.25;
    const carry = heroCarry(a.w, a.hero);
    const b = makeChamberWorld({ heroSpec: { carry: serialized ? JSON.parse(JSON.stringify(carry)) : carry } });
    const hero = b.hero!;
    const foe = spawnFighter(b.w, { life: 500 });
    registerLootSource(foe, spawn);
    installPowers(b.w, hero, { weapon: axe });
    capBleed(b.w, hero, foe);
    dealDamage(b.w, hero, foe, tap);
    expect(getStatus(foe, 'bleed')).toBeDefined();
    b.w.time = 0.75;
    dealDamage(b.w, hero, foe, tap);
    expect(getStatus(foe, 'bleed')).toBeUndefined();
  });
});
