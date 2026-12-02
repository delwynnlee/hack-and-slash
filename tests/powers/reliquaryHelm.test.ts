import { describe, expect, it } from 'vitest';
import { dealDamage } from '../../src/sim/combat';
import { heroCarry } from '../../src/sim/hero/create';
import { installPowers } from '../../src/sim/items/powers';
import { getStatus, removeStatus } from '../../src/sim/status';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spawnFighter, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const helm = sampleNamedItem('ironSaint');

describe('Reliquary Helm of the Iron Saint', () => {
  it.each([0.8, 1.2])('breaking enemy poise grants Fortify and refunds %s s on slotted cooldowns', recover => {
    const { w, hero, foe } = powerWorld();
    const slots = hero.player!.slots;
    slots[0]!.cooldown = 5;
    slots[1]!.cooldown = 0.7;
    hero.player!.dodgeRecharge = 2;
    const completed: string[] = [];
    w.events.on('cooldownCompleted', e => completed.push(e.abilityId));
    installPowers(w, hero, { helm: { ...helm, powerRolls: { recover } } });
    w.events.emit('staggered', { source: foe, target: hero });
    w.events.emit('staggered', { source: hero, target: hero });
    expect(slots[0]!.cooldown).toBe(5);
    expect(getStatus(hero, 'fortify')).toBeUndefined();

    const rng = w.rng.state;
    dealDamage(w, hero, foe, spec({ stagger: 1000 }));
    expect(slots.map(s => s?.cooldown)).toEqual([5 - recover, 0, 0]);
    expect(completed).toEqual([slots[1]!.abilityId]);
    expect(hero.player!.dodgeRecharge).toBe(2);
    expect(getStatus(hero, 'fortify')).toMatchObject({ remaining: 3 });
    expect(w.rng.state).toBe(rng);
  });

  it.each(['normal', 'boss'] as const)('separates Fortify and recovery, including on a %s and after re-equipping', rank => {
    const { w, hero, foe } = powerWorld();
    const slot = hero.player!.slots[0]!;
    slot.cooldown = 10;
    foe.rank = rank;
    const stagger = () => w.events.emit('staggered', { source: hero, target: foe });
    installPowers(w, hero, { helm });
    stagger();
    removeStatus(w, hero, 'fortify');
    installPowers(w, hero, {});
    w.time = 0.5;
    stagger();
    installPowers(w, hero, { helm });
    const recoveryIcd = rank === 'boss' ? 3 : 1;
    w.time = recoveryIcd - 0.01;
    stagger();
    expect(slot.cooldown).toBe(9);
    expect(getStatus(hero, 'fortify')).toBeUndefined();
    w.time = recoveryIcd;
    stagger();
    expect(slot.cooldown).toBe(8);
    expect(getStatus(hero, 'fortify')).toBeUndefined();
    w.time = 4;
    stagger();
    expect(getStatus(hero, 'fortify')).toMatchObject({ remaining: 3 });
    installPowers(w, hero, {});
    removeStatus(w, hero, 'fortify');
    const before = slot.cooldown;
    w.time = 10;
    stagger();
    expect(slot.cooldown).toBe(before);
    expect(getStatus(hero, 'fortify')).toBeUndefined();
  });

  it.each([false, true])('carries both cooldowns to another chamber (save reloaded = %s)', reload => {
    const a = powerWorld();
    a.foe.rank = 'boss';
    installPowers(a.w, a.hero, { helm });
    a.w.events.emit('staggered', { source: a.hero, target: a.foe });
    a.w.time = 1;
    const carry = heroCarry(a.w, a.hero);
    const { w, hero } = makeChamberWorld({ heroSpec: { carry: reload ? JSON.parse(JSON.stringify(carry)) : carry } });
    const foe = spawnFighter(w);
    installPowers(w, hero!, { helm });
    const slot = hero!.player!.slots[0]!;
    slot.cooldown = 5;
    const stagger = () => w.events.emit('staggered', { source: hero, target: foe });
    w.time = 1.99;
    stagger();
    expect(slot.cooldown).toBe(5);
    w.time = 2;
    stagger();
    expect(slot.cooldown).toBe(4);
    expect(getStatus(hero!, 'fortify')).toBeUndefined();
    w.time = 3;
    stagger();
    expect(getStatus(hero!, 'fortify')).toBeDefined();
  });
});
