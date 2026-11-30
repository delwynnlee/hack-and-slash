/**
 * Resource cost reduction (SPEC §3.6, family 59 "of Austerity"; ruling R15; M2_PLAN §3.8 `cost-reduction`, stream A):
 * the activation cost paid through `player/slots.ts canAfford / payCost` is `cost × (1 − r)`, r ≤ 0.8; Reaping Gale's
 * per-second drain is not a cost in Inc 2; an interrupted Earthsplitter refunds what was paid.
 */
import { describe, expect, it } from 'vitest';
import { effectiveCost } from '../src/sim/abilities/cost';
import { EARTHSPLITTER_DEF } from '../src/sim/abilities/revenant/earthsplitter';
import { REAPING_GALE_DEF } from '../src/sim/abilities/revenant/reapingGale';
import { RUINOUS_LEAP_DEF } from '../src/sim/abilities/revenant/ruinousLeap';
import { interruptAction } from '../src/sim/actions';
import { describeItem } from '../src/sim/items/describe';
import { canAfford, castSlot } from '../src/sim/player/slots';
import { SIM_DT, stepWorld } from '../src/sim/step';
import type { Entity } from '../src/sim/types';
import { emptyIntent } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { sampleInc2Item } from './fixtures/items/sampleInc2';

function hero(reduction: number, rage: number): { w: ReturnType<typeof makeDungeonWorld>['w']; e: Entity } {
  const { w, hero } = makeDungeonWorld({ seed: 3 });
  const e = hero!;
  if (reduction !== 0) e.stats!.addModifier({ stat: 'resourceCostReduction', kind: 'flat', value: reduction, source: 'test' });
  e.resource!.current = rage;
  return { w, e };
}

describe('resource cost reduction (SPEC §3.6, R15)', () => {
  it('effectiveCost = cost × (1 − r), r capped at 0.8; identity without the stat or for free abilities', () => {
    expect(effectiveCost(hero(0, 0).e, EARTHSPLITTER_DEF)).toBe(35);
    expect(effectiveCost(hero(0.2, 0).e, EARTHSPLITTER_DEF)).toBeCloseTo(28, 10);
    expect(effectiveCost(hero(0.2, 0).e, REAPING_GALE_DEF)).toBeCloseTo(12, 10);
    expect(effectiveCost(hero(0.95, 0).e, EARTHSPLITTER_DEF)).toBeCloseTo(7, 10);
    expect(effectiveCost(hero(0.5, 0).e, RUINOUS_LEAP_DEF)).toBe(0);
  });

  it('canAfford and castSlot use the reduced cost: 28 Rage casts Earthsplitter at r = 0.2, not at r = 0', () => {
    expect(canAfford(hero(0, 28).e, EARTHSPLITTER_DEF)).toBe(false);
    const { w, e } = hero(0.2, 28);
    expect(canAfford(e, EARTHSPLITTER_DEF)).toBe(true);
    const spent: number[] = [];
    w.events.on('resourceSpent', ({ amount }) => { spent.push(amount); });
    expect(castSlot(w, e, 2, null, null)).toBe('done');
    expect(spent).toHaveLength(1);
    expect(spent[0]).toBeCloseTo(28, 9);
    expect(e.resource!.current).toBeCloseTo(0, 9);
  });

  it('an interrupted Earthsplitter refunds the reduced cost it paid', () => {
    const { w, e } = hero(0.2, 40);
    expect(castSlot(w, e, 2, null, null)).toBe('done');
    expect(e.resource!.current).toBeCloseTo(12, 9);
    interruptAction(w, e);
    expect(e.resource!.current).toBeCloseTo(40, 9);
  });

  it('Reaping Gale: only the activation cost shrinks; the channel drain stays 18 Rage per second', () => {
    const run = (r: number): number => {
      const { w, e } = hero(r, 100);
      for (let i = 0; i < 60; i++) {
        stepWorld(w, { ...emptyIntent(), abilityPressed: [false, i === 0, false], abilityHeld: [false, true, false] }, SIM_DT);
      }
      return e.resource!.current;
    };
    const full = run(0), cheap = run(0.2);
    expect(full).toBeLessThan(100 - 15 - 5); // the channel drained Rage
    expect(cheap - full).toBeCloseTo(3, 6); // 15 → 12 at activation; identical drain afterwards
  });

  it('the of Austerity line reaches the hero sheet (family 59 has a consumer)', () => {
    const { hero: h } = makeDungeonWorld({ seed: 1, heroLevel: 8, heroSpec: { equipped: { weapon: sampleInc2Item('enhanced3'), amulet: sampleInc2Item('costReductionAmulet') } } });
    expect(h!.stats!.get('resourceCostReduction')).toBeCloseTo(0.04, 10);
    expect(effectiveCost(h!, EARTHSPLITTER_DEF)).toBeCloseTo(35 * 0.96, 10);
  });

  it('the tooltip reads as the cost it lowers (R15): "-4% Rage cost of abilities"', () => {
    const d = describeItem(sampleInc2Item('costReductionAmulet'));
    expect(d.affixes.find((l) => l.family === 'of_austerity')!.text).toBe('-4% Rage cost of abilities');
    expect(d.affixes.find((l) => l.family === 'of_austerity')!.inert).toBe(false);
  });
});
