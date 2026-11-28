/**
 * ItemInstance → ItemIconRequest (pure). Owner: stream D. Used by LootLayer (gather flights) and offered to the
 * app; the UI builds the same request itself (ui never imports render), from the same BaseDef fields.
 */
import type { ItemIconRequest } from '../../app/contracts';
import { BASES } from '../../content/items/bases';
import type { BaseDef, ItemInstance } from '../../sim/items/types';

const baseById = new Map<string, BaseDef>(BASES.map((b) => [b.id, b] as const));

/** The icon request of an item (unknown families keep their id and draw the category default). */
export function iconRequestOf(item: Pick<ItemInstance, 'baseId' | 'baseTier' | 'rarity' | 'namedId'>): ItemIconRequest {
  const b = baseById.get(item.baseId);
  const req: ItemIconRequest = { baseId: item.baseId, baseTier: item.baseTier, category: b?.category ?? 'w2', grain: b?.grain ?? 'iron', rarity: item.rarity };
  if (item.namedId !== undefined) req.namedId = item.namedId;
  return req;
}

/** Requests for every base family at tier I (the menu warm-up of SPEC §11.1: "then the 46 tier-I bases"). */
export function allTierOneRequests(): ItemIconRequest[] {
  return BASES.map((b) => ({ baseId: b.id, baseTier: 1, category: b.category, grain: b.grain, rarity: 'common' }));
}
