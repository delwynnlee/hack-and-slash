import { describe, expect, it, vi } from 'vitest';
import { dealDamage, killEntity } from '../../src/sim/combat';
import { heroCarry } from '../../src/sim/hero/create';
import { applyLoadout } from '../../src/sim/hero/loadout';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { syncHeroPowers } from '../../src/sim/items/powers';
import { heroEquipped } from '../../src/sim/loot/hero';
import { procFiringsThisStep } from '../../src/sim/procs';
import { applyStatus, getStatus, updateStatuses } from '../../src/sim/status';
import type { DamageSpec, Entity } from '../../src/sim/types';
import type { World } from '../../src/sim/world';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { fxOfType, spawnFighter, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

function wear(w: World, hero: Entity, burn: number | null = 29) {
  const equipped = { ...heroEquipped(hero) };
  if (burn === null) delete equipped.gloves;
  else equipped.gloves = { ...sampleNamedItem('pyrePenitent'), powerRolls: { burn } };
  applyLoadout(hero, equipped, 8);
  syncHeroPowers(w, hero);
}

function killBurning(w: World, hero: Entity) {
  const target = spawnFighter(w, { pos: { ...hero.pos } });
  applyStatus(w, target, hero, 'burn', 3, 1);
  killEntity(w, target, hero, spec());
  return fxOfType(w.drainFx(), 'power');
}

describe("Pyre-Penitent's Grasp", () => {
  it.each([20, 30])('uses its %i%% roll once per surviving attack hit, with 3 s of Burn at 15%%/s', (burn) => {
    const { w, hero, foe } = powerWorld();
    wear(w, hero, burn);
    expect(hero.stats!.get('burnChance')).toBeCloseTo(burn / 100);
    const draw = vi.spyOn(w.rng, 'next').mockReturnValueOnce(burn / 100).mockReturnValueOnce(burn / 100 - 0.001);
    expect(dealDamage(w, hero, foe, spec({ tags: ['spell'] }))!.byType.fire).toBeUndefined();
    expect(draw).not.toHaveBeenCalled();
    const attack = spec({ base: { physical: 80, fire: 10 } });
    const hit = dealDamage(w, hero, foe, attack)!;
    expect(hit.byType.fire! / hit.byType.physical!).toBeCloseTo(50 / 40, 2);
    expect(getStatus(foe, 'burn')).toBeUndefined();
    const next = dealDamage(w, hero, foe, attack)!;
    expect(getStatus(foe, 'burn')).toMatchObject({ duration: 3, magnitude: next.total * 0.15 });
    expect(attack.base).toEqual({ physical: 80, fire: 10 });
    expect(draw).toHaveBeenCalledTimes(2);

    wear(w, hero, null);
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    expect(hero.stats!.get('burnChance')).toBe(0);
    expect(dealDamage(w, hero, foe, spec())!.byType.fire).toBeUndefined();
    expect(draw).toHaveBeenCalledTimes(2);
    expect(killBurning(w, hero)).toHaveLength(0);
  });

  it('a lethal Burn tick erupts at the corpse, once, hitting only nearby enemies at depth 1', () => {
    const { w, hero, foe } = powerWorld();
    wear(w, hero);
    const near = spawnFighter(w, { pos: { x: foe.pos.x + 1, y: foe.pos.y }, life: 50 });
    const far = spawnFighter(w, { pos: { x: near.pos.x + 1.5, y: near.pos.y } });
    const life = hero.health!.hp;
    const hits: DamageSpec[] = [];
    w.events.on('hitLanded', ev => { if (ev.source === hero) hits.push(ev.spec); });
    applyStatus(w, near, hero, 'burn', 3, 1);
    applyStatus(w, foe, hero, 'burn', 3, 2000);
    updateStatuses(w, 0.5);
    expect(foe.alive).toBe(false);
    expect(near.alive).toBe(false);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ base: { fire: 100 }, tags: ['aoe', 'proc'], procDepth: 1 });
    expect(fxOfType(w.drainFx(), 'power')).toEqual([{ type: 'power', fx: 'eruption', ownerId: hero.id, pos: foe.pos, radius: 1.8 }]);
    expect(far.health!.hp).toBe(far.health!.max);
    expect(hero.health!.hp).toBe(life);
    expect(procFiringsThisStep(w)).toBe(1);
  });

  it('requires the wearer to kill a burning enemy with a non-proc hit', () => {
    const { w, hero, foe } = powerWorld();
    wear(w, hero);
    killEntity(w, foe, hero, spec());
    const ally = spawnFighter(w, { team: 'player' });
    const enemy = spawnFighter(w);
    const victim = spawnFighter(w);
    for (const target of [ally, enemy, victim]) applyStatus(w, target, hero, 'burn', 3, 1);
    killEntity(w, ally, hero, spec());
    killEntity(w, enemy, hero, spec({ tags: ['proc'], procDepth: 1 }));
    killEntity(w, victim, foe, spec());
    expect(fxOfType(w.drainFx(), 'power')).toHaveLength(0);
    expect(procFiringsThisStep(w)).toBe(0);
  });

  it('keeps the 0.3 s cooldown through re-equip, chamber swap and saved carry', () => {
    const { w, hero } = powerWorld();
    wear(w, hero);
    expect(killBurning(w, hero)).toHaveLength(1);
    wear(w, hero, null);
    w.time += 0.1;
    wear(w, hero);
    expect(killBurning(w, hero)).toHaveLength(0);
    const carry = heroCarry(w, hero);
    for (const restored of [carry, JSON.parse(JSON.stringify(carry)) as typeof carry]) {
      const next = makeChamberWorld({ heroSpec: { carry: restored } });
      wear(next.w, next.hero!);
      next.w.time = 0.19;
      expect(killBurning(next.w, next.hero!)).toHaveLength(0);
      next.w.time = 0.2;
      expect(killBurning(next.w, next.hero!)).toHaveLength(1);
    }
  });
});
