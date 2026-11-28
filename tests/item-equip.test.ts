/**
 * Equip rules — the single source C's meta/inventory calls (SPEC §3.2 hand rules, M2_PLAN §1.3): level
 * requirement, two-handers evict the off-hand (refused on a full bag), no off-hand under a two-hander, rings in
 * either ring slot, the weapon slot never empty, salvage refusals, compare targets, loadout summary.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import {
  applyEquip, canSalvage, defaultSlotFor, displacedBy, equipSlotsFor, loadoutSummary, planEquip, planUnequip, refusalText,
} from '../src/sim/items/equip';
import type { EquippedMap } from '../src/sim/items/equip';
import { rollItem, starterWeapon } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { sampleItem } from './fixtures/items/sample';

let n = 0;
const make = (baseId: string, o: Partial<ItemInstance> = {}): ItemInstance => ({
  ...rollItem(new Rng(n), { uid: `equip${String(n++).padStart(9, '0')}`, rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'ossuary', areaLevel: 3, heroLevel: 3, playSec: 0, baseId, pool: 'inc2' }),
  ...o,
});

describe('planEquip', () => {
  const sword = make('arming_sword');
  const shield = make('heater');
  const maul = make('maul');

  it('slots: weapons → weapon only (no dual wield), shields / foci → offhand, rings → ring1 | ring2', () => {
    expect(equipSlotsFor(sword)).toEqual(['weapon']);
    expect(equipSlotsFor(shield)).toEqual(['offhand']);
    expect(equipSlotsFor(make('band'))).toEqual(['ring1', 'ring2']);
    expect(planEquip({ weapon: sword }, make('hatchet'), { heroLevel: 20, bagFree: 5, fromBag: true, slot: 'offhand' })).toMatchObject({ ok: false, reason: 'slot' });
  });

  it('the level requirement refuses with the required level', () => {
    const r = planEquip({ weapon: starterWeapon('s0000000000001') }, sampleItem('rareRingAboveLevel'), { heroLevel: 6, bagFree: 5, fromBag: true });
    expect(r).toEqual({ ok: false, reason: 'level', required: 13 });
    expect(refusalText(r as never)).toBe('Requires Lv 13');
  });

  it('a two-hander evicts the off-hand into a free bag cell; with a full bag it is refused', () => {
    const eq: EquippedMap = { weapon: sword, offhand: shield };
    const ok = planEquip(eq, maul, { heroLevel: 20, bagFree: 1, fromBag: true });
    expect(ok).toMatchObject({ ok: true, slot: 'weapon', replaced: sword, evicted: [{ slot: 'offhand', item: shield }], bagCellsNeeded: 1 });
    if (ok.ok) {
      const next = applyEquip(eq, ok);
      expect(next).toEqual({ weapon: maul });
      expect(eq).toEqual({ weapon: sword, offhand: shield });
    }
    expect(planEquip(eq, maul, { heroLevel: 20, bagFree: 0, fromBag: true })).toMatchObject({ ok: false, reason: 'bagFull' });
  });

  it('the replaced item takes the vacated bag cell: swapping from a full bag works', () => {
    expect(planEquip({ weapon: sword }, make('mace'), { heroLevel: 20, bagFree: 0, fromBag: true })).toMatchObject({ ok: true, bagCellsNeeded: 0 });
    expect(planEquip({ weapon: sword }, make('mace'), { heroLevel: 20, bagFree: 0, fromBag: false })).toMatchObject({ ok: false, reason: 'bagFull' });
  });

  it('no off-hand while a two-hander is worn; a one-hander allows a shield', () => {
    expect(planEquip({ weapon: maul }, shield, { heroLevel: 20, bagFree: 5, fromBag: true })).toMatchObject({ ok: false, reason: 'twoHanded' });
    expect(planEquip({ weapon: sword }, shield, { heroLevel: 20, bagFree: 5, fromBag: true })).toMatchObject({ ok: true, slot: 'offhand', replaced: null });
  });

  it('rings: the first empty ring slot by default; an explicit slot replaces that ring; a ring never sits in both', () => {
    const r1 = make('band'), r2 = make('signet'), r3 = make('band');
    expect(defaultSlotFor({}, r1)).toBe('ring1');
    expect(defaultSlotFor({ ring1: r1 }, r2)).toBe('ring2');
    const p = planEquip({ ring1: r1, ring2: r2 }, r3, { heroLevel: 20, bagFree: 0, fromBag: true, slot: 'ring2' });
    expect(p).toMatchObject({ ok: true, slot: 'ring2', replaced: r2 });
    const move = planEquip({ ring1: r1 }, r1, { heroLevel: 20, bagFree: 0, fromBag: false, slot: 'ring2' });
    if (move.ok) expect(applyEquip({ ring1: r1 }, move)).toEqual({ ring2: r1 });
  });

  it('veiled items cannot be equipped', () => {
    expect(planEquip({}, sampleItem('veiledTreads'), { heroLevel: 20, bagFree: 5, fromBag: true })).toMatchObject({ ok: false, reason: 'veiled' });
  });
});

describe('unequip and salvage', () => {
  const w = starterWeapon('s0000000000002');
  const helm = make('kettle_hat');
  it('the weapon slot is never empty; other slots unequip into a free cell', () => {
    expect(planUnequip({ weapon: w, helm }, 'weapon', 5)).toMatchObject({ ok: false, reason: 'weapon' });
    expect(planUnequip({ weapon: w, helm }, 'helm', 1)).toEqual({ ok: true, item: helm });
    expect(planUnequip({ weapon: w, helm }, 'helm', 0)).toMatchObject({ ok: false, reason: 'bagFull' });
    expect(planUnequip({ weapon: w }, 'helm', 3)).toMatchObject({ ok: false, reason: 'empty' });
  });
  it('favourites and equipped items cannot be salvaged', () => {
    expect(canSalvage(w, { weapon: w })).toMatchObject({ ok: false, reason: 'weapon' });
    expect(canSalvage(helm, { weapon: w, helm })).toMatchObject({ ok: false, reason: 'equipped' });
    expect(canSalvage(sampleItem('rareMaul'), { weapon: w })).toMatchObject({ ok: false, reason: 'favourite' });
    expect(canSalvage(sampleItem('junkBoots'), { weapon: w })).toEqual({ ok: true });
  });
});

describe('compare targets and loadout summary', () => {
  it('a two-hander compares against weapon + off-hand together', () => {
    const sword = make('arming_sword'), shield = make('heater'), maul = make('maul');
    expect(displacedBy({ weapon: sword, offhand: shield }, maul, 'weapon')).toEqual([sword, shield]);
    expect(displacedBy({ weapon: sword, offhand: shield }, make('mace'), 'weapon')).toEqual([sword]);
    expect(displacedBy({}, make('kettle_hat'), 'helm')).toEqual([]);
  });
  it('loadoutSummary: hands, off-hand category, empty slots, Common slots', () => {
    expect(loadoutSummary({ weapon: starterWeapon('s0000000000003') })).toEqual({
      weaponHands: 2, offhand: null, slotsEmpty: ['offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'],
      slotsCommon: ['weapon'],
    });
    expect(loadoutSummary({ weapon: make('arming_sword'), offhand: make('heater') })).toMatchObject({ weaponHands: 1, offhand: 'shield' });
  });
});
