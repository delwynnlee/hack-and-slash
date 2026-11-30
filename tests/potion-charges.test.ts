/**
 * Flask charges from items (SPEC §3.6, family 64 "of the Deep Flask"; M2_PLAN §3.8 `potion-charges`, stream A):
 * `potionMax = 3 + potionCharges` (C's refreshDerived reads the sheet, clamped 0..3), the extra charge is drinkable and
 * refilled by kills, and every drink emits 'potionDrunk' with the flask's whole heal (ruling R14's sibling event).
 */
import { describe, expect, it } from 'vitest';
import { addPotionFill, drinkPotion, potionHealAmount } from '../src/sim/player/potion';
import { itemModifierList } from '../src/sim/items/stats';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { sampleInc2Item } from './fixtures/items/sampleInc2';
import { refreshDerived } from '../src/sim/hero/derive';

describe('potionCharges (SPEC §3.6)', () => {
  it('a deep-flask belt raises potionMax to 4; the fourth charge is drunk and refilled by kills', () => {
    const belt = sampleInc2Item('deepFlaskBelt');
    expect(itemModifierList(belt, 'belt').filter((m) => m.stat === 'potionCharges').map((m) => m.value)).toEqual([1]);
    const { w, hero } = makeDungeonWorld({ seed: 2, heroLevel: 6, heroSpec: { equipped: { weapon: sampleInc2Item('enhanced3'), belt } } });
    const st = hero!.player!;
    expect(st.potionMax).toBe(4);
    st.potionCharges = 4;
    let drunk = 0;
    for (let k = 0; k < 4; k++) {
      hero!.health!.hp = 10;
      expect(drinkPotion(w, hero!)).toBe('done');
      drunk++;
      for (let i = 0; i < 30; i++) stepWorld(w, emptyIntent(), SIM_DT);
    }
    expect(drunk).toBe(4);
    expect(st.potionCharges).toBe(0);
    addPotionFill(st, 10);
    expect(st.potionCharges).toBe(4);
  });

  it('the sheet clamps item charges at 3 (potionMax ≤ 6) and never below 0', () => {
    const { hero } = makeDungeonWorld({ seed: 2 });
    const e = hero!;
    e.stats!.addModifier({ stat: 'potionCharges', kind: 'flat', value: 5, source: 'test' });
    refreshDerived(e);
    expect(e.player!.potionMax).toBe(6);
    e.stats!.removeBySource('test');
    e.stats!.addModifier({ stat: 'potionCharges', kind: 'flat', value: -2, source: 'test' });
    refreshDerived(e);
    expect(e.player!.potionMax).toBe(3);
  });

  it('drinking emits potionDrunk once with the flask\'s whole heal; a refused press emits nothing', () => {
    const { w, hero } = makeDungeonWorld({ seed: 4 });
    const e = hero!;
    const seen: { entity: unknown; healed: number }[] = [];
    w.events.on('potionDrunk', (ev) => { seen.push(ev); });
    expect(drinkPotion(w, e)).toBe('rejected'); // full life
    expect(seen).toHaveLength(0);
    e.health!.hp = 30;
    expect(drinkPotion(w, e)).toBe('done');
    expect(seen).toEqual([{ entity: e, healed: potionHealAmount(e) }]);
    expect(seen[0].healed).toBeCloseTo(e.health!.max * 0.4, 9);
  });
});
