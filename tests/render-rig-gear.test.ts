/**
 * The six Inc 2 Revenant rig parts (SPEC §11.2: Grave Maul, Watch Halberd, Scrap Plate, Studded Jack, Bucket helm,
 * Kettle Hat). Owner: stream D. C's `heroEquipmentVisuals` writes `BaseDef.visual.equip` ids into `e.vis.equipment`; the
 * rig maps those six ids to their painted variants and every other item to the Hollow look (rags / hood / rusted
 * greatsword — STATUS says so).
 */
import { describe, expect, it } from 'vitest';
import { BASES } from '../src/content/items/bases';
import { REV_CHESTS, REV_GEAR_IDS, REV_HELMS, REV_WEAPONS, revChest, revHelm, revWeapon } from '../src/render/art/revenant';
import { equipmentKey, rigSpec } from '../src/render/rig/specs';

const texOf = (eq: Parameters<typeof rigSpec>[1], part: string): string => rigSpec('revenant', eq).parts.find((p) => p.id === part)!.tex;

describe('Revenant gear parts (Inc 2)', () => {
  it('the six equip ids exist on real bases of the right slot', () => {
    const bySlot = (slot: string): Set<string> => new Set(BASES.filter((b) => b.slot === slot).map((b) => b.visual.equip));
    for (const id of Object.keys(REV_GEAR_IDS.weapon)) expect(bySlot('weapon').has(id), id).toBe(true);
    for (const id of Object.keys(REV_GEAR_IDS.helm)) expect(bySlot('helm').has(id), id).toBe(true);
    for (const id of Object.keys(REV_GEAR_IDS.chest)) expect(bySlot('chest').has(id), id).toBe(true);
    expect(Object.keys(REV_GEAR_IDS.weapon).length + Object.keys(REV_GEAR_IDS.helm).length + Object.keys(REV_GEAR_IDS.chest).length).toBe(6);
  });

  it('each maps to its own painted variant and the rig spec draws it', () => {
    expect(revWeapon('grave_maul')).toBe('maul');
    expect(revWeapon('watch_halberd')).toBe('halberd');
    expect(revHelm('bucket_greathelm')).toBe('bucket');
    expect(revHelm('kettle_hat')).toBe('kettle');
    expect(revChest('scrap_plate')).toBe('scrap');
    expect(revChest('studded_jack')).toBe('studded');
    for (const v of ['maul', 'halberd'] as const) expect(REV_WEAPONS).toContain(v);
    for (const v of ['bucket', 'kettle'] as const) expect(REV_HELMS).toContain(v);
    for (const v of ['scrap', 'studded'] as const) expect(REV_CHESTS).toContain(v);
    expect(texOf({ weapon: 'grave_maul' }, 'weapon')).toBe('rev.weapon.maul');
    expect(texOf({ weapon: 'watch_halberd' }, 'weapon')).toBe('rev.weapon.halberd');
    expect(texOf({ helm: 'bucket_greathelm' }, 'head')).toBe('rev.head.bucket');
    expect(texOf({ helm: 'kettle_hat' }, 'head')).toBe('rev.head.kettle');
    for (const part of ['torso', 'cloak', 'hips', 'thighR', 'shinL', 'uarmR', 'farmL']) {
      expect(texOf({ chest: 'scrap_plate' }, part)).toBe(`rev.${part.replace(/[RL]$/, '')}.scrap`);
      expect(texOf({ chest: 'studded_jack' }, part)).toBe(`rev.${part.replace(/[RL]$/, '')}.studded`);
    }
    // A gear change rebuilds the rig's parts (the cache key follows the ids).
    expect(equipmentKey('revenant', { weapon: 'grave_maul' })).not.toBe(equipmentKey('revenant', { weapon: 'rusted_greatsword' }));
  });

  it('every other base keeps the Hollow look; the M1 tier ids are unchanged', () => {
    const gear = new Set<string>([...Object.keys(REV_GEAR_IDS.weapon), ...Object.keys(REV_GEAR_IDS.helm), ...Object.keys(REV_GEAR_IDS.chest)]);
    for (const b of BASES) {
      if (gear.has(b.visual.equip)) continue;
      if (b.slot === 'weapon') expect(revWeapon(b.visual.equip), b.id).toBe('rusted');
      if (b.slot === 'helm') expect(revHelm(b.visual.equip), b.id).toBe('hood');
      if (b.slot === 'chest') expect(revChest(b.visual.equip), b.id).toBe('rags');
    }
    expect([revWeapon('risen_greatsword'), revWeapon('ascendant_greatsword'), revWeapon(undefined), revWeapon('toString')]).toEqual(['risen', 'ascendant', 'rusted', 'rusted']);
    expect([revHelm('risen_helm'), revHelm('ascendant_crown'), revHelm(undefined)]).toEqual(['risen', 'ascendant', 'hood']);
    expect([revChest('risen_plate'), revChest('ascendant_plate'), revChest('rags'), revChest('constructor')]).toEqual(['risen', 'ascendant', 'rags', 'rags']);
  });
});
