import { describe, expect, it } from 'vitest';
import { abilityParam } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { SIM_DT, stepWorld } from '../../src/sim/step';
import { emptyIntent } from '../../src/sim/types';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spawnFighter } from '../helpers/combatHarness';
import { powerWorld } from '../helpers/powers';

describe('Mantle of the Ceaseless Gale', () => {
  it('trades life for sustained Gale after its Rage runs out, caps radius growth and stops at the life floor', () => {
    const { w, hero, foe } = powerWorld();
    foe.remove = true;
    const state = w.rng.state;
    installPowers(w, hero, { chest: sampleNamedItem('ceaselessGale') });
    expect(w.rng.state).toBe(state);
    hero.stats!.setBase('lifeRegen', 0);
    hero.resource!.current = 15;
    let damageEvents = 0;
    w.events.on('damageTaken', ({ target }) => { if (target === hero) damageEvents++; });
    const spin = (press = false) => {
      const input = emptyIntent();
      input.abilityPressed[1] = press;
      input.abilityHeld[1] = true;
      stepWorld(w, input, SIM_DT);
    };
    const radii: number[] = [];
    for (let i = 0; i < 480; i++) {
      spin(i === 0);
      for (const fx of w.drainFx()) if (fx.type === 'swing' && fx.style === 'spin') radii.push(fx.radius);
    }
    expect(hero.resource!.current).toBe(0);
    expect(hero.action?.data.mode).toBe(1);
    const before = hero.health!.hp;
    for (let i = 0; i < 60; i++) spin();
    expect(before - hero.health!.hp).toBeCloseTo(hero.health!.max * 0.015);
    expect(radii.at(-1)! - radii[0]).toBeCloseTo(0.9);
    expect(damageEvents).toBe(0);
    hero.health!.hp = hero.health!.max * 0.1;
    spin();
    expect(hero.action?.data.mode).not.toBe(1);
    expect(hero.health!.hp).toBeCloseTo(hero.health!.max * 0.1);
  });

  it('doubles the first Gale bleed application and restores each ability parameter on unequip', () => {
    const { w, hero } = powerWorld();
    const target = spawnFighter(w, { pos: { x: hero.pos.x + 1, y: hero.pos.y }, life: 5000, poise: 10000 });
    hero.resource!.current = 100;
    installPowers(w, hero, { chest: sampleNamedItem('ceaselessGale') });
    const stacks: number[] = [];
    w.events.on('statusApplied', (ev) => {
      if (ev.status === 'bleed' && ev.target === target) stacks.push(target.statuses.find((s) => s.id === 'bleed')!.stacks);
    });
    for (let i = 0; i < 240 && stacks.length === 0; i++) {
      const input = emptyIntent();
      input.abilityPressed[1] = i === 0;
      input.abilityHeld[1] = true;
      stepWorld(w, input, SIM_DT);
    }
    expect(stacks[0]).toBe(2);
    installPowers(w, hero, {});
    for (const key of ['lifeDrainWhenEmpty', 'radiusGrowth', 'radiusGrowthMax']) {
      expect(abilityParam(hero, 'reaping_gale', key, 0)).toBe(0);
    }
    expect(abilityParam(hero, 'reaping_gale', 'bleedStacks', 1)).toBe(1);
  });
});
