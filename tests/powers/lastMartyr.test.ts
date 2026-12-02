import { describe, expect, it } from 'vitest';
import { interruptAction, updateActions } from '../../src/sim/actions';
import { updateFissures } from '../../src/sim/abilities/revenant/earthsplitter';
import { dealDamage } from '../../src/sim/combat';
import { previewHitTotal } from '../../src/sim/damage';
import { simTimerCount, updateFields } from '../../src/sim/fields';
import { heroCarry } from '../../src/sim/hero/create';
import { hitHooksOf } from '../../src/sim/hitHooks';
import { installPowers } from '../../src/sim/items/powers';
import { castSlot } from '../../src/sim/player/slots';
import { sampleNamedItem } from '../fixtures/items/sampleNamed';
import { spawnFighter, spec } from '../helpers/combatHarness';
import { makeChamberWorld } from '../helpers/dungeonWorld';
import { powerWorld } from '../helpers/powers';

const armour = sampleNamedItem('lastMartyr');
const blow = (amount: number) => spec({ base: { blood: amount }, tags: [] });
const setup = () => {
  const { w, hero, foe } = powerWorld();
  hero.health!.hp = hero.health!.max = 100;
  hero.stats!.setBase('maxLife', 100);
  installPowers(w, hero, { chest: armour });
  return { w, hero, foe };
};

describe('Armour of the Last Martyr', () => {
  it('defers mitigated damage once; overlapping wounds drain independently and do not re-apply mitigation', () => {
    const { w, hero, foe } = setup();
    const rng = w.rng.state;
    hero.stats!.setBase('damageTaken', 0.5);
    expect(previewHitTotal(w, foe, hero, blow(40), null)).toBe(14);
    expect(simTimerCount(w)).toBe(0);
    expect(dealDamage(w, foe, hero, blow(40))!.total).toBe(14);
    const ticks: number[] = [];
    w.events.on('damageTaken', ({ result, spec: hit }) => {
      if (hit.fromStatus !== 'martyrdom') return;
      expect(hit).toMatchObject({ procDepth: 1, unscaled: true, tags: ['dot', 'proc'] });
      ticks.push(result.total);
    });
    for (let step = 1; step <= 14; step++) {
      w.time = step / 2;
      updateFields(w, 0.5);
      if (w.time === 2) expect(dealDamage(w, foe, hero, blow(20))!.total).toBe(7);
    }
    expect(ticks.filter(n => n === 0.6)).toHaveLength(10);
    expect(ticks.filter(n => n === 0.3)).toHaveLength(10);
    expect(hero.health!.hp).toBeCloseTo(70);
    expect(simTimerCount(w)).toBe(0);
    expect(w.rng.state).toBe(rng);
  });

  it('pays the rounding remainder of a fractional wound by its five-second deadline', () => {
    const { w, hero, foe } = setup();
    expect(dealDamage(w, foe, hero, blow(1))!.total).toBe(0.7);
    for (let n = 1; n <= 10; n++) {
      w.time = n * 0.5;
      updateFields(w, 0.5);
    }
    expect(hero.health!.hp).toBeCloseTo(99);
    expect(simTimerCount(w)).toBe(0);
  });

  it('defers only the part of a frontal hit that passes The Last Bastion', () => {
    const { w, hero, foe } = setup();
    installPowers(w, hero, { offhand: sampleNamedItem('lastBastion'), chest: armour });
    hero.facing = 0;
    hero.health!.hp = 30;
    dealDamage(w, foe, hero, { ...blow(10), tags: ['dot'] });
    expect(dealDamage(w, foe, hero, blow(50))!.total).toBe(14);
    hero.health!.hp = 100;
    for (let n = 1; n <= 10; n++) {
      w.time = n * 0.5;
      updateFields(w, 0.5);
    }
    expect(hero.health!.hp).toBeCloseTo(91);
  });

  it('defers after Penitent’s Coil and accounts for the first hit before nested damage begins', () => {
    const { w, hero, foe } = setup();
    installPowers(w, hero, { chest: armour, ring1: sampleNamedItem('penitentsCoil') });
    hero.health!.barrier = 1000;
    const other = spawnFighter(w);
    let second = 0;
    w.events.on('damageTaken', ({ source }) => {
      if (source === foe) second = dealDamage(w, other, hero, blow(240))!.total;
    });
    // Coil takes 45% off the first 200: 33 held back. The second 240 can defer only 67 more.
    expect(dealDamage(w, foe, hero, blow(200))!.total).toBe(77);
    expect(second).toBe(173);
  });

  it('consumes debt only on a successful slotted cast; detached Earthsplitter segments share the bonus', () => {
    const { w, hero, foe } = setup();
    const far = spawnFighter(w, { pos: { x: hero.pos.x + 5.5, y: hero.pos.y }, life: 200 });
    dealDamage(w, foe, hero, blow(40));
    const hp = hero.health!.hp;
    w.events.emit('abilityCast', { caster: hero, abilityId: 'grave_cleave', tags: ['attack'] });
    hero.resource!.current = 0;
    expect(castSlot(w, hero, 2, { x: 1, y: 0 }, null)).toBe('blocked');
    expect(simTimerCount(w)).toBe(1);

    const hits: number[] = [];
    w.events.on('hitLanded', ev => {
      if (ev.source === hero && ev.spec.abilityId === 'earthsplitter') {
        expect(ev.spec.martyrdomBonus).toBeCloseTo(0.12);
        hits.push(ev.target.id);
      }
    });
    hero.resource!.current = 60;
    w.rebuildSpatial();
    expect(castSlot(w, hero, 2, { x: 1, y: 0 }, null)).toBe('done');
    expect(hero.action!.martyrdomBonus).toBeCloseTo(0.12);
    expect(simTimerCount(w)).toBe(0);
    const base = previewHitTotal(w, hero, foe, blow(100), null);
    expect(previewHitTotal(w, hero, foe, { ...blow(100), martyrdomBonus: 0.12 }, null)).toBeCloseTo(base * 1.12, 0);
    updateActions(w, 0.35);
    interruptAction(w, hero);
    w.time = 0.4;
    updateFissures(w, hero);
    expect(hits).toEqual([foe.id, far.id]);
    w.time = 6;
    updateFields(w, 0.5);
    expect(hero.health!.hp).toBeCloseTo(hp);
  });

  it('Last Rite leaves 1 life, grants two seconds of invulnerability and fills the next ability to +100%', () => {
    const { w, hero, foe } = setup();
    const lethal = blow(1000);
    expect(dealDamage(w, foe, hero, lethal)!.killed).toBe(false);
    expect(hero.health!.hp).toBe(1);
    expect(castSlot(w, hero, 0, null, null)).toBe('done');
    expect(hero.action!.martyrdomBonus).toBe(1);
    interruptAction(w, hero);
    w.time = 1.99;
    expect(dealDamage(w, foe, hero, lethal)!.evaded).toBe(true);
    w.time = 2;
    expect(dealDamage(w, foe, hero, lethal)!.killed).toBe(true);
  });

  it.each([90, 117, 120])('Last Rite’s %i-second cooldown survives re-equip and a serialized resume', roll => {
    const { w, hero, foe } = powerWorld();
    const item = { ...armour, powerRolls: { lastRite: roll } };
    installPowers(w, hero, { chest: item });
    dealDamage(w, foe, hero, blow(5000));
    w.time = 1;
    installPowers(w, hero, {});
    expect(simTimerCount(w)).toBe(0);
    expect(hitHooksOf(w, hero)).toHaveLength(0);
    installPowers(w, hero, { chest: item });
    const carry = JSON.parse(JSON.stringify(heroCarry(w, hero)));
    expect(carry.powerCooldowns[item.uid + ':lastRite']).toBe(roll - 1);
    for (const elapsed of [roll - 1.01, roll - 1]) {
      const next = makeChamberWorld({ heroSpec: { carry } });
      const target = next.hero!;
      installPowers(next.w, target, { chest: item });
      next.w.time = elapsed;
      expect(dealDamage(next.w, null, target, blow(5000))!.killed).toBe(elapsed < roll - 1);
    }
  });
});
