/**
 * Activation costs after the hero's resource cost reduction (SPEC §3.6, family 59 "of Austerity"; ruling R15). Owner:
 * stream A.
 *
 * `effectiveCost(e, def)` = `def.cost × (1 − r)` with r = the entity's `resourceCostReduction` (stats.ts clamps it to
 * 0..0.8). It is read by `player/slots.ts canAfford / payCost` — the only Inc 2 consumer: activation costs only;
 * Reaping Gale's per-second Rage drain is not a cost in Inc 2 (the Inc 3 Mantle's CostHook decides that) — and by
 * Earthsplitter's refund of an interrupted slam (it gives back what was paid). Without the stat (the lab) it returns
 * `def.cost` itself, so nothing changes. Pure; no RNG.
 */
import type { AbilityDef, Entity } from '../types';

/** The cost `e` pays to activate `def` (see module doc). */
export function effectiveCost(e: Entity, def: Pick<AbilityDef, 'cost' | 'costKind'>): number {
  if (!(def.cost > 0) || def.costKind === 'none') return def.cost;
  const r = e.stats ? e.stats.get('resourceCostReduction') : 0;
  return r > 0 ? def.cost * (1 - Math.min(0.8, r)) : def.cost;
}
