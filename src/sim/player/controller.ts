/**
 * Revenant controller: turns one InputIntent into actions every fixed step.
 *
 * Order per step: Wrath sync → cooldowns / dodge recharge / flask heal-over-time / riposte expiry / fissures →
 * channel hold states → targeting → presses (dodge > abilities > potion > attack) → input buffer →
 * hold-to-attack → locomotion and facing → combo timer.
 *
 * Input buffer (PlayerState.buffered): a press that cannot execute now (busy, on cooldown, out of
 * charges) is kept for 0.2 s and retried every step; when the blocker is the current action, the
 * 0.2 s count from the moment its cancel window opens (at most 0.75 s ahead), so an ability tapped
 * early in a held-attack swing still fires. The newest press replaces an older one, and
 * within one frame the highest-priority press wins. Attack presses during a Grave Cleave swing are
 * queued only from 50 % of the swing; they then stay valid until the swing ends (+0.2 s), because
 * swings chain only when the previous swing has finished. `buffered.at` is the time the 0.2 s window
 * counts from (the press time, or the end of the swing for queued attacks). Potion presses use
 * their own buffer slot in the runtime (PlayerState.buffered has no potion kind).
 *
 * Dead players are left untouched (combat-core handles death).
 */
import type { Vec2 } from '../../core/math';
import { turnToward } from '../../core/math';
import { canStartAction, setAnim } from '../actions';
import {
  REVENANT_ABILITIES, cleaveAcceptsQueue, cleaveHitPending, cleaveStepOf, cleaveStepTags, isCleaveAction, updateRevenantEffects,
} from '../abilities/revenant';
import { isStunned } from '../status';
import { selectTarget } from '../targeting';
import type { Entity, InputIntent, PlayerState, WorldLike } from '../types';
import { attackContext } from './aim';
import { FREE_TURN_RATE, INPUT_BUFFER_SECONDS, MOVE_DEADZONE, TARGET_RANGE } from './constants';
import { tickDodge, tryDodge } from './dodge';
import { drinkPotion, tickPotion } from './potion';
import { syncWrath } from './rage';
import { tickRiposte } from './riposte';
import { runtimeOf, setAbilityHeld } from './runtime';
import type { PressOutcome } from './runtime';
import { castSlot, tickCooldowns } from './slots';

type Buffered = NonNullable<PlayerState['buffered']>;
type AttackOutcome = PressOutcome | 'queue';

const copyVec = (v: Vec2 | null): Vec2 | null => (v ? { x: v.x, y: v.y } : null);

function moveDir(intent: InputIntent): Vec2 | null {
  const m = intent.move;
  return m.x * m.x + m.y * m.y > MOVE_DEADZONE * MOVE_DEADZONE ? { x: m.x, y: m.y } : null;
}

/** Start the next primary swing if possible ('queue' = mid-swing, past the queue threshold). */
function tryAttack(w: WorldLike, e: Entity, freeAim: Vec2 | null, move: Vec2, target: Entity | null): AttackOutcome {
  const st = e.player;
  if (!st || !e.alive) return 'rejected';
  const current = e.action;
  if (isCleaveAction(current)) return cleaveAcceptsQueue(current) ? 'queue' : 'rejected';
  if (!canStartAction(e, false, w.time)) return 'blocked';
  const def = REVENANT_ABILITIES[st.primaryId];
  if (!def) return 'rejected';
  if (!def.activate(w, e, attackContext(e, freeAim, move, target, def.range))) return 'blocked';
  const inst = e.action;
  const tags = isCleaveAction(inst) ? cleaveStepTags(cleaveStepOf(inst)) : def.tags;
  w.events.emit('attackStarted', { source: e, actionId: inst ? inst.spec.id : def.id, tags });
  return 'done';
}

/** Retry a buffered press. */
function runBuffered(w: WorldLike, e: Entity, b: Buffered, intent: InputIntent, target: Entity | null): AttackOutcome {
  if (b.kind === 'dodge') return tryDodge(w, e, b.aim);
  if (b.kind === 'ability') return castSlot(w, e, b.slot, b.aim, target);
  return tryAttack(w, e, b.aim, intent.move, target);
}

/** Seconds until the current action ends (0 if none). */
function remainingActionTime(e: Entity): number {
  const a = e.action;
  return a ? Math.max(0, a.duration - a.t) : 0;
}

/** Longest wait for a cancel window that still keeps a press alive (s). */
const MAX_CANCEL_WAIT = 0.75;

/**
 * Seconds until the current action can be cancelled by an ability / potion (or by a dodge), capped
 * at MAX_CANCEL_WAIT; 0 when idle or open-ended. A blocked press starts its 0.2 s buffer window
 * from that moment, so a press early in a swing is not lost while attack is held.
 */
function untilCancelWindow(e: Entity, forDodge: boolean): number {
  const a = e.action;
  if (!a) return 0;
  const win = forDodge ? (a.spec.dodgeCancelAfter ?? a.spec.cancelAfter) : a.spec.cancelAfter;
  const at = win < 1 ? win * a.duration : a.duration;
  if (!Number.isFinite(at)) return 0;
  return Math.min(MAX_CANCEL_WAIT, Math.max(0, at - a.t));
}

function handleInput(w: WorldLike, e: Entity, intent: InputIntent, target: Entity | null): void {
  const st = e.player!;
  const rt = runtimeOf(e);
  const now = w.time;
  let executed = false;
  let queued: Buffered | null = null;

  // ── fresh presses, highest priority first ──
  if (intent.dodgePressed) {
    const dir = moveDir(intent);
    const r = tryDodge(w, e, dir);
    if (r === 'done') executed = true;
    else if (r === 'blocked') queued = { kind: 'dodge', slot: 0, at: now + untilCancelWindow(e, true), aim: dir, aimPoint: null };
  }
  for (let i = 0; i < 3; i++) {
    if (!intent.abilityPressed[i]) continue;
    const aim = intent.abilityAim[i];
    const r: PressOutcome = executed ? 'blocked' : castSlot(w, e, i, aim, target);
    if (r === 'done') executed = true;
    else if (r === 'blocked' && !queued) queued = { kind: 'ability', slot: i, at: now + untilCancelWindow(e, false), aim: copyVec(aim), aimPoint: null };
  }
  if (intent.potionPressed) {
    const r: PressOutcome = executed ? 'blocked' : drinkPotion(w, e);
    if (r === 'done') { executed = true; rt.potionQueuedAt = -Infinity; }
    else if (r === 'blocked') rt.potionQueuedAt = now + untilCancelWindow(e, false);
  }
  if (intent.attackPressed) {
    const r: AttackOutcome = executed ? 'blocked' : tryAttack(w, e, intent.aim, intent.move, target);
    if (r === 'done') executed = true;
    else if (!queued && (r === 'queue' || r === 'blocked')) {
      const at = r === 'queue' ? now + remainingActionTime(e) : now;
      queued = { kind: 'attack', slot: 0, at, aim: copyVec(intent.aim), aimPoint: null };
    }
  }
  if (executed) st.buffered = null;
  if (queued) st.buffered = queued;

  // ── input buffer (presses from earlier steps) ──
  if (!executed && !queued && st.buffered) {
    const b = st.buffered;
    if (now > b.at + INPUT_BUFFER_SECONDS + 1e-9) st.buffered = null;
    else {
      const r = runBuffered(w, e, b, intent, target);
      if (r === 'done') { executed = true; st.buffered = null; }
      else if (r === 'rejected') st.buffered = null;
    }
  }
  if (!executed && !intent.potionPressed && rt.potionQueuedAt > -Infinity) {
    if (now > rt.potionQueuedAt + INPUT_BUFFER_SECONDS + 1e-9) rt.potionQueuedAt = -Infinity;
    else {
      const r = drinkPotion(w, e);
      if (r === 'done') executed = true;
      if (r !== 'blocked') rt.potionQueuedAt = -Infinity;
    }
  }

  // ── hold-to-attack: chain swings while the button is held ──
  if (!executed && intent.attackHeld) {
    if (tryAttack(w, e, intent.aim, intent.move, target) === 'done' && st.buffered?.kind === 'attack') st.buffered = null;
  }
}

function updateLocomotion(w: WorldLike, e: Entity, intent: InputIntent, dt: number): void {
  let mx = intent.move.x, my = intent.move.y;
  const ml = Math.hypot(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }
  const speed = e.stats ? e.stats.get('moveSpeed') : 0;
  e.vel.x = mx * speed;
  e.vel.y = my * speed;
  const moving = ml > MOVE_DEADZONE;
  const a = e.action;

  if (!a) {
    if (moving) e.facing = turnToward(e.facing, Math.atan2(my, mx), FREE_TURN_RATE * dt);
    const staggered = !!e.poise && e.poise.staggeredUntil > w.time;
    if (!staggered) setAnim(w, e, moving && !isStunned(e) ? 'run' : 'idle');
    return;
  }

  const rate = a.spec.turnRate;
  if (!(rate > 0)) return;
  let goal: number | null = null;
  if (isCleaveAction(a)) {
    // Until the blade connects, track the swing's target, else the free (mouse / stick) aim.
    if (cleaveHitPending(a)) {
      const t = w.get(a.targetId);
      const aim = intent.aim;
      if (t && t.alive && !t.remove) goal = Math.atan2(t.pos.y - e.pos.y, t.pos.x - e.pos.x);
      else if (aim && (aim.x !== 0 || aim.y !== 0)) goal = Math.atan2(aim.y, aim.x);
    }
  } else if (moving) {
    goal = Math.atan2(my, mx);
  }
  if (goal !== null) e.facing = turnToward(e.facing, goal, rate * dt);
}

function updateCombo(e: Entity, dt: number): void {
  const st = e.player!;
  if (isCleaveAction(e.action) || st.comboStep === 0) return;
  st.comboTimer -= dt;
  if (st.comboTimer <= 1e-9) {
    st.comboTimer = 0;
    st.comboStep = 0;
  }
}

/** Read intent, manage targeting, buffering, combo, abilities, dodge, potion, cooldowns. */
export function updatePlayer(w: WorldLike, intent: InputIntent, dt: number): void {
  const e = w.player();
  if (!e || !e.player || !e.alive || e.remove) return;
  const st = e.player;

  syncWrath(e);
  tickCooldowns(w, e, dt);
  tickDodge(e, dt);
  tickPotion(w, e, dt);
  tickRiposte(w, e);
  updateRevenantEffects(w, e);
  if (!e.alive) return;

  for (let i = 0; i < st.slots.length; i++) {
    const s = st.slots[i];
    if (s) setAbilityHeld(e, s.abilityId, intent.abilityHeld[i] === true);
  }

  const target = selectTarget(w, e, intent, TARGET_RANGE);
  handleInput(w, e, intent, target);
  updateLocomotion(w, e, intent, dt);
  updateCombo(e, dt);
}
