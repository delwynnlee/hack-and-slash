/**
 * Activation costs after the hero's resource cost reduction (SPEC §3.6, family 59 "of Austerity"; ruling R15). Owner:
 * stream A.
 *
 * `effectiveCost(e, def)` = `def.cost × (1 − r)` with r = the entity's `resourceCostReduction` (stats.ts clamps it to
 * 0..0.8). It is read by `player/slots.ts canAfford / payCost` — the only Inc 2 consumer: activation costs only;
 * Reaping Gale's per-second Rage drain is not a cost in Inc 2 (the Inc 3 Mantle's CostHook decides that) — and by
 * Earthsplitter's refund of an interrupted slam (it gives back what was paid). Without the stat (the lab) it returns
 * `def.cost` itself, so nothing changes. Pure; no RNG.
 *
 * M2 Inc 3 (A-lead): `abilityCost(e, def)` is what is actually paid — `effectiveCost` in the ability's own kind, then
 * rewritten by the owner's cost hooks (sim/hitHooks.ts `resolveCost`; SPEC §3.8: the Sanguine Pact pays Life instead of
 * Rage). Read by `player/slots.ts canAfford / payCost` and Earthsplitter's refund. Reaping Gale's per-step channel drain
 * resolves through the same hooks (reapingGale.ts). Without cost hooks it is `{ kind: def.costKind, amount:
 * effectiveCost(e, def) }` (the lab).
 */
import { resolveCost } from '../hitHooks';
import type { CostKind } from '../hitHooks';
import type { AbilityDef, Entity } from '../types';

/** The cost `e` pays to activate `def` (see module doc). */
export function effectiveCost(e: Entity, def: Pick<AbilityDef, 'cost' | 'costKind'>): number {
  if (!(def.cost > 0) || def.costKind === 'none') return def.cost;
  const r = e.stats ? e.stats.get('resourceCostReduction') : 0;
  return r > 0 ? def.cost * (1 - Math.min(0.8, r)) : def.cost;
}

/**
 * What `e` pays to activate `def` (see module doc): a free ability (cost ≤ 0 or kind 'none') stays free and asks no
 * hook. Pure (the HUD reads it every frame through `slotUsable`).
 */
export function abilityCost(e: Entity, def: AbilityDef): { kind: CostKind; amount: number } {
  const cost = { kind: def.costKind, amount: effectiveCost(e, def) };
  if (!(def.cost > 0) || def.costKind === 'none') return cost;
  resolveCost(e, def, cost);
  return cost;
}
