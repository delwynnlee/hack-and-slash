import { describe, expect, it, vi } from 'vitest';
import { dealDamage } from '../../src/sim/combat';
import { previewHitTotal } from '../../src/sim/damage';
import { simTimerCount, updateFields } from '../../src/sim/fields';
import { heroCarry } from '../../src/sim/hero/create';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const melee = spec({ base: { blood: 10 }, tags: ['melee'], stagger: 200 });
const bolt = spec({ base: { blood: 10 }, tags: ['projectile'] });
const scratch = spec({ base: { blood: 1 }, tags: ['dot'] });

function setup(cooldown = 36) {
  const { w, hero, foe } = powerWorld();
  const item = sampleNamedItem('lastBastion');
  item.powerRolls = { cooldown };
  hero.facing = 0;
  const block = () => hero.stats!.get('blockChance');
  const baseBlock = block();
  installPowers(w, hero, { offhand: item });
  const hitBelowThreshold = () => {
    hero.health!.hp = hero.health!.max * 0.35;
    dealDamage(w, foe, hero, scratch);
  };
  return { w, hero, foe, item, block, baseBlock, hitBelowThreshold };
}

describe('The Last Bastion', () => {
  it('grants block while ready and triggers on a surviving low-life hit, without a proc chance roll', () => {
    const { w, hero, foe, item, block, baseBlock, hitBelowThreshold } = setup();
    const draws = vi.spyOn(w.rng, 'next');
    expect(block()).toBeCloseTo(baseBlock + 0.10);
    hero.health!.hp = hero.health!.max * 0.35 + 1;
    dealDamage(w, foe, hero, scratch);
    expect(block()).toBeCloseTo(baseBlock + 0.10);
    hero.health!.hp = hero.health!.max * 0.3;
    dealDamage(w, foe, hero, { ...scratch, procDepth: 1, tags: ['dot', 'proc'] });
    expect(block()).toBeCloseTo(baseBlock + 0.10);
    hitBelowThreshold();
    expect(block()).toBeCloseTo(baseBlock);
    expect(heroCarry(w, hero).powerCooldowns).toEqual({ [item.uid + ':bastion']: 36 });
    expect(draws).not.toHaveBeenCalled(); // DoTs skip the separate combat block roll.
  });

  it('mitigates frontal hits for four seconds, including projectiles fired from behind the hero', () => {
    const { w, hero, foe, hitBelowThreshold } = setup();
    hitBelowThreshold();
    const draws = vi.spyOn(w.rng, 'next');
    w.time = 3.99;
    expect(previewHitTotal(w, foe, hero, melee, null)).toBe(4);
    foe.pos.x = hero.pos.x - 1.5;
    expect(previewHitTotal(w, foe, hero, melee, null)).toBe(10);
    expect(previewHitTotal(w, foe, hero, bolt, { x: -1, y: 0 })).toBe(4);
    expect(previewHitTotal(w, foe, hero, bolt, { x: 1, y: 0 })).toBe(10);
    expect(previewHitTotal(w, foe, hero, scratch, null)).toBe(1);
    expect(foe.push).toEqual({ x: 0, y: 0 });
    w.time = 4;
    expect(previewHitTotal(w, foe, hero, bolt, { x: -1, y: 0 })).toBe(10);
    expect(draws).not.toHaveBeenCalled();
  });

  it('prevents stagger from either side and repels only melee attackers without a return hit', () => {
    const { w, hero, foe, hitBelowThreshold } = setup();
    const hits: number[] = [];
    w.events.on('hitLanded', ({ target }) => hits.push(target.id));
    hitBelowThreshold();
    hero.health!.hp = hero.health!.max;
    const poise = hero.poise!.current;
    dealDamage(w, foe, hero, bolt);
    expect(foe.push.x).toBe(0);
    const front = dealDamage(w, foe, hero, melee)!;
    expect(front.total).toBe(4);
    expect(foe.push.x).toBe(4);
    foe.push.x = 0;
    foe.pos.x = hero.pos.x - 1.5;
    const back = dealDamage(w, foe, hero, melee)!;
    expect(back.total).toBe(10);
    expect(foe.push.x).toBe(-4);
    expect(hero.poise!.current).toBe(poise);
    expect(hits).toEqual([hero.id, hero.id, hero.id]);
    expect(foe.health!.hp).toBe(foe.health!.max);
  });

  it.each([30, 36, 40])('restores the ready bonus at the rolled %i seconds across re-equip and a resumed chamber', (cooldown) => {
    const { w, hero, item, block, baseBlock, hitBelowThreshold } = setup(cooldown);
    hitBelowThreshold();
    w.time = 3;
    hitBelowThreshold(); // A second hit must not restart the cooldown.
    installPowers(w, hero, {});
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    expect(simTimerCount(w)).toBe(0);
    installPowers(w, hero, { offhand: item });
    expect(block()).toBeCloseTo(baseBlock);

    const carry = heroCarry(w, hero);
    expect(carry.powerCooldowns).toEqual({ [item.uid + ':bastion']: cooldown - 3 });
    const next = makeChamberWorld({ heroSpec: { carry: JSON.parse(JSON.stringify(carry)) } });
    const nextHero = next.hero!;
    installPowers(next.w, nextHero, { offhand: item });
    next.w.time = cooldown - 3.01;
    updateFields(next.w, 0);
    expect(nextHero.stats!.get('blockChance')).toBeCloseTo(baseBlock);
    next.w.time = cooldown - 3;
    updateFields(next.w, 0);
    expect(nextHero.stats!.get('blockChance')).toBeCloseTo(baseBlock + 0.1);
    installPowers(next.w, nextHero, {});
    expect(nextHero.stats!.get('blockChance')).toBeCloseTo(baseBlock);
    expect(simTimerCount(next.w)).toBe(0);
  });
});
