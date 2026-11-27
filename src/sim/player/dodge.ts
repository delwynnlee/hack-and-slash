/**
 * Grave Step: a 0.36 s roll of 4.2 u along the movement input (else the facing), invulnerable for
 * the first 75 %, on 2 charges that recharge one at a time (dodgeRecharge s per charge).
 *
 * The roll cancels other actions inside their dodge-cancel windows (ActionSpec.dodgeCancelAfter).
 * Its path is planned with sweepTo so it stops at walls; bodies pass through enemies while the
 * i-frames last (physics separation skips i-framed bodies). Emits 'dodge' fx, a 'dodge' trail for
 * the duration, the 'dodge' sound and the 'dodged' gameplay event.
 */
import type { Vec2 } from '../../core/math';
import { actionProgress, canStartAction, startAction } from '../actions';
import type { ActionInstance, ActionSpec, Entity, WorldLike } from '../types';
import { DODGE_CANCEL_AFTER, DODGE_DISTANCE, DODGE_DURATION, DODGE_IFRAMES, MOVE_DEADZONE } from './constants';
import { advancePlannedMove, planMove } from './motion';
import type { PressOutcome } from './runtime';

export const DODGE_SPEC: ActionSpec = {
  id: 'revenant.dodge',
  anim: 'dodge',
  duration: DODGE_DURATION,
  speedStat: null,
  moveMult: 0,
  turnRate: 0,
  cancelAfter: DODGE_CANCEL_AFTER,
  dodgeCancelAfter: DODGE_CANCEL_AFTER,
  iframes: [DODGE_IFRAMES[0], DODGE_IFRAMES[1]],
};

function onUpdate(w: WorldLike, self: Entity, _dt: number, inst: ActionInstance): void {
  const p = Math.min(1, actionProgress(inst));
  advancePlannedMove(w, self, inst.data, 1 - (1 - p) * (1 - p));
}

function onEnd(w: WorldLike, self: Entity): void {
  w.emitFx({ type: 'trail', entityId: self.id, style: 'dodge', on: false });
}

/** Roll along `dir` (length > deadzone) or the facing. */
export function tryDodge(w: WorldLike, e: Entity, dir: Vec2 | null): PressOutcome {
  const st = e.player;
  if (!st || !e.alive) return 'rejected';
  if (st.dodgeCharges < 1) return 'blocked';
  if (!canStartAction(e, true, w.time)) return 'blocked';

  let ux = Math.cos(e.facing), uy = Math.sin(e.facing);
  if (dir) {
    const l = Math.hypot(dir.x, dir.y);
    if (l > MOVE_DEADZONE) { ux = dir.x / l; uy = dir.y / l; }
  }
  const inst = startAction(w, e, DODGE_SPEC, { aim: { x: ux, y: uy }, onUpdate, onEnd, forDodge: true });
  if (!inst) return 'blocked';

  const from = { x: e.pos.x, y: e.pos.y };
  // Where the roll began: strikes that would have hit here while the i-frames run are negated by them (Riposte).
  inst.data.fromX = from.x;
  inst.data.fromY = from.y;
  const to = planMove(w, e, { x: e.pos.x + ux * DODGE_DISTANCE, y: e.pos.y + uy * DODGE_DISTANCE }, inst.data);
  e.facing = Math.atan2(uy, ux);
  st.dodgeCharges -= 1;
  st.stats.dodges += 1;
  w.emitFx({ type: 'dodge', entityId: e.id, from, to });
  w.emitFx({ type: 'trail', entityId: e.id, style: 'dodge', on: true });
  w.emitFx({ type: 'sfx', id: 'dodge', pos: { x: from.x, y: from.y } });
  w.events.emit('dodged', { entity: e });
  return 'done';
}

/** Recharge dodge charges one at a time; keeps dodgeMax in sync with the dodgeCharges stat. */
export function tickDodge(e: Entity, dt: number): void {
  const st = e.player;
  if (!st) return;
  const max = e.stats ? Math.max(0, Math.floor(e.stats.get('dodgeCharges') + 1e-9)) : st.dodgeMax;
  st.dodgeMax = max;
  if (st.dodgeCharges >= max) {
    st.dodgeCharges = max;
    st.dodgeRecharge = 0;
    return;
  }
  const per = e.stats ? e.stats.get('dodgeRecharge') : 1.6;
  st.dodgeRecharge += dt;
  while (st.dodgeRecharge >= per - 1e-9 && st.dodgeCharges < max) {
    st.dodgeRecharge = Math.max(0, st.dodgeRecharge - per);
    st.dodgeCharges += 1;
  }
  if (st.dodgeCharges >= max) st.dodgeRecharge = 0;
}
