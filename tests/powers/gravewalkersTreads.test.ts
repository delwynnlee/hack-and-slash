import { describe, expect, it } from 'vitest';
import { emitStrikeResolved } from '../../src/sim/abilities/revenant/shared';
import { dealDamage } from '../../src/sim/combat';
import { previewHitTotal } from '../../src/sim/damage';
import { simTimerCount, updateFields } from '../../src/sim/fields';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import type { DamageSpec } from '../../src/sim/types';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spec, spawnFighter } from '../helpers/combatHarness';
import { powerWorld } from '../helpers/powers';

function setup(more = 64) {
  const { w, hero, foe } = powerWorld();
  const item = sampleNamedItem('gravewalkersTreads');
  item.powerRolls = { more };
  installPowers(w, hero, { boots: item });
  const attack = spec({ abilityId: 'grave_cleave', tags: ['attack', 'melee', 'basic'], base: { physical: 100 } });
  const preview = (hit = attack) => previewHitTotal(w, hero, foe, hit, null);
  return { w, hero, foe, item, attack, preview };
}

describe("Gravewalker's Treads", () => {
  it.each([50, 64, 70])('empowers every target of the next strike by its %i%% roll and +40 stagger', (more) => {
    const { w, hero, foe, attack, preview } = setup(more);
    const other = spawnFighter(w, { life: 500 });
    const baseline = preview();
    const rng = w.rng.state;
    w.events.emit('dodged', { entity: foe });
    expect(preview()).toBe(baseline);
    w.events.emit('dodged', { entity: hero });
    expect(preview()).toBeCloseTo(baseline * (1 + more / 100), 0);
    expect(w.rng.state).toBe(rng);

    for (const target of [foe, other]) {
      const poise = target.poise!.current;
      const expected = previewHitTotal(w, hero, target, attack, null);
      expect(dealDamage(w, hero, target, attack)?.total).toBe(expected);
      expect(target.poise!.current).toBeCloseTo(poise - 40 * hero.stats!.get('staggerPower'));
    }
    const empowered = preview();
    emitStrikeResolved(w, hero, attack.abilityId!, attack.tags, hero.pos.x, hero.pos.y, 2);
    expect(preview()).toBeCloseTo(empowered / (1 + more / 100), 0);
  });

  it('keeps the bonus off secondary damage and spends it on a missed strike', () => {
    const { w, hero, foe, preview } = setup();
    const secondary: DamageSpec[] = [
      spec({ tags: ['dot', 'attack'] }), spec({ tags: ['proc', 'attack'] }), spec({ procDepth: 1 }),
      spec({ unscaled: true }), spec({ tags: [] }),
    ];
    const baselines = secondary.map(preview);
    const baseline = preview();
    w.events.emit('dodged', { entity: hero });
    expect(secondary.map(preview)).toEqual(baselines);
    emitStrikeResolved(w, foe, 'slash', ['attack'], foe.pos.x, foe.pos.y, 1);
    expect(preview()).toBeGreaterThan(baseline);
    emitStrikeResolved(w, hero, 'grave_cleave', ['attack'], hero.pos.x, hero.pos.y, 0);
    expect(preview()).toBe(baseline);
  });

  it.each([[-100, 50], [999, 70]])('clamps an out-of-range saved roll of %i to %i%%', (saved, expected) => {
    const { w, hero, preview } = setup(saved);
    const baseline = preview();
    w.events.emit('dodged', { entity: hero });
    expect(preview()).toBeCloseTo(baseline * (1 + expected / 100), 0);
  });

  it('refreshes the two windows independently and expires the movement buff after two seconds', () => {
    const { w, hero, preview } = setup();
    const speed = () => hero.stats!.breakdown('moveSpeed').increased;
    const baseSpeed = speed();
    const damage = preview();
    const rng = w.rng.state;
    w.events.emit('dodged', { entity: hero });
    expect(speed()).toBeCloseTo(baseSpeed + 0.15);
    w.time += 1;
    w.events.emit('dodged', { entity: hero });
    expect(simTimerCount(w)).toBe(1);
    w.time += 1;
    updateFields(w, 0);
    expect(preview()).toBeGreaterThan(damage);
    expect(speed()).toBeCloseTo(baseSpeed + 0.15);
    w.time += 0.5;
    expect(preview()).toBe(damage);
    expect(speed()).toBeCloseTo(baseSpeed + 0.15);
    w.time += 0.5;
    updateFields(w, 0);
    expect(speed()).toBe(baseSpeed);
    expect(simTimerCount(w)).toBe(0);
    expect(w.rng.state).toBe(rng);
  });

  it('removes the active bonuses, timer and listeners when unequipped', () => {
    const { w, hero, item, preview } = setup();
    const damage = preview();
    const speed = hero.stats!.get('moveSpeed');
    w.events.emit('dodged', { entity: hero });
    installPowers(w, hero, {});
    w.events.emit('dodged', { entity: hero });
    expect(preview()).toBe(damage);
    expect(hero.stats!.get('moveSpeed')).toBe(speed);
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    expect(simTimerCount(w)).toBe(0);
    installPowers(w, hero, { boots: item });
    expect(preview()).toBe(damage);
  });
});
