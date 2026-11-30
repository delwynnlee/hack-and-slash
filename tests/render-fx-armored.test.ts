/**
 * Armored hit sparks key on the chest's MATERIAL (Inc 2 integration of C's heroEquipmentVisuals with D's FxDirector):
 * the M1 tier plates and iron chest bases spark like metal; cloth, hide and the Hollow rags do not.
 */
import { describe, expect, it } from 'vitest';
import { BASES } from '../src/content/items/bases';
import { METAL_CHESTS, isMetalChest } from '../src/render/fx/FxDirector';
import { heroEquipmentVisuals } from '../src/sim/hero/loadout';
import { tierEquipment } from '../src/sim/player/tiers';

describe('FxDirector armored sparks: chest material', () => {
  it('iron chest bases and the tier plates are metal; cloth, hide and rags are not', () => {
    for (const b of BASES.filter((x) => x.slot === 'chest')) {
      expect(isMetalChest(b.visual.equip), `${b.id} (${b.grain})`).toBe(b.grain === 'iron');
    }
    expect(isMetalChest(tierEquipment('risen').chest)).toBe(true);
    expect(isMetalChest(tierEquipment('ascendant').chest)).toBe(true);
    expect(isMetalChest(tierEquipment('hollow').chest)).toBe(false); // rags
    expect(isMetalChest(undefined)).toBe(false);
  });

  it('covers at least one iron chest and excludes the named cloth / hide visuals', () => {
    expect(METAL_CHESTS.has('scrap_plate')).toBe(true);
    for (const soft of ['pilgrim_robe', 'burial_shroud', 'studded_jack', 'hunters_leathers', 'rags']) expect(METAL_CHESTS.has(soft), soft).toBe(false);
  });

  it('a new hero (no chest) shows rags, so first impressions are unchanged', () => {
    expect(isMetalChest(heroEquipmentVisuals({} as never).chest)).toBe(false);
  });
});
