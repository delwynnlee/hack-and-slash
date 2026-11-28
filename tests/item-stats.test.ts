/**
 * Item stat lines and modifiers (SPEC §3.2, §3.3, §3.5; M2_PLAN §2.8 A `item-stats`): the ITEM_DESIGN §3 table
 * values at i1 / i12 / i19 (±0.1), local modifiers, Magic potency, the modifier list as the exact image of the
 * stat lines (criterion 4), and that applying then removing an item's modifiers restores every breakdown.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { BASES } from '../src/content/items/bases';
import { baseDef } from '../src/sim/items/catalog';
import { rollItem, starterWeapon } from '../src/sim/items/roll';
import { baseArmour, equipSource, itemModifierList, itemModifiers, itemStatLines, weaponAverage } from '../src/sim/items/stats';
import type { EquipSlot, ItemInstance } from '../src/sim/items/types';
import { Stats } from '../src/sim/stats';
import { STAT_IDS } from '../src/sim/types';
import type { StatModifier } from '../src/sim/types';
import { sampleItem, sampleItems } from './fixtures/items/sample';

const mk = (baseId: string, itemLevel: number, rarity: ItemInstance['rarity'] = 'common', affixes: ItemInstance['affixes'] = []): ItemInstance => {
  const it = rollItem(new Rng(1), { uid: 'test0000000001', rarity: 'common', itemLevel, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 0, baseId, sockets: 0 });
  it.rarity = rarity;
  it.affixes = affixes;
  return it;
};

/** ITEM_DESIGN §3 formula, computed independently of the implementation. */
const docWeapon = (factor: number, spread: number, i: number): [number, number] => {
  const avg = 12 * factor * (1 + 0.1 * (i - 1)) ** 1.15;
  return [avg * (1 - spread), avg * (1 + spread)];
};

describe('base numbers (ITEM_DESIGN §3 at i1 / i12 / i19, ±0.1)', () => {
  it('the starter Rusted Greatsword is 9–15 at 1.00 attacks/s (the M1 spec value)', () => {
    const s = itemStatLines(starterWeapon('starter0000001'));
    expect(s.weapon).toEqual({ min: 9, max: 15, attacksPerSec: 1, hands: 2, reach: 2.3 });
    expect(s.armour).toBeNull();
  });

  for (const b of BASES.filter((x) => x.weapon)) {
    it(`#${b.doc} ${b.names[0]}: weapon damage and attack speed`, () => {
      for (const i of [1, 12, 19]) {
        const s = itemStatLines(mk(b.id, i));
        const [lo, hi] = docWeapon(b.weapon!.factor, b.weapon!.spread, i);
        expect(Math.abs(s.weapon!.min - lo)).toBeLessThanOrEqual(0.1);
        expect(Math.abs(s.weapon!.max - hi)).toBeLessThanOrEqual(0.1);
        expect(s.weapon!.attacksPerSec).toBe(b.weapon!.attackSpeed);
        expect(s.weapon!.reach).toBe(b.weapon!.feel.reach);
      }
    });
  }

  for (const b of BASES.filter((x) => x.armor !== undefined)) {
    it(`#${b.doc} ${b.names[0]}: armour A1 × (1 + 0.12 (i − 1))`, () => {
      for (const i of [1, 12, 19]) {
        const s = itemStatLines(mk(b.id, i));
        expect(Math.abs(s.armour! - b.armor! * (1 + 0.12 * (i - 1)))).toBeLessThanOrEqual(0.1);
      }
    });
  }

  it('item level clamps to the tier-I band (i ≤ 19)', () => {
    const a = itemStatLines(mk('greatsword', 19));
    const b = itemStatLines({ ...mk('greatsword', 19), itemLevel: 25 });
    expect(b.weapon).toEqual(a.weapon);
  });

  it('weaponAverage / baseArmour helpers match the doc formula', () => {
    const gs = baseDef('greatsword')!;
    expect(weaponAverage(gs, 1)).toBeCloseTo(12, 10);
    expect(baseArmour(baseDef('scrap_plate')!, 1)).toBe(18);
  });

  it('shields carry block chance and reduction', () => {
    expect(itemStatLines(mk('pavise', 5)).block).toEqual({ chance: 0.28, reduction: 0.65 });
    expect(itemStatLines(mk('heater', 5)).block).toEqual({ chance: 0.2, reduction: 0.55 });
  });
});

describe('local modifiers (SPEC §3.3)', () => {
  it('the SPEC §7.5 example: Grave-forged +27 % on an i7 greatsword is 19.6–32.7', () => {
    const s = itemStatLines(sampleItem('magicGreatsword'));
    expect(s.weapon!.min).toBeCloseTo(19.6, 5);
    expect(s.weapon!.max).toBeCloseTo(32.7, 5);
  });

  it('Sawtoothed v adds round(v/2) to min and v to max (before the % families)', () => {
    const plain = itemStatLines(mk('greatsword', 1)).weapon!;
    const s = itemStatLines(mk('greatsword', 1, 'rare', [{ family: 'sawtoothed', tier: 5, value: 4 }])).weapon!;
    expect(s.min).toBeCloseTo(plain.min + 2, 5);
    expect(s.max).toBeCloseTo(plain.max + 4, 5);
  });

  it('of the Flurry is local on weapons (attacks/s) and global elsewhere', () => {
    const w = mk('greatsword', 1, 'rare', [{ family: 'of_the_flurry', tier: 5, value: 5 }]);
    expect(itemStatLines(w).weapon!.attacksPerSec).toBe(1.05);
    const wm = itemModifierList(w, 'weapon');
    expect(wm.filter((m) => m.stat === 'attackSpeed')).toEqual([{ stat: 'attackSpeed', kind: 'more', value: 0.05, source: 'eq:weapon' }]);
    const g = mk('bracers', 1, 'rare', [{ family: 'of_the_flurry', tier: 5, value: 5 }]);
    const gm = itemModifierList(g, 'gloves').filter((m) => m.stat === 'attackSpeed');
    expect(gm).toContainEqual({ stat: 'attackSpeed', kind: 'increased', value: 0.05, source: 'eq:gloves' });
  });

  it('Iron-bound and Reinforced fold into the item armour: (A + flat) × (1 + %)', () => {
    const s = itemStatLines(mk('scrap_plate', 1, 'rare', [{ family: 'iron_bound', tier: 5, value: 10 }, { family: 'reinforced', tier: 5, value: 20 }]));
    expect(s.armour).toBeCloseTo((18 + 10) * 1.2, 5);
    const mods = itemModifierList(mk('scrap_plate', 1, 'rare', [{ family: 'iron_bound', tier: 5, value: 10 }, { family: 'reinforced', tier: 5, value: 20 }]), 'chest');
    expect(mods.filter((m) => m.stat === 'armor')).toEqual([{ stat: 'armor', kind: 'flat', value: 33.6, source: 'eq:chest' }]);
  });

  it('enhance multiplies base damage, armour and implicits by 1 + 0.03 n', () => {
    const it0 = mk('greatsword', 1);
    const s = itemStatLines({ ...it0, enhance: 10 });
    expect(s.weapon!.min).toBeCloseTo(9 * 1.3, 5);
    expect(s.lines.find((l) => l.kind === 'implicit')!.value).toBeCloseTo(8 * 1.3, 5);
  });
});

describe('ranges and Magic potency (SPEC §3.3)', () => {
  it('Hale on a chest is × 1.4, and a Magic range is the tier range × 1.3', () => {
    const rare = itemStatLines(mk('studded_jack', 5, 'rare', [{ family: 'hale', tier: 5, value: 12 }]));
    expect(rare.lines.find((l) => l.family === 'hale')!.range).toEqual([8, 17]);
    const magic = itemStatLines(sampleItem('unseenChest'));
    expect(magic.lines.find((l) => l.family === 'hale')!.range).toEqual([10, 22]);
  });

  it('the SPEC §7.5 Magic lines: Grave-forged T5 [20–33], of Slaughter T5 [0.07–0.1]', () => {
    const s = itemStatLines(sampleItem('magicGreatsword'));
    expect(s.lines.find((l) => l.family === 'grave_forged')).toMatchObject({ value: 27, tier: 5, range: [20, 33], unit: 'pct' });
    expect(s.lines.find((l) => l.family === 'of_slaughter')).toMatchObject({ value: 0.09, tier: 5, range: [0.07, 0.1], unit: 'multi' });
  });

  it('inert stats are flagged (no effect for the Revenant)', () => {
    const s = itemStatLines(mk('wand', 5));
    expect(s.lines.find((l) => l.target === 'castSpeed')!.inert).toBe(true);
    expect(itemStatLines(mk('greatsword', 1)).lines.every((l) => !l.inert)).toBe(true);
  });
});

describe('itemModifiers is the exact image of itemStatLines (criterion 4)', () => {
  it('the starter: weapon 9–15 flat, area +8 %, stagger −5 %, source eq:weapon, no attack speed modifier', () => {
    expect(itemModifierList(starterWeapon('starter0000001'), 'weapon')).toEqual([
      { stat: 'weaponMin', kind: 'flat', value: 9, source: 'eq:weapon' },
      { stat: 'weaponMax', kind: 'flat', value: 15, source: 'eq:weapon' },
      { stat: 'areaOfEffect', kind: 'flat', value: 0.08, source: 'eq:weapon' },
      { stat: 'staggerPower', kind: 'increased', value: -0.05, source: 'eq:weapon' },
    ]);
  });

  it('appends to out and never clears it', () => {
    const out: StatModifier[] = [{ stat: 'maxLife', kind: 'flat', value: 1, source: 'x' }];
    itemModifiers(sampleItem('magicRing'), 'ring2', out);
    expect(out[0]).toEqual({ stat: 'maxLife', kind: 'flat', value: 1, source: 'x' });
    expect(out.length).toBeGreaterThan(1);
    expect(out.slice(1).every((m) => m.source === equipSource('ring2'))).toBe(true);
  });

  it('every non-local line becomes modifiers whose values equal the line (pct ÷ 100)', () => {
    for (const item of sampleItems()) {
      const s = itemStatLines(item);
      const mods = itemModifierList(item, 'helm');
      for (const l of s.lines) {
        if (['weaponPct', 'weaponFlat', 'armorFlatLocal', 'armorPctLocal', 'attackSpeedLocal'].includes(l.target)) continue;
        const v = l.unit === 'pct' ? l.value / 100 : l.value;
        if (l.target === 'allEleRes') {
          for (const st of ['resFire', 'resCold', 'resLightning']) expect(mods.some((m) => m.stat === st && Math.abs(m.value - v) < 1e-12)).toBe(true);
        } else {
          const stat = l.target === 'deepFlask' ? 'potionCharges' : l.target;
          expect(mods.some((m) => m.stat === stat && m.kind === l.modKind && Math.abs(m.value - v) < 1e-12), `${item.uid} ${l.target}`).toBe(true);
        }
      }
    }
  });

  it('of the Covenant applies to fire, cold and lightning resistance', () => {
    const mods = itemModifierList(mk('band', 5, 'rare', [{ family: 'of_the_covenant', tier: 5, value: 4 }]), 'ring1');
    for (const st of ['resFire', 'resCold', 'resLightning']) expect(mods).toContainEqual({ stat: st, kind: 'flat', value: 0.04, source: 'eq:ring1' });
  });

  it('an unknown base yields the empty model and no modifiers', () => {
    const it0 = { ...mk('greatsword', 1), baseId: 'no_such_base' };
    expect(itemStatLines(it0)).toEqual({ weapon: null, armour: null, block: null, lines: [] });
    expect(itemModifierList(it0, 'weapon')).toEqual([]);
  });

  it('on a stat sheet with weaponMin = weaponMax = 0 the starter gives 9–15', () => {
    const sheet = new Stats({ weaponMin: 0, weaponMax: 0 });
    for (const m of itemModifierList(starterWeapon('starter0000001'), 'weapon')) sheet.addModifier(m);
    expect(sheet.get('weaponMin')).toBe(9);
    expect(sheet.get('weaponMax')).toBe(15);
    expect(sheet.get('areaOfEffect')).toBeCloseTo(0.08, 12);
    expect(sheet.get('staggerPower')).toBeCloseTo(0.95, 12);
  });
});

describe('property: random equip / unequip sequences restore every breakdown (SPEC §3.5)', () => {
  it('2 000 operations over 10 slots', () => {
    const rng = new Rng(7);
    const sheet = new Stats({ weaponMin: 0, weaponMax: 0, maxLife: 120, armor: 20 });
    const snap = (): string => JSON.stringify(STAT_IDS.map((s) => sheet.breakdown(s)));
    const baseline = snap();
    const slots: EquipSlot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'];
    const worn = new Set<EquipSlot>();
    for (let k = 0; k < 2000; k++) {
      const slot = rng.pick(slots);
      if (worn.has(slot)) { sheet.removeBySource(equipSource(slot)); worn.delete(slot); continue; }
      const item = rollItem(rng.fork(k), { uid: 'prop0000000000', rarity: rng.pick(['common', 'magic', 'rare'] as const), itemLevel: rng.int(1, 19), source: 'kill', areaId: 'ossuary', areaLevel: 10, heroLevel: 10, playSec: 0, pool: 'inc2' });
      for (const m of itemModifierList(item, slot)) sheet.addModifier(m);
      worn.add(slot);
    }
    for (const s of worn) sheet.removeBySource(equipSource(s));
    expect(snap()).toBe(baseline);
  });
});
