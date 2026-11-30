/**
 * Enhance math in the one stat source (SPEC §3.2 "Enhance multiplies base damage, armour and implicit by 1 + 0.03 ×
 * enhance", §7.9; ITEM_DESIGN §6; stream A Inc 2): every level +0…+10 adds exactly 3 % of the BASE weapon damage, the
 * BASE armour and each implicit — local affixes apply after it, affixes, drawbacks and block stay as rolled — and the
 * hero sheet receives exactly those numbers through itemModifiers (the Forge's before / after is enhancePreview).
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ENHANCE_MAX, ENHANCE_STEP } from '../src/content/items/rules';
import { baseDef } from '../src/sim/items/catalog';
import { rollItem } from '../src/sim/items/roll';
import { baseArmour, effectiveLevel, enhancePreview, itemModifierList, itemStatLines, weaponAverage } from '../src/sim/items/stats';
import type { AffixRoll, ItemInstance } from '../src/sim/items/types';
import { sampleInc2Item } from './fixtures/items/sampleInc2';

const mk = (baseId: string, itemLevel: number, affixes: AffixRoll[] = []): ItemInstance => ({
  ...rollItem(new Rng(1), { uid: `enh${baseId}`.padEnd(14, '0').slice(0, 14), rarity: 'rare', itemLevel, source: 'kill', areaId: 'ossuary', areaLevel: 4, heroLevel: 9, playSec: 0, baseId, sockets: 0 }),
  affixes,
});

const round1 = (v: number): number => Math.round(v * 10) / 10;

describe('Enhance: +3 % per level of the base numbers (SPEC §3.2)', () => {
  it('ENHANCE_STEP 0.03, ENHANCE_MAX 10', () => {
    expect([ENHANCE_STEP, ENHANCE_MAX]).toEqual([0.03, 10]);
  });

  it('weapon: base average × (1 + 0.03 n), then flat (family 3) and % (family 2) local affixes', () => {
    const it0 = mk('great_axe', 9, [{ family: 'grave_forged', tier: 5, value: 25 }, { family: 'sawtoothed', tier: 5, value: 6 }]);
    const b = baseDef('great_axe')!;
    const avg = weaponAverage(b, effectiveLevel(it0));
    for (let n = 0; n <= ENHANCE_MAX; n++) {
      const s = itemStatLines({ ...it0, enhance: n }).weapon!;
      const e = avg * (1 + 0.03 * n);
      expect(s.min, `+${n}`).toBeCloseTo(round1((e * (1 - b.weapon!.spread) + 3) * 1.25), 6);
      expect(s.max, `+${n}`).toBeCloseTo(round1((e * (1 + b.weapon!.spread) + 6) * 1.25), 6);
      expect(s.attacksPerSec).toBe(b.weapon!.attackSpeed); // attack speed is not a base damage number
    }
  });

  it('armour: base armour × (1 + 0.03 n), then Iron-bound flat and Reinforced %; block chance never changes', () => {
    const chest = mk('scrap_plate', 9, [{ family: 'iron_bound', tier: 5, value: 10 }, { family: 'reinforced', tier: 5, value: 20 }]);
    const a = baseArmour(baseDef('scrap_plate')!, effectiveLevel(chest));
    for (let n = 0; n <= ENHANCE_MAX; n++) {
      expect(itemStatLines({ ...chest, enhance: n }).armour, `+${n}`).toBeCloseTo(round1((a * (1 + 0.03 * n) + 10) * 1.2), 6);
    }
    const heater = sampleInc2Item('heater');
    expect(itemStatLines({ ...heater, enhance: 10 }).block).toEqual(itemStatLines(heater).block);
  });

  it('implicits scale (rounded to 0.01); drawbacks and affixes stay as rolled', () => {
    const sword = sampleInc2Item('armingSword'); // implicit +2 % crit, drawback −10 % stagger power, two affixes
    const at = (n: number) => itemStatLines({ ...sword, enhance: n });
    for (let n = 0; n <= ENHANCE_MAX; n++) {
      expect(at(n).lines.find((l) => l.kind === 'implicit')!.value, `+${n}`).toBeCloseTo(Math.round(2 * (1 + 0.03 * n) * 100) / 100, 9);
      expect(at(n).lines.filter((l) => l.kind !== 'implicit')).toEqual(at(0).lines.filter((l) => l.kind !== 'implicit'));
    }
    expect(at(10).lines.find((l) => l.kind === 'implicit')!.value).toBe(2.6);
  });

  it('the hero sheet gets exactly the enhanced numbers (itemModifiers = itemStatLines)', () => {
    const it3 = sampleInc2Item('enhanced3');
    const s = itemStatLines(it3);
    const mods = itemModifierList(it3, 'weapon');
    expect(mods.find((m) => m.stat === 'weaponMin')!.value).toBe(s.weapon!.min);
    expect(mods.find((m) => m.stat === 'weaponMax')!.value).toBe(s.weapon!.max);
    expect(mods.find((m) => m.stat === 'areaOfEffect')!.value).toBeCloseTo(s.lines.find((l) => l.kind === 'implicit')!.value / 100, 12);
    const j10 = sampleInc2Item('enhanced10');
    const plain = itemStatLines({ ...j10, enhance: 0 }).armour!;
    expect(itemModifierList(j10, 'chest').find((m) => m.stat === 'armor')!.value).toBe(itemStatLines(j10).armour);
    expect(itemStatLines(j10).armour!).toBeGreaterThan(plain);
  });

  it('enhancePreview +n → +n+1 is one step of exactly 3 % of the base average', () => {
    const it3 = sampleInc2Item('enhanced3');
    const p = enhancePreview(it3)!;
    const avg = weaponAverage(baseDef('greatsword')!, effectiveLevel(it3));
    const spread = baseDef('greatsword')!.weapon!.spread;
    const step = avg * 0.03 * (1 + spread);
    expect(p.after.weapon!.max - p.before.weapon!.max).toBeCloseTo(step, 0);
  });
});
