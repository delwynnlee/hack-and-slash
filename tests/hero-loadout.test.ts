/**
 * Applying a loadout (SPEC §3.5 "Property test", M2_PLAN §2.8 C hero-loadout): random equip / unequip / level
 * sequences on a live hero always leave every stat's `breakdown()` identical to a freshly built sheet of the
 * same level and loadout (`heroStatSheet`, which the estimator and ProfileView use), and returning to the start
 * loadout restores the start breakdowns exactly. refreshDerived keeps life / poise FRACTIONS, clamps Rage, and
 * re-derives flask, dodge and cooldown maxima; the published equipped map feeds A's loot hero reader and the
 * weapon feel. Seeded (core Rng), no Math.random.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { starterKitWeapon } from '../src/meta/profile';
import { createArenaMap } from '../src/sim/arena';
import { applyCarry, createHero, heroCarry } from '../src/sim/hero/create';
import { GREATSWORD_FEEL, weaponFeelOf } from '../src/sim/hero/feel';
import { applyLoadout, heroEquipmentVisuals } from '../src/sim/hero/loadout';
import { heroStatSheet } from '../src/sim/hero/sheet';
import { allBases, baseDef } from '../src/sim/items/catalog';
import { EQUIP_SLOTS, equipSlotsFor } from '../src/sim/items/equip';
import { rollItem } from '../src/sim/items/roll';
import type { EquipSlot, ItemInstance } from '../src/sim/items/types';
import { heroEquipped, heroLoadout } from '../src/sim/loot/hero';
import { STAT_IDS } from '../src/sim/types';
import type { Entity } from '../src/sim/types';
import { World } from '../src/sim/world';

const RARITIES = ['common', 'magic', 'rare'] as const;

function randomItem(rng: Rng, slot: EquipSlot, n: number): ItemInstance {
  const bases = allBases().filter((b) => equipSlotsFor({ baseId: b.id }).includes(slot));
  const b = bases[rng.int(0, bases.length - 1)];
  return rollItem(rng, {
    uid: `prop${n}`, rarity: RARITIES[rng.int(0, 2)], itemLevel: rng.int(1, 19), source: 'kill',
    areaId: 'courtyard', areaLevel: 4, heroLevel: 20, playSec: 0, baseId: b.id, pool: 'inc4',
  });
}

function expectSameSheet(e: Entity, level: number, eq: Partial<Record<EquipSlot, ItemInstance>>): void {
  const ref = heroStatSheet(level, eq);
  for (const id of STAT_IDS) {
    const got = e.stats!.breakdown(id);
    const want = ref.breakdown(id);
    expect(got.final, id).toBeCloseTo(want.final, 9);
    expect(got.flat, id).toBeCloseTo(want.flat, 9);
    expect(got.increased, id).toBeCloseTo(want.increased, 9);
    expect(got.more.slice().sort(), id).toEqual(want.more.slice().sort());
  }
}

describe('hero loadout (property)', () => {
  it('random equip / unequip / level sequences match a fresh sheet and return to the start exactly', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const rng = new Rng(seed * 7919);
      const w = new World(createArenaMap(), seed);
      const start: Partial<Record<EquipSlot, ItemInstance>> = { weapon: starterKitWeapon('prop', 0) };
      const e = createHero(w, { x: 13, y: 13 }, { heroId: 'prop', level: 1, xp: 0, equipped: start, carry: null });
      const before = STAT_IDS.map((id) => e.stats!.breakdown(id));
      let eq: Partial<Record<EquipSlot, ItemInstance>> = { ...start };
      let level = 1;
      for (let step = 0; step < 40; step++) {
        const slot = EQUIP_SLOTS[rng.int(0, EQUIP_SLOTS.length - 1)];
        const r = rng.next();
        if (r < 0.55) eq = { ...eq, [slot]: randomItem(rng, slot, seed * 1000 + step) };
        else if (r < 0.85 && slot !== 'weapon') { eq = { ...eq }; delete eq[slot]; }
        else level = rng.int(1, 20);
        applyLoadout(e, eq, level);
        expectSameSheet(e, level, eq);
        expect(e.player!.level).toBe(level);
      }
      applyLoadout(e, start, 1);
      const after = STAT_IDS.map((id) => e.stats!.breakdown(id));
      after.forEach((b, i) => {
        expect(b.final).toBeCloseTo(before[i].final, 12);
        expect(b.flat).toBeCloseTo(before[i].flat, 12);
        expect(b.increased).toBeCloseTo(before[i].increased, 12);
        expect(b.more).toEqual(before[i].more);
      });
    }
  });

  it('refreshDerived keeps fractions and re-derives the maxima; the map is published', () => {
    const w = new World(createArenaMap(), 2);
    const e = createHero(w, { x: 13, y: 13 }, { heroId: 'd', level: 1, xp: 0, equipped: { weapon: starterKitWeapon('d', 0) }, carry: null });
    e.health!.hp = 60;            // half life
    e.resource!.current = 40;
    applyLoadout(e, { weapon: starterKitWeapon('d', 0) }, 6);   // +60 life from growth
    expect(e.health!.max).toBe(180);
    expect(e.health!.hp).toBeCloseTo(90, 9);
    expect(e.poise!.max).toBe(65);
    expect(e.stats!.get('armor')).toBe(30);
    expect(e.resource!.current).toBe(40);
    expect(heroEquipped(e)?.weapon?.baseId).toBe('greatsword');
    expect(heroLoadout(e)).toMatchObject({ weaponHands: 2, offhand: null, slotsCommon: ['weapon'] });
    expect(weaponFeelOf(e)).toEqual(GREATSWORD_FEEL);
  });

  it('a maul swings like a maul (weapon feel from the equipped base)', () => {
    const w = new World(createArenaMap(), 2);
    const maul = rollItem(new Rng(3), { uid: 'maul1', rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 3, playSec: 0, baseId: 'maul' });
    const e = createHero(w, { x: 13, y: 13 }, { heroId: 'm', level: 3, xp: 0, equipped: { weapon: maul }, carry: null });
    expect(weaponFeelOf(e).swing).toBe('overhead');
    expect(weaponFeelOf(e).reach).toBeCloseTo(2.1, 9);
  });

  it('the carry round-trips and is clamped to the new world', () => {
    const w = new World(createArenaMap(), 2);
    const e = createHero(w, { x: 13, y: 13 }, { heroId: 'c', level: 4, xp: 10, equipped: { weapon: starterKitWeapon('c', 0) }, carry: null });
    e.health!.hp = e.health!.max * 0.4;
    e.resource!.current = 55;
    e.player!.potionCharges = 1;
    e.player!.potionFill = 0.5;
    e.player!.dodgeCharges = 1;
    e.player!.dodgeRecharge = 0.7;
    e.player!.slots[2]!.cooldown = 2.5;   // Earthsplitter (9 s)
    const c = heroCarry(w, e);
    const w2 = new World(createArenaMap(), 3);
    const e2 = createHero(w2, { x: 13, y: 13 }, { heroId: 'c', level: 4, xp: 10, equipped: { weapon: starterKitWeapon('c', 0) }, carry: c });
    expect(heroCarry(w2, e2)).toEqual(c);
    expect(e2.player!.xp).toBe(10);
    applyCarry(e2, { ...c, lifeFrac: 7, rage: 1e6, potions: 99, dodgeCharges: -3, slotCooldowns: [999, -1, 0], powerCooldowns: { a: 3, b: -1 } });
    expect(e2.health!.hp).toBe(e2.health!.max);
    expect(e2.resource!.current).toBe(e2.resource!.max);
    expect(e2.player!.potionCharges).toBe(e2.player!.potionMax);
    expect(e2.player!.dodgeCharges).toBe(0);
    expect(e2.player!.slots[0]!.cooldown).toBe(e2.player!.slots[0]!.cooldownMax);
    expect(e2.player!.slots[1]!.cooldown).toBe(0);
    expect(heroCarry(w2, e2).powerCooldowns).toEqual({ a: 3 });
  });
});

describe('heroEquipmentVisuals (Inc 2, C; D\'s Revenant rig parts, SPEC §11.2)', () => {
  const roll = (baseId: string, uid: string): ItemInstance =>
    rollItem(new Rng(3), { uid, rarity: 'magic', itemLevel: 5, source: 'kill', areaId: 'ossuary', areaLevel: 3, heroLevel: 5, playSec: 0, baseId, pool: 'inc2' });

  it('weapon / off-hand / helm / chest from each worn base; the Hollow look for a missing or unknown weapon and chest', () => {
    expect(heroEquipmentVisuals({})).toEqual({ weapon: 'rusted_greatsword', chest: 'rags' });
    const maul = roll('maul', 'vis00000000001');
    const shield = roll('heater', 'vis00000000002');
    const helm = roll('kettle_hat', 'vis00000000003');
    const chest = roll('scrap_plate', 'vis00000000004');
    expect(heroEquipmentVisuals({ weapon: maul, offhand: shield, helm, chest })).toEqual({
      weapon: baseDef('maul')!.visual.equip, offhand: baseDef('heater')!.visual.equip, helm: baseDef('kettle_hat')!.visual.equip, chest: baseDef('scrap_plate')!.visual.equip,
    });
    expect(heroEquipmentVisuals({ weapon: { ...maul, baseId: 'unknown_base' }, helm: { ...helm, baseId: 'unknown_base' } })).toEqual({ weapon: 'rusted_greatsword', chest: 'rags' });
    // Every base has an equip key (the rig falls back to the Hollow parts for keys it does not draw).
    for (const b of allBases()) expect(b.visual.equip.length, b.id).toBeGreaterThan(0);
  });

  it('applyLoadout writes it into vis.equipment on every change (the starter hero keeps the Hollow look)', () => {
    const map = createArenaMap();
    const w = new World(map, 1);
    const e = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, { heroId: 'vis', level: 5, xp: 0, equipped: { weapon: starterKitWeapon('vis', 0) }, carry: null });
    expect(e.vis.equipment).toEqual({ weapon: 'rusted_greatsword', chest: 'rags' });
    const chest = roll('scrap_plate', 'vis00000000005');
    applyLoadout(e, { weapon: starterKitWeapon('vis', 0), chest }, 5);
    expect(e.vis.equipment).toEqual({ weapon: 'rusted_greatsword', chest: baseDef('scrap_plate')!.visual.equip });
    applyLoadout(e, { weapon: starterKitWeapon('vis', 0) }, 5);
    expect(e.vis.equipment).toEqual({ weapon: 'rusted_greatsword', chest: 'rags' });
  });
});
