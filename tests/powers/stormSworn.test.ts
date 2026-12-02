import { describe, expect, it, vi } from 'vitest';
import { startFissure, updateFissures } from '../../src/sim/abilities/revenant/earthsplitter';
import { dealDamage } from '../../src/sim/combat';
import { heroCarry } from '../../src/sim/hero/create';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { weaponAverage } from '../../src/sim/items/powers/kit';
import { getStatus } from '../../src/sim/status';
import type { DamageSpec, Entity, Tag, Vec2 } from '../../src/sim/types';
import type { World } from '../../src/sim/world';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { fxOfType, makeWorld, spawnFighter, spawnPlayer, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const item = sampleNamedItem('stormSworn');

function strike(w: World, source: Entity, pos: Vec2, hits = 1, tags: Tag[] = ['slam']) {
  w.events.emit('strikeResolved', { source, pos, hits, tags, abilityId: 'earthsplitter' });
  return fxOfType(w.drainFx(), 'power');
}

describe('Oath of the Storm-Sworn', () => {
  it('Earthsplitter hits with all four segments but calls Thunder at the first impact only', () => {
    const w = makeWorld();
    const hero = spawnPlayer(w, { pos: { x: 2, y: 8 }, stats: { weaponMin: 10, weaponMax: 10 } });
    for (const x of [3, 5.8, 7.8, 9.8]) spawnFighter(w, { pos: { x, y: 8 }, life: 500 });
    installPowers(w, hero, { weapon: item });
    const hits: number[] = [];
    w.events.on('strikeResolved', ev => hits.push(ev.hits));
    startFissure(w, hero, 1, 0);
    for (const t of [0.075, 0.15, 0.225]) { w.time = t; updateFissures(w, hero); }
    expect(hits).toEqual([1, 1, 1, 1]);
    expect(fxOfType(w.drainFx(), 'power')).toEqual([
      { type: 'power', fx: 'thunder', ownerId: hero.id, pos: { x: 3, y: 8 }, radius: 2.2 },
    ]);
  });
  it.each([120, 160])('converts slam physical, then deals %i%% weapon damage at impact and shocks for 3 s', thunder => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { weapon: { ...item, powerRolls: { thunder } } });
    const draw = vi.spyOn(w.rng, 'next');
    const slam = dealDamage(w, hero, foe, spec({ tags: ['attack', 'slam'] }))!;
    expect(slam.byType.physical).toEqual(slam.byType.lightning);
    expect(dealDamage(w, hero, foe, spec())!.byType.lightning).toBeUndefined();
    const pos = { x: foe.pos.x + 8, y: foe.pos.y };
    const enemies = Array.from({ length: 5 }, () => spawnFighter(w, { pos: { ...pos }, life: 500 }));
    const evader = spawnFighter(w, { pos: { ...pos } });
    evader.invulnerableUntil = 10;
    const bolts: DamageSpec[] = [];
    w.events.on('hitLanded', ev => bolts.push(ev.spec));
    hero.resource!.current = 0;
    expect(strike(w, hero, pos, 0)).toHaveLength(0);
    expect(strike(w, hero, pos, 1, ['attack'])).toHaveLength(0);
    expect(strike(w, foe, pos)).toHaveLength(0);
    expect(strike(w, hero, pos)).toEqual([{ type: 'power', fx: 'thunder', pos, ownerId: hero.id, radius: 2.2 }]);
    expect(bolts).toHaveLength(5);
    for (const bolt of bolts) {
      expect(bolt.base.lightning).toBeCloseTo(weaponAverage(hero) * thunder / 100);
      expect(bolt.tags).toEqual(['aoe', 'proc']);
      expect(bolt.procDepth).toBe(1);
    }
    for (const enemy of enemies) expect(getStatus(enemy, 'shock')?.duration).toBe(3);
    expect(getStatus(foe, 'shock')).toBeUndefined();
    expect(getStatus(evader, 'shock')).toBeUndefined();
    expect(hero.resource!.current).toBe(12);
    expect(draw).not.toHaveBeenCalled();
  });

  it('keeps Thunder on cooldown through the next segments, re-equip, world swap and saved carry', () => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { weapon: item });
    expect(strike(w, hero, foe.pos)).toHaveLength(1);
    expect(strike(w, hero, foe.pos)).toHaveLength(0);
    installPowers(w, hero, {});
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    w.time = 0.4;
    installPowers(w, hero, { weapon: item });
    expect(strike(w, hero, foe.pos)).toHaveLength(0);
    const carry = heroCarry(w, hero);
    for (const restored of [carry, JSON.parse(JSON.stringify(carry)) as typeof carry]) {
      const next = makeChamberWorld({ heroSpec: { carry: restored } });
      installPowers(next.w, next.hero!, { weapon: item });
      next.w.time = 0.19;
      expect(strike(next.w, next.hero!, foe.pos)).toHaveLength(0);
      next.w.time = 0.2;
      expect(strike(next.w, next.hero!, foe.pos)).toHaveLength(1);
      installPowers(next.w, next.hero!, {});
      next.w.time = 1;
      expect(strike(next.w, next.hero!, foe.pos)).toHaveLength(0);
    }
  });
});
