import { describe, expect, it, vi } from 'vitest';
import { dealDamage, killEntity } from '../../src/sim/combat';
import { fieldsView, updateFields } from '../../src/sim/fields';
import { heroCarry } from '../../src/sim/hero/create';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import type { DamageSpec, Entity } from '../../src/sim/types';
import type { World } from '../../src/sim/world';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { fxOfType, spawnFighter, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const item = sampleNamedItem('listeningHeart');

function voidKill(w: World, hero: Entity) {
  const foe = spawnFighter(w, { pos: { ...hero.pos }, life: 10 });
  return dealDamage(w, hero, foe, spec({ base: { void: 50 } }))!;
}

describe('The Listening Heart', () => {
  it.each([35, 50])('transfers %i%% of each nonvoid type and preserves existing void damage', convert => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { amulet: { ...item, powerRolls: { convert } } });
    const base = { physical: 100, fire: 100, cold: 100, lightning: 100, poison: 100, blood: 100, void: 11 };
    const hit = dealDamage(w, hero, foe, spec({ base, tags: ['dot'], unscaled: true }))!;
    expect(hit.byType).toEqual({ physical: 100 - convert, fire: 100 - convert, cold: 100 - convert, lightning: 100 - convert,
      poison: 100 - convert, blood: 100 - convert, void: 11 + 6 * convert });
    expect(fieldsView(w)).toHaveLength(1);
  });

  it('the mote pulls for 0.8 s then deals a quarter of the resolved hit to nearby enemies, without chaining', () => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { amulet: item });
    const draw = vi.spyOn(w.rng, 'next');
    const kill = dealDamage(w, hero, foe, spec({ base: { fire: 600 } }))!;
    expect(kill.killed).toBe(true);
    const near = spawnFighter(w, { pos: { x: foe.pos.x + 1, y: foe.pos.y }, life: 50 });
    const far = spawnFighter(w, { pos: { x: foe.pos.x + 2.8, y: foe.pos.y }, life: 50 });
    const bursts: DamageSpec[] = [];
    w.events.on('hitLanded', ev => bursts.push(ev.spec));
    w.time = 0.79;
    updateFields(w, 1 / 60);
    expect(near.push.x).toBeLessThan(0);
    expect(far.push.x).toBeLessThan(0);
    expect(near.health!.hp).toBe(50);
    w.time = 0.8;
    updateFields(w, 1 / 60);
    expect(near.alive).toBe(false);
    expect(far.health!.hp).toBe(50);
    expect(bursts).toHaveLength(1);
    expect(bursts[0]).toMatchObject({ base: { void: kill.total / 4 }, procDepth: 1, tags: ['aoe', 'proc'] });
    expect(fieldsView(w)).toHaveLength(0);
    expect(fxOfType(w.drainFx(), 'power')).toEqual([{ type: 'power', fx: 'moteBurst', ownerId: hero.id, pos: foe.pos, radius: 2 }]);
    expect(draw).not.toHaveBeenCalled();
  });

  it('requires a resolved void kill, caps live motes at three, and cancels fields on unequip', () => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { amulet: item });
    killEntity(w, foe, hero, spec({ base: { void: 100 } }));
    expect(fieldsView(w)).toHaveLength(0);
    for (const t of [0, 0.25, 0.5, 0.75]) {
      w.time = t;
      voidKill(w, hero);
    }
    expect(fieldsView(w)).toHaveLength(3);
    installPowers(w, hero, {});
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    expect(fieldsView(w)).toHaveLength(0);
    w.time = 1.6;
    updateFields(w, 1 / 60);
    voidKill(w, hero);
    expect(fieldsView(w)).toHaveLength(0);
    expect(fxOfType(w.drainFx(), 'power')).toHaveLength(0);
  });

  it('the quarter-second creation cooldown survives re-equip, chamber swap and saved carry', () => {
    const { w, hero } = powerWorld();
    installPowers(w, hero, { amulet: item });
    voidKill(w, hero);
    installPowers(w, hero, {});
    w.time = 0.1;
    installPowers(w, hero, { amulet: item });
    voidKill(w, hero);
    expect(fieldsView(w)).toHaveLength(0);
    const carry = heroCarry(w, hero);
    for (const restored of [carry, JSON.parse(JSON.stringify(carry)) as typeof carry]) {
      const next = makeChamberWorld({ heroSpec: { carry: restored } });
      installPowers(next.w, next.hero!, { amulet: item });
      next.w.time = 0.14;
      voidKill(next.w, next.hero!);
      expect(fieldsView(next.w)).toHaveLength(0);
      next.w.time = 0.15;
      voidKill(next.w, next.hero!);
      expect(fieldsView(next.w)).toHaveLength(1);
    }
  });
});
