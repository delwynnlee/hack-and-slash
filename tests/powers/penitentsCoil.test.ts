import { describe, expect, it } from 'vitest';
import { dealDamage } from '../../src/sim/combat';
import { previewHitTotal } from '../../src/sim/damage';
import { heroCarry } from '../../src/sim/hero/create';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { getStatus } from '../../src/sim/status';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { makeWorld, spawnFighter, spawnPlayer, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const coil = sampleNamedItem('penitentsCoil');
const blow = (damage: number) => spec({ base: { fire: damage } });

function fighters() {
  const w = makeWorld();
  const hero = spawnPlayer(w, { life: 100, resource: { kind: 'rage', current: 0, max: 100 } });
  const foe = spawnFighter(w);
  return { w, hero, foe };
}

describe("Penitent's Coil", () => {
  it.each([40, 45, 60])('reduces the incoming hit by its %i%% roll, grants Rage and Weakens at the threshold', reduction => {
    const { w, hero, foe } = fighters();
    installPowers(w, hero, { ring1: { ...coil, powerRolls: { reduction } } });
    const rng = w.rng.state;
    const reduced = 20 * (1 - reduction / 100);
    expect(previewHitTotal(w, foe, hero, blow(20), null)).toBeCloseTo(reduced);
    expect(hero.resource!.current).toBe(0);
    expect(foe.statuses).toHaveLength(0);
    let hits = 0;
    w.events.on('damageTaken', () => hits++);
    expect(dealDamage(w, foe, hero, blow(20))!.total).toBeCloseTo(reduced);
    expect(hero.resource!.current).toBe(15);
    expect(getStatus(foe, 'weaken')).toMatchObject({ sourceId: hero.id, remaining: 4 });
    expect(hits).toBe(1);
    expect(w.rng.state).toBe(rng);
  });

  it('evades, outgoing hits and damage-over-time ticks leave Penance ready for the next hit', () => {
    const { w, hero, foe } = fighters();
    installPowers(w, hero, { ring1: coil });
    hero.invulnerableUntil = 1;
    expect(dealDamage(w, foe, hero, blow(19))!.evaded).toBe(true);
    w.time = 1;
    dealDamage(w, hero, foe, blow(1));
    expect(dealDamage(w, foe, hero, { ...blow(1), tags: ['dot'] })!.total).toBe(1);
    expect(hero.resource!.current).toBe(0);
    dealDamage(w, foe, hero, blow(19));
    expect(hero.resource!.current).toBe(15);
    expect(getStatus(foe, 'weaken')).toBeUndefined();
  });

  it('spends Penance on the first hit before its events can start another hit', () => {
    const { w, hero, foe } = fighters();
    const secondAttacker = spawnFighter(w);
    installPowers(w, hero, { ring1: coil });
    const nested: number[] = [];
    w.events.on('hitLanded', ({ source }) => {
      if (source === foe) nested.push(dealDamage(w, secondAttacker, hero, blow(30))!.total);
    });
    expect(dealDamage(w, foe, hero, blow(20))!.total).toBe(11);
    expect(nested).toEqual([30]);
    expect(hero.resource!.current).toBe(15);
    expect(getStatus(foe, 'weaken')).toMatchObject({ sourceId: hero.id });
    expect(getStatus(secondAttacker, 'weaken')).toBeUndefined();
  });

  it('grants 10% of maximum mana to a mana user', () => {
    const { w, hero, foe } = fighters();
    hero.resource = { kind: 'mana', current: 0, max: 80, lastGainAt: 0 };
    installPowers(w, hero, { ring1: coil });
    dealDamage(w, foe, hero, blow(10));
    expect(hero.resource.current).toBe(8);
  });

  it('removes the hook on unequip and keeps its 8-second cooldown on re-equip', () => {
    const { w, hero, foe } = fighters();
    installPowers(w, hero, { ring1: coil });
    const hit = () => dealDamage(w, foe, hero, blow(10))!.total;
    expect(hit()).toBe(5.5);
    installPowers(w, hero, {});
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    expect(hit()).toBe(10);
    installPowers(w, hero, { ring1: coil });
    w.time = 7.99;
    expect(hit()).toBe(10);
    w.time = 8;
    expect(hit()).toBe(5.5);
    expect(hero.resource!.current).toBe(30);
  });

  it.each([false, true])('carries the remaining cooldown into a new world (serialized = %s)', serialized => {
    const a = powerWorld();
    installPowers(a.w, a.hero, { ring1: coil });
    dealDamage(a.w, a.foe, a.hero, blow(10));
    a.w.time = 3;
    const carry = heroCarry(a.w, a.hero);
    expect(carry.powerCooldowns[coil.uid + ':penance']).toBe(5);
    const b = makeChamberWorld({ heroSpec: { carry: serialized ? JSON.parse(JSON.stringify(carry)) : carry } });
    const hero = b.hero!;
    const foe = spawnFighter(b.w);
    installPowers(b.w, hero, { ring1: coil });
    const normal = dealDamage(b.w, foe, hero, blow(10))!.total;
    b.w.time = 5;
    expect(dealDamage(b.w, foe, hero, blow(10))!.total).toBeLessThan(normal);
  });
});
