/**
 * Rage and Wrath (Revenant passive), plus the kill hook that refills Ichor Flasks.
 *
 * Rage (docs/M1_COMBAT_SPEC.md):
 *  - Hits landed: the first target of a swing grants `rageOnHit` (6), every extra target +2, capped
 *    at 2 × rageOnHit (12) per swing. Swings are identified by the runtime's active swing id (see
 *    runtime.ts); hits outside a swing count as their own swing. Proc hits (procDepth > 0) grant none.
 *  - Damage taken: +1 Rage per 2 % of max life lost.
 *  - Decay (8/s after 3 s out of combat) is applied by combat.updateVitals.
 *
 * Wrath: every full 10 Rage = +2 % attack speed and +2 % damage (max +20 % / +20 %). The attack-speed
 * part is a stat modifier (source 'wrath', kind 'increased', additive with other increased attack
 * speed) refreshed whenever Rage changes, so stat breakdowns show it. The damage part is applied by
 * the damage pipeline itself (damage.ts `wrathBonus`, part of the increased pools) and is therefore
 * NOT duplicated as a modifier here.
 *
 * Gameplay-event handlers are subscribed once per world (idempotently) by createPlayer, together
 * with combat-core's evade hook (Riposte, see riposte.ts).
 */
import { gainResource, setEvadeHook } from '../combat';
import { wrathBonus } from '../damage';
import type { Entity, GameEvents, WorldLike } from '../types';
import { RAGE_PER_EXTRA_TARGET, RAGE_PER_LIFE_FRACTION, RAGE_SWING_CAP_MULT, WRATH_SOURCE } from './constants';
import { addPotionFill, potionRefillFor } from './potion';
import { expireRiposte, onPlayerEvaded } from './riposte';
import { currentSwingGroup, runtimeOf } from './runtime';

/** True for a living-or-dead Revenant player entity with a Rage resource. */
export function isRevenant(e: Entity | null | undefined): e is Entity {
  return !!e && e.kind === 'player' && !!e.player && !!e.resource && e.resource.kind === 'rage';
}

/** Re-apply the Wrath attack-speed modifier if the Rage tier changed. Cheap when unchanged. */
export function syncWrath(e: Entity): void {
  const s = e.stats;
  if (!s) return;
  const bonus = wrathBonus(e);
  const rt = runtimeOf(e);
  if (Math.abs(bonus - rt.wrathApplied) < 1e-9) return;
  rt.wrathApplied = bonus;
  s.removeBySource(WRATH_SOURCE);
  if (bonus > 0) s.addModifier({ stat: 'attackSpeed', kind: 'increased', value: bonus, source: WRATH_SOURCE });
}

/** Rage the next hit of the current swing is worth (0 once the swing's cap is reached). */
function rageForHit(e: Entity): number {
  const rt = runtimeOf(e);
  const group = currentSwingGroup(rt);
  if (group !== rt.countedSwing) {
    rt.countedSwing = group;
    rt.swingHits = 0;
    rt.swingRage = 0;
  }
  const perHit = e.stats ? e.stats.get('rageOnHit') : 0;
  const cap = perHit * RAGE_SWING_CAP_MULT;
  const want = rt.swingHits === 0 ? perHit : RAGE_PER_EXTRA_TARGET;
  rt.swingHits += 1;
  const amount = Math.max(0, Math.min(want, cap - rt.swingRage));
  rt.swingRage += amount;
  return amount;
}

function onHitLanded(w: WorldLike, ev: GameEvents['hitLanded']): void {
  const e = ev.source;
  if (!isRevenant(e) || !e.alive) return;
  if ((ev.spec.procDepth ?? 0) > 0 || ev.result.evaded) return;
  const amount = rageForHit(e);
  if (amount <= 0) return;
  gainResource(w, e, amount);
  syncWrath(e);
}

function onDamageTaken(w: WorldLike, ev: GameEvents['damageTaken']): void {
  const e = ev.target;
  if (!isRevenant(e) || !e.alive || !e.health || !(e.health.max > 0)) return;
  const lost = ev.result.total;
  if (!(lost > 0)) return;
  gainResource(w, e, lost / (e.health.max * RAGE_PER_LIFE_FRACTION));
  syncWrath(e);
}

function onKilled(w: WorldLike, ev: GameEvents['killed']): void {
  // A riposte window still armed when the Revenant falls closes at once (its controller stops ticking).
  if (ev.target.kind === 'player' && ev.target.player) expireRiposte(w, ev.target);
  const killer = ev.killer;
  if (!killer || killer.kind !== 'player' || !killer.player || ev.target.kind !== 'enemy') return;
  addPotionFill(killer.player, potionRefillFor(ev.target));
}

interface Handlers {
  hitLanded: (ev: GameEvents['hitLanded']) => void;
  damageTaken: (ev: GameEvents['damageTaken']) => void;
  killed: (ev: GameEvents['killed']) => void;
}
const handlers = new WeakMap<WorldLike, Handlers>();

/**
 * Subscribe the Revenant gameplay hooks on `w.events`. Idempotent: calling it again (another player,
 * a restarted lab on the same world, a cleared bus) never leaves duplicate handlers.
 */
export function subscribeRevenantEvents(w: WorldLike): void {
  let h = handlers.get(w);
  if (!h) {
    h = {
      hitLanded: (ev) => onHitLanded(w, ev),
      damageTaken: (ev) => onDamageTaken(w, ev),
      killed: (ev) => onKilled(w, ev),
    };
    handlers.set(w, h);
  }
  w.events.off('hitLanded', h.hitLanded);
  w.events.off('damageTaken', h.damageTaken);
  w.events.off('killed', h.killed);
  w.events.on('hitLanded', h.hitLanded);
  w.events.on('damageTaken', h.damageTaken);
  w.events.on('killed', h.killed);
  setEvadeHook(w, onPlayerEvaded);
}

/** Remove the Revenant gameplay hooks from `w.events`. */
export function unsubscribeRevenantEvents(w: WorldLike): void {
  setEvadeHook(w, null);
  const h = handlers.get(w);
  if (!h) return;
  w.events.off('hitLanded', h.hitLanded);
  w.events.off('damageTaken', h.damageTaken);
  w.events.off('killed', h.killed);
}
