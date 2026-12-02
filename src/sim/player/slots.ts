/**
 * Ability slots: cooldowns (divided by 1 + cooldownRecovery), costs (× (1 − resourceCostReduction), M2: the
 * activation cost only, abilities/cost.ts; M2 Inc 3: then the owner's cost hooks, sim/hitHooks.ts — the Sanguine Pact
 * pays it in Life) and casting.
 *
 * castSlot is the single entry point for slot abilities: cooldown → cost → action-cancel window →
 * AbilityContext → AbilityDef.activate → pay cost, start cooldown, emit 'abilityCast' (and
 * 'attackStarted' for attack-tagged abilities). Cooldowns tick in updatePlayer and emit
 * 'cooldownCompleted' when they reach zero.
 */
import type { Vec2 } from '../../core/math';
import { canStartAction } from '../actions';
import { abilityCost } from '../abilities/cost';
import type { CostKind } from '../hitHooks';
import { REVENANT_ABILITIES } from '../abilities/revenant';
import { spendResource } from '../combat';
import type { AbilityDef, AbilitySlotState, Entity, PlayerState, StatSheet, WorldLike } from '../types';
import { abilityContext } from './aim';
import type { PressOutcome } from './runtime';

/** Cooldown after cooldownRecovery: cd / (1 + cdr). */
export function effectiveCooldown(def: AbilityDef, stats: StatSheet | undefined): number {
  const cdr = stats ? stats.get('cooldownRecovery') : 0;
  return def.cooldown / Math.max(0.1, 1 + cdr);
}

/** Slot states for loadout entries 1..3 (entry 0 is the primary). */
export function makeSlots(loadout: readonly string[], stats: StatSheet | undefined): PlayerState['slots'] {
  const slot = (i: number): AbilitySlotState | null => {
    const id = loadout[i + 1];
    const def = id ? REVENANT_ABILITIES[id] : undefined;
    return def ? { abilityId: def.id, cooldown: 0, cooldownMax: effectiveCooldown(def, stats) } : null;
  };
  return [slot(0), slot(1), slot(2)];
}

/** The ability equipped in slot 0..2, or null. */
export function abilityInSlot(e: Entity, slot: number): AbilityDef | null {
  const s = e.player?.slots[slot];
  return s ? REVENANT_ABILITIES[s.abilityId] ?? null : null;
}

export { abilityCost };

/** Can `e` pay `cost` now? Life: it must stay above 0 (a payment never drops it below 1). */
function affordable(e: Entity, cost: { kind: CostKind; amount: number }): boolean {
  if (cost.kind === 'none' || !(cost.amount > 0)) return true;
  if (cost.kind === 'life') return !!e.health && e.health.hp > 1 && e.health.hp > cost.amount;
  const r = e.resource;
  return !!r && r.kind === cost.kind && r.current + 1e-9 >= cost.amount;
}

/** Can the entity pay the ability's cost right now (after its resourceCostReduction, SPEC §3.6, and its cost hooks)? */
export function canAfford(e: Entity, def: AbilityDef): boolean {
  if (!(def.cost > 0) || def.costKind === 'none') return true;
  return affordable(e, abilityCost(e, def));
}

function payCost(w: WorldLike, e: Entity, cost: { kind: CostKind; amount: number }): void {
  if (cost.kind === 'none' || !(cost.amount > 0)) return;
  if (cost.kind === 'life' && e.health) cost.amount = Math.min(cost.amount, e.health.hp - 1);
  // resourceSpent listeners can interrupt the caster synchronously.
  if (e.action) e.action.paidCost = cost;
  if (cost.kind === 'life' && e.health) e.health.hp -= cost.amount;
  else spendResource(w, e, cost.amount);
}

/** Off cooldown and affordable (the HUD's "usable" state for slot 0..2). */
export function slotUsable(e: Entity, slot: number): boolean {
  const s = e.player?.slots[slot];
  const def = abilityInSlot(e, slot);
  return !!s && !!def && s.cooldown <= 0 && canAfford(e, def);
}

/** Tick slot cooldowns; emits 'cooldownCompleted' when one reaches zero. */
export function tickCooldowns(w: WorldLike, e: Entity, dt: number): void {
  const st = e.player;
  if (!st) return;
  for (let i = 0; i < st.slots.length; i++) {
    const s = st.slots[i];
    if (!s || s.cooldown <= 0) continue;
    s.cooldown -= dt;
    if (s.cooldown <= 1e-9) {
      s.cooldown = 0;
      w.events.emit('cooldownCompleted', { entity: e, abilityId: s.abilityId });
    }
  }
}

/** Try to cast slot 0..2 with the press's raw aim (null = auto-target). */
export function castSlot(w: WorldLike, e: Entity, slot: number, rawAim: Vec2 | null, target: Entity | null): PressOutcome {
  const st = e.player;
  const s = st?.slots[slot];
  const def = abilityInSlot(e, slot);
  if (!st || !s || !def || !e.alive) return 'rejected';
  const cost = abilityCost(e, def);
  if (s.cooldown > 0 || !affordable(e, cost) || !canStartAction(e, false, w.time)) return 'blocked';
  if (!def.activate(w, e, abilityContext(e, def, rawAim, target))) return 'blocked';
  const action = e.action ?? undefined;
  payCost(w, e, cost);
  s.cooldownMax = effectiveCooldown(def, e.stats);
  s.cooldown = s.cooldownMax;
  w.events.emit('abilityCast', { caster: e, abilityId: def.id, tags: def.tags, action });
  if (def.tags.includes('attack')) w.events.emit('attackStarted', { source: e, actionId: e.action ? e.action.spec.id : def.id, tags: def.tags });
  return 'done';
}
