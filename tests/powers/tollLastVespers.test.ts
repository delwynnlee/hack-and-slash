import { describe, expect, it } from 'vitest';
import { dealDamage } from '../../src/sim/combat';
import { heroCarry } from '../../src/sim/hero/create';
import { installPowers } from '../../src/sim/items/powers';
import { registerLootSource } from '../../src/sim/loot/runtime';
import { applyStatus, getStatus, removeStatus } from '../../src/sim/status';
import type { Entity, Tag, WorldLike } from '../../src/sim/types';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spawnFighter, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const maul = sampleNamedItem('lastVespers');
function strike(w: WorldLike, owner: Entity, abilityId = 'grave_cleave', tags: Tag[] = ['slam']) {
  w.events.emit('strikeResolved', { source: owner, abilityId, tags, pos: owner.pos, hits: 0 });
}

describe('Toll of the Last Vespers', () => {
  it('only Sundering Slam tolls; nearby foes are stunned, bosses shocked, independent of the hit count', () => {
    const { w, hero, foe } = powerWorld();
    const boss = spawnFighter(w, { pos: hero.pos });
    boss.rank = 'boss';
    const far = spawnFighter(w, { pos: { x: hero.pos.x + 6, y: hero.pos.y } });
    const ally = spawnFighter(w, { team: hero.team, pos: hero.pos });
    installPowers(w, hero, { weapon: maul });
    const rng = w.rng.state;
    strike(w, hero, 'earthsplitter');
    strike(w, hero, 'grave_cleave', ['melee']);
    expect(getStatus(foe, 'stun')).toBeUndefined();
    strike(w, hero);
    expect(getStatus(foe, 'stun')).toMatchObject({ remaining: 0.6 });
    expect(getStatus(boss, 'shock')).toMatchObject({ remaining: 3 });
    expect(getStatus(boss, 'stun')).toBeUndefined();
    expect([far.statuses, ally.statuses]).toEqual([[], []]);
    expect(w.rng.state).toBe(rng);
  });

  it.each([25, 31, 35])('adds the %s percent more multiplier only on slam hits against stunned enemies', more => {
    const { w, hero, foe } = powerWorld();
    const hit = (tags: Tag[]) => {
      hero.resource!.current = 0; // Hold Wrath constant across comparisons.
      return dealDamage(w, hero, foe, spec({ tags, base: { physical: 20 } }))!.total;
    };
    installPowers(w, hero, { weapon: { ...maul, powerRolls: { more } } });
    const ordinary = hit(['slam']);
    applyStatus(w, foe, hero, 'stun', 1, 0);
    expect(hit(['melee'])).toBe(ordinary);
    expect(hit(['slam'])).toBeCloseTo(ordinary * (1 + more / 100), 1);
    installPowers(w, hero, {});
    expect(hit(['slam'])).toBe(ordinary);
    removeStatus(w, foe, 'stun');
    strike(w, hero);
    expect(getStatus(foe, 'stun')).toBeUndefined();
  });

  it('tracks each enemy independently and preserves its six-second cooldown on re-equip', () => {
    const { w, hero, foe } = powerWorld();
    installPowers(w, hero, { weapon: maul });
    strike(w, hero);
    removeStatus(w, foe, 'stun');
    installPowers(w, hero, {});
    installPowers(w, hero, { weapon: maul });
    const other = spawnFighter(w, { pos: hero.pos });
    w.time = 5.99;
    strike(w, hero);
    expect(getStatus(foe, 'stun')).toBeUndefined();
    expect(getStatus(other, 'stun')).toBeDefined();
    w.time = 6;
    strike(w, hero);
    expect(getStatus(foe, 'stun')).toBeDefined();
  });

  it.each([false, true])('recognizes a resumed spawn and distinguishes a new floor and run (JSON = %s)', serialized => {
    const a = powerWorld();
    const spawn = { kind: 'kill' as const, key: 'o:1:d1:f1:r1:s0', pos: a.foe.pos, roomId: 1 };
    registerLootSource(a.foe, spawn);
    installPowers(a.w, a.hero, { weapon: maul });
    strike(a.w, a.hero);
    a.w.time = 2;
    const carry = heroCarry(a.w, a.hero);
    const b = makeChamberWorld({ heroSpec: { carry: serialized ? JSON.parse(JSON.stringify(carry)) : carry } });
    const hero = b.hero!;
    const foes = [spawn.key, 'o:2:d1:f1:r1:s0', 'o:1:d1:f2:r1:s0'].map(key => {
      const e = spawnFighter(b.w, { pos: hero.pos });
      registerLootSource(e, { ...spawn, key });
      return e;
    });
    installPowers(b.w, hero, { weapon: maul });
    strike(b.w, hero);
    expect(foes.map(e => !!getStatus(e, 'stun'))).toEqual([false, true, true]);
    b.w.time = 4;
    strike(b.w, hero);
    expect(getStatus(foes[0], 'stun')).toBeDefined();
  });
});
