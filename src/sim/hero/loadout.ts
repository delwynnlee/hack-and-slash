/**
 * Applying a loadout (SPEC §3.5). Owner after W0: stream C.
 *
 * Real rule: for each changed slot `removeBySource('eq:' + slot)`, add `itemModifiers(item, slot, …)`, then
 * `refreshDerived(e)`. Runs only on equip or level-up (≤ 0.2 ms), never per frame. Equip RULES (2H eviction,
 * rings, level requirement, weapon never empty) live only in A's `sim/items/equip.ts`.
 *
 * W0 STUB: no-op (the hero keeps its base sheet).
 */
import type { Entity } from '../types';
import type { HeroSpec } from './types';

export function applyLoadout(e: Entity, equipped: HeroSpec['equipped'], level: number): void {
  void e; void equipped; void level;
}
