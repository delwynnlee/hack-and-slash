/**
 * Status effects: damage-over-time, crowd control and damage modifiers.
 *
 *  | id         | effect                                             | stacking                         |
 *  |------------|----------------------------------------------------|----------------------------------|
 *  | bleed      | physical DoT, magnitude = dps per stack            | +stack (max 5), refresh, max mag |
 *  | burn       | fire DoT, magnitude = dps                          | refresh, keep max magnitude      |
 *  | poison     | poison DoT, magnitude = dps per stack              | +stack (max 10), refresh, max mag|
 *  | chill      | 30 % slow                                          | refresh                          |
 *  | slow       | slow = magnitude                                   | refresh, keep max magnitude      |
 *  | stun       | no movement / actions; interrupts action on apply  | refresh                          |
 *  | shock      | +10 % damage taken                                 | refresh                          |
 *  | vulnerable | +magnitude damage taken (default 0.2)              | refresh, keep max magnitude      |
 *  | fortify    | −magnitude damage taken (default 0.2)              | refresh, keep max magnitude      |
 *  | enrage     | +magnitude damage dealt (default 0.2)              | refresh, keep max magnitude      |
 *  | weaken     | −magnitude damage dealt (default 0.2)              | refresh, keep max magnitude      |
 *
 * DoTs tick every 0.5 s through `dealDamage` (tags ['dot'], unscaled, no crit/stagger/knockback/
 * hit-stop) with the applier as source, so kills and statistics are credited correctly.
 * Slows do not stack with each other: the strongest slow applies.
 */
import { interruptAction } from './actions';
import { dealDamage } from './combat';
import type { DamageSpec, DamageType, Entity, StatusId, StatusInstance, WorldLike } from './types';

/** Seconds between DoT ticks. */
export const DOT_TICK_INTERVAL = 0.5;
/** Fixed slow fraction of Chill. */
export const CHILL_SLOW = 0.3;
/** Fixed extra damage taken from Shock. */
export const SHOCK_BONUS = 0.1;
/** Magnitude used by vulnerable/fortify/enrage/weaken when applied with magnitude ≤ 0. */
export const DEFAULT_MODIFIER_MAGNITUDE = 0.2;

const MAX_STACKS: Partial<Record<StatusId, number>> = { bleed: 5, poison: 10 };
const DOT_TYPE: Partial<Record<StatusId, DamageType>> = { bleed: 'physical', burn: 'fire', poison: 'poison' };
const DEFAULTED_MAGNITUDE: ReadonlySet<StatusId> = new Set<StatusId>(['vulnerable', 'fortify', 'enrage', 'weaken']);
const EPS = 1e-6;

/** True for damage-over-time statuses (bleed, burn, poison). */
export function isDot(id: StatusId): boolean {
  return DOT_TYPE[id] !== undefined;
}

export function getStatus(e: Entity, id: StatusId): StatusInstance | undefined {
  const list = e.statuses;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return undefined;
}

export function hasStatus(e: Entity, id: StatusId): boolean {
  return getStatus(e, id) !== undefined;
}

/** Stunned entities cannot move or start actions. */
export function isStunned(e: Entity): boolean {
  return getStatus(e, 'stun') !== undefined;
}

/**
 * Apply (or refresh/stack) a status. Returns the live instance, or null when the target is dead or
 * the duration is not positive. Emits a 'status' fx and a 'statusApplied' event on every application.
 */
export function applyStatus(
  w: WorldLike, target: Entity, source: Entity | null, id: StatusId, duration: number, magnitude: number, stacks = 1,
): StatusInstance | null {
  if (!target.alive || target.remove || !(duration > 0)) return null;
  if (DEFAULTED_MAGNITUDE.has(id) && !(magnitude > 0)) magnitude = DEFAULT_MODIFIER_MAGNITUDE;
  if (id === 'chill') magnitude = CHILL_SLOW;
  if (id === 'shock') magnitude = SHOCK_BONUS;
  const maxStacks = MAX_STACKS[id] ?? 1;
  const addStacks = Math.max(1, Math.floor(stacks));

  let inst = getStatus(target, id);
  const previousStacks = inst?.stacks ?? 0;
  if (inst) {
    inst.stacks = Math.min(maxStacks, inst.stacks + (maxStacks > 1 ? addStacks : 0));
    inst.remaining = Math.max(inst.remaining, duration);
    inst.duration = Math.max(inst.duration, duration);
    inst.magnitude = Math.max(inst.magnitude, magnitude);
    if (source) inst.sourceId = source.id;
  } else {
    inst = {
      id, sourceId: source ? source.id : null, stacks: Math.min(maxStacks, addStacks),
      remaining: duration, duration, magnitude, tickTimer: DOT_TICK_INTERVAL,
    };
    target.statuses.push(inst);
  }

  if (id === 'stun' && target.action) interruptAction(w, target);

  w.emitFx({ type: 'status', entityId: target.id, status: id, applied: true });
  w.events.emit('statusApplied', id === 'bleed'
    ? { target, source, status: id, previousStacks, appliedMagnitude: magnitude }
    : { target, source, status: id });
  return inst;
}

/** Remove a status if present (emits the expiry fx). */
export function removeStatus(w: WorldLike, e: Entity, id: StatusId): void {
  const list = e.statuses;
  for (let i = 0; i < list.length; i++) {
    if (list[i].id !== id) continue;
    list.splice(i, 1);
    w.emitFx({ type: 'status', entityId: e.id, status: id, applied: false });
    return;
  }
}

/** Multiplier on movement speed from slow/chill/stun (0 when stunned). The strongest slow applies. */
export function moveSpeedFactor(e: Entity): number {
  let slow = 0;
  const list = e.statuses;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.id === 'stun') return 0;
    if ((s.id === 'chill' || s.id === 'slow') && s.magnitude > slow) slow = s.magnitude;
  }
  return 1 - Math.min(0.9, slow);
}

/** Multiplier on damage the entity takes from statuses (vulnerable, fortify, shock). */
export function damageTakenFactor(e: Entity): number {
  let f = 1;
  const list = e.statuses;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.id === 'vulnerable') f *= 1 + s.magnitude;
    else if (s.id === 'fortify') f *= 1 - s.magnitude;
    else if (s.id === 'shock') f *= 1 + s.magnitude;
  }
  return f > 0 ? f : 0;
}

/** Multiplier on damage the entity deals from statuses (enrage, weaken). */
export function damageDealtFactor(e: Entity): number {
  let f = 1;
  const list = e.statuses;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.id === 'enrage') f *= 1 + s.magnitude;
    else if (s.id === 'weaken') f *= 1 - s.magnitude;
  }
  return f > 0 ? f : 0;
}

/** Build the DamageSpec for one DoT tick. */
function dotTickSpec(s: StatusInstance, type: DamageType): DamageSpec {
  return {
    base: { [type]: s.magnitude * s.stacks * DOT_TICK_INTERVAL },
    tags: ['dot'],
    canCrit: false,
    stagger: 0,
    knockback: 0,
    unscaled: true,
    procDepth: 0,
    hitstopMs: 0,
    abilityId: `status.${s.id}`,
  };
}

/** Advance durations, tick DoTs (every 0.5 s) and expire statuses. */
export function updateStatuses(w: WorldLike, dt: number): void {
  const ents = w.entities;
  const n = ents.length;
  for (let ei = 0; ei < n; ei++) {
    const e = ents[ei];
    const list = e.statuses;
    if (list.length === 0) continue;
    if (!e.alive || e.remove) { list.length = 0; continue; }

    let i = 0;
    while (i < list.length) {
      const s = list[i];
      s.remaining -= dt;
      const type = DOT_TYPE[s.id];
      if (type !== undefined) {
        s.tickTimer -= dt;
        while (s.tickTimer <= EPS && e.alive) {
          s.tickTimer += DOT_TICK_INTERVAL;
          if (s.magnitude > 0) dealDamage(w, w.get(s.sourceId) ?? null, e, dotTickSpec(s, type), null);
        }
        // A tick may kill the entity (statuses cleared) or a proc may have reshaped the list.
        if (!e.alive || list[i] !== s) {
          if (!e.alive) break;
          continue;
        }
      }
      if (s.remaining <= EPS) {
        list.splice(i, 1);
        w.emitFx({ type: 'status', entityId: e.id, status: s.id, applied: false });
        continue;
      }
      i++;
    }
  }
}
