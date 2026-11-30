/**
 * Ichor Flask: 3 charges, heals 40 % of max life (× (1 + potionEffect)) — half instantly, the rest
 * over 1.2 s in 6 ticks — during a 0.35 s 'drink' action at moveMult 0.6. The charge and the instant
 * heal are committed when the drink starts; dodging out of it (allowed from 50 %) keeps both.
 * Drinking at full life is refused so a charge is never wasted.
 *
 * Kills refill charges: husk 0.12, other enemies 0.25, elites 1.0 of a charge.
 *
 * M2 (stream A): `potionMax = 3 + potionCharges` is set by the hero's derive (C, SPEC §3.5); every drink emits
 * 'potionDrunk' { entity, healed: the flask's whole heal } (Girdle of the Drowned Monarch, Inc 3); `refillPotions`
 * is the Ichor Font's refill.
 */
import { canStartAction, startAction } from '../actions';
import { heal } from '../combat';
import type { ActionSpec, Entity, PlayerState, WorldLike } from '../types';
import {
  POTION_DRINK_MOVE_MULT, POTION_DRINK_SECONDS, POTION_HEAL_FRACTION, POTION_HOT_SECONDS, POTION_HOT_TICKS, POTION_INSTANT_SHARE,
  POTION_REFILL_DEFAULT, POTION_REFILL_ELITE, POTION_REFILL_HUSK,
} from './constants';
import { runtimeOf } from './runtime';
import type { PressOutcome } from './runtime';

export const DRINK_SPEC: ActionSpec = {
  id: 'revenant.drink',
  anim: 'drink',
  duration: POTION_DRINK_SECONDS,
  speedStat: null,
  moveMult: POTION_DRINK_MOVE_MULT,
  turnRate: 8,
  cancelAfter: 1,
  dodgeCancelAfter: 0.5,
};

/** Total life restored by one flask. */
export function potionHealAmount(e: Entity): number {
  const max = e.health ? e.health.max : 0;
  const effect = e.stats ? e.stats.get('potionEffect') : 0;
  return max * POTION_HEAL_FRACTION * Math.max(0, 1 + effect);
}

/**
 * Would a flask press do anything now (the HUD's "usable" state)? True with a charge left and life
 * below max — the same conditions drinkPotion checks before refusing a press outright. A press that
 * is merely blocked by the current action (it buffers) still counts as usable.
 */
export function potionUsable(e: Entity): boolean {
  const st = e.player, h = e.health;
  return !!st && !!h && e.alive && st.potionCharges >= 1 && h.hp < h.max - 1e-6;
}

/** Drink a flask if possible. */
export function drinkPotion(w: WorldLike, e: Entity): PressOutcome {
  const st = e.player, h = e.health;
  if (!st || !h || !e.alive) return 'rejected';
  if (st.potionCharges < 1 || h.hp >= h.max - 1e-6) return 'rejected';
  if (!canStartAction(e, false, w.time)) return 'blocked';
  if (!startAction(w, e, DRINK_SPEC)) return 'blocked';

  st.potionCharges -= 1;
  st.stats.potionsUsed += 1;
  const total = potionHealAmount(e);
  heal(w, e, total * POTION_INSTANT_SHARE);
  const rt = runtimeOf(e);
  // A second flask during the heal-over-time folds the unhealed remainder into the new one.
  const rest = total * (1 - POTION_INSTANT_SHARE) + rt.hotTicks * rt.hotPerTick;
  rt.hotTicks = POTION_HOT_TICKS;
  rt.hotPerTick = rest / POTION_HOT_TICKS;
  rt.hotTimer = POTION_HOT_SECONDS / POTION_HOT_TICKS;
  w.emitFx({ type: 'sfx', id: 'potion', pos: { x: e.pos.x, y: e.pos.y } });
  // M2 (SPEC §2.3, §3.8 Girdle): `healed` = the flask's whole heal (instant + over time), not just the instant part.
  w.events.emit('potionDrunk', { entity: e, healed: total });
  return 'done';
}

/** Apply pending heal-over-time ticks. */
export function tickPotion(w: WorldLike, e: Entity, dt: number): void {
  const rt = runtimeOf(e);
  if (rt.hotTicks <= 0) return;
  rt.hotTimer -= dt;
  const interval = POTION_HOT_SECONDS / POTION_HOT_TICKS;
  while (rt.hotTimer <= 1e-9 && rt.hotTicks > 0) {
    rt.hotTicks -= 1;
    rt.hotTimer += interval;
    heal(w, e, rt.hotPerTick);
  }
  if (rt.hotTicks <= 0) { rt.hotTicks = 0; rt.hotPerTick = 0; rt.hotTimer = 0; }
}

/** Fraction of a flask charge refilled by killing `victim`. */
export function potionRefillFor(victim: Entity): number {
  if (victim.vis.elite) return POTION_REFILL_ELITE;
  const def = victim.ai ? victim.ai.defId : victim.vis.rig;
  return def === 'husk' ? POTION_REFILL_HUSK : POTION_REFILL_DEFAULT;
}

/** Add refill progress; whole charges are granted up to potionMax (progress is dropped when full). */
export function addPotionFill(st: PlayerState, amount: number): void {
  if (!(amount > 0)) return;
  if (st.potionCharges >= st.potionMax) { st.potionFill = 0; return; }
  st.potionFill += amount;
  while (st.potionFill >= 1 - 1e-9 && st.potionCharges < st.potionMax) {
    st.potionFill = Math.max(0, st.potionFill - 1);
    st.potionCharges += 1;
  }
  if (st.potionCharges >= st.potionMax) st.potionFill = 0;
}

/**
 * Refill Ichor Flask charges (Inc 2 W0; owner A, SPEC §6.8 "the font refills flasks once within 1.0 u", §3.6
 * potionCharges → potionMax). `charges` = 'full' (default: up to `potionMax`, the deep-flask stat included) or a whole
 * number of charges, capped at `potionMax`; a refill that fills the flask drops its progress (`potionFill = 0`, as the
 * courtyard breath does). Returns the charges added. Draws no RNG, emits nothing (B's director emits the font's
 * 'interact' FX and `font_drink`). B's Ichor Font calls it instead of writing PlayerState flask fields itself.
 * W0: final behaviour (A may extend it, e.g. a power that triggers on a refill; `w` is reserved for that).
 */
export function refillPotions(w: WorldLike, e: Entity, charges: number | 'full' = 'full'): number {
  void w;
  const st = e.player;
  if (!st) return 0;
  const before = st.potionCharges;
  const add = charges === 'full' ? st.potionMax : Math.max(0, Math.floor(charges));
  st.potionCharges = Math.min(st.potionMax, st.potionCharges + add);
  if (st.potionCharges >= st.potionMax) st.potionFill = 0;
  return st.potionCharges - before;
}
