import { describe, expect, it } from 'vitest';
import { startFissure } from '../../src/sim/abilities/revenant/earthsplitter';
import { interruptAction, updateActions } from '../../src/sim/actions';
import { killEntity } from '../../src/sim/combat';
import { fieldsView, updateFields } from '../../src/sim/fields';
import { abilityParam } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { createPlayer } from '../../src/sim/player';
import { castSlot } from '../../src/sim/player/slots';
import type { DamageSpec } from '../../src/sim/types';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { makeWorld, solidTiles, spawnFighter } from '../helpers/combatHarness';

function setup(roll = 25) {
  const w = makeWorld(36, 20);
  const hero = createPlayer(w, { x: 5, y: 10 }, 'hollow');
  hero.stats!.setBase('weaponMin', 20);
  hero.stats!.setBase('weaponMax', 40);
  installPowers(w, hero, { weapon: { ...sampleNamedItem('faultline'), powerRolls: { rift: roll } } });
  return { w, hero };
}

describe('Faultline', () => {
  it('opens one 12-unit rift when a real Earthsplitter erupts and clips the rift at the same wall as its fissure', () => {
    const { w, hero } = setup();
    hero.resource!.current = 100;
    expect(castSlot(w, hero, 2, { x: 1, y: 0 }, null)).toBe('done');
    expect(fieldsView(w)).toHaveLength(0);
    updateActions(w, 0.35);
    expect(fieldsView(w)).toHaveLength(1);
    expect(fieldsView(w)[0].shape).toMatchObject({ kind: 'lane', from: { x: 5, y: 10 }, length: 12, width: 1.8 });
    expect(w.drainFx().filter((f) => f.type === 'power' && f.fx === 'rift')).toHaveLength(1);
    interruptAction(w, hero);
    solidTiles(w, [[8, 9], [8, 10], [8, 11]]);
    startFissure(w, hero, 1, 0);
    const lane = fieldsView(w)[1].shape;
    expect(lane.kind).toBe('lane');
    if (lane.kind === 'lane') expect(lane.length).toBeLessThanOrEqual(3);
  });

  it.each([25, 35])('ticks six times in 3 s at the stored %s%% weapon roll; proc DoTs never crit or consume RNG', (roll) => {
    const { w, hero } = setup(roll);
    startFissure(w, hero, 1, 0);
    const foe = spawnFighter(w, { pos: { x: 7, y: 10 }, life: 500 });
    const out = spawnFighter(w, { pos: { x: 7, y: 13 }, life: 500 });
    const specs: DamageSpec[] = [];
    w.events.on('damageTaken', (ev) => { if (ev.target === foe) specs.push(ev.spec); });
    const seed = w.rng.state;
    for (let i = 0; i <= 12; i++) {
      w.time = i * 0.25;
      updateFields(w, 0.25);
    }
    expect(specs).toHaveLength(6);
    for (const spec of specs) {
      expect(spec.base.physical).toBe(30 * roll / 100);
      expect(spec).toMatchObject({ tags: ['dot', 'aoe', 'proc'], procDepth: 1, canCrit: false });
    }
    expect(foe.health!.hp).toBeLessThan(500);
    expect(out.health!.hp).toBe(500);
    expect(fieldsView(w)).toHaveLength(0);
    expect(w.rng.state).toBe(seed);
  });

  it('refunds 1 second per kill inside, including its own ticks; each cast has its own three-second limit', () => {
    const { w, hero } = setup();
    const slot = hero.player!.slots[2]!;
    slot.cooldown = 9;
    startFissure(w, hero, 1, 0);
    const outside = spawnFighter(w, { pos: { x: 7, y: 13 } });
    killEntity(w, outside, hero, null);
    expect(slot.cooldown).toBe(9);
    for (let i = 0; i < 5; i++) spawnFighter(w, { pos: { x: 7, y: 10 }, life: 1 });
    updateFields(w, 0);
    expect(slot.cooldown).toBe(6);
    w.time = 3;
    updateFields(w, 3);
    killEntity(w, spawnFighter(w, { pos: { x: 7, y: 10 } }), hero, null);
    expect(slot.cooldown).toBe(6);

    startFissure(w, hero, 1, 0);
    killEntity(w, spawnFighter(w, { pos: { x: 7, y: 10 } }), hero, null);
    expect(slot.cooldown).toBe(5);
    installPowers(w, hero, {});
    expect(fieldsView(w)).toHaveLength(0);
    expect(abilityParam(hero, 'earthsplitter', 'length', 8)).toBe(8);
    startFissure(w, hero, 1, 0);
    killEntity(w, spawnFighter(w, { pos: { x: 7, y: 10 } }), hero, null);
    expect(fieldsView(w)).toHaveLength(0);
    expect(slot.cooldown).toBe(5);
  });
});
