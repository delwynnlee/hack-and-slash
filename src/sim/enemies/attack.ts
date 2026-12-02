/**
 * Enemy attack runner. Every enemy move (claw, bash, cleave, bolt, ring, charge, bite, summon
 * channel) is one ActionInstance with three phases driven from `onUpdate`:
 *
 *   wind-up  — telegraphs on the ground, 'enemy_windup' sfx, wind-up animation, usually rooted;
 *   strike   — at the first step whose start time reaches the wind-up end the move resolves
 *              (`onStrike`) against current positions, so a player who left the telegraph is safe
 *              and i-frames are honoured by dealDamage; the strike animation and 'enemy_attack' sfx
 *              play; `onActive` runs each step of this phase (charges move here);
 *   recovery — optional recovery animation; the attack token is returned when it begins.
 *
 * Because a strike happens no earlier than `telegraph.start + telegraph.duration`, the fill of a
 * telegraph always completes before its hit lands. An interrupt (stagger, stun, death) removes
 * telegraphs that have not resolved yet and releases the token through `onEnd`.
 */
import { interruptAction, setAnim, startAction } from '../actions';
import { isUnseen } from '../stealth';
import type { ActionInstance, ActionSpec, AnimName, Entity, SfxId, Tag, Telegraph, WorldLike } from '../types';
import { releaseToken } from './tokens';

export type TelegraphInit = Omit<Telegraph, 'id' | 'start'>;
export type AttackPhase = 0 | 1 | 2;

/** Normalised phase markers stored in ActionInstance.data. */
export const PHASE_KEY = 'phase';
export const WINDUP_END_KEY = 'windupEnd';
export const STRIKE_END_KEY = 'strikeEnd';

export interface EnemyAttackOptions {
  /** Action id, e.g. 'husk.claw'. */
  id: string;
  windup: number;
  strike: number;
  recovery: number;
  windupAnim: AnimName;
  strikeAnim: AnimName;
  recoverAnim?: AnimName;
  /** Physics move multiplier for the whole action (0 = rooted). Callbacks may drive `vel`. */
  moveMult?: number;
  superArmor?: boolean;
  tags: Tag[];
  targetId?: number | null;
  /** Ground telegraphs created when the wind-up starts. */
  telegraphs?: TelegraphInit[];
  /** Sound at wind-up start (default 'enemy_windup', null for none). */
  windupSfx?: SfxId | null;
  /** Sound at the strike (default 'enemy_attack', null for none). */
  strikeSfx?: SfxId | null;
  /** Per step during the wind-up (e.g. a caster tracking its target). */
  onWindup?(w: WorldLike, e: Entity, inst: ActionInstance, tgs: readonly Telegraph[], dt: number): void;
  /** Resolve the move. May end or replace the action (e.g. by stunning the owner). */
  onStrike(w: WorldLike, e: Entity, inst: ActionInstance): void;
  /** Per step during the strike phase. May shorten it via `endStrikePhase`. */
  onActive?(w: WorldLike, e: Entity, inst: ActionInstance, dt: number): void;
  /** After the action ends; `struck` tells whether the strike resolved. */
  onFinish?(w: WorldLike, e: Entity, inst: ActionInstance, interrupted: boolean, struck: boolean): void;
}

/** Phase of an attack instance started by this runner (0 wind-up, 1 strike, 2 recovery). */
export function attackPhase(inst: ActionInstance): AttackPhase {
  return (inst.data[PHASE_KEY] ?? 0) as AttackPhase;
}

/** True if `e` is running an attack started by this runner and is still winding up or striking. */
export function isAttacking(e: Entity): boolean {
  const a = e.action;
  return !!a && a.data[WINDUP_END_KEY] !== undefined && attackPhase(a) < 2;
}

/** End the strike phase now (e.g. a charge that connected); the recovery follows at full length. */
export function endStrikePhase(inst: ActionInstance, stepStart: number): void {
  const recovery = inst.duration - inst.data[STRIKE_END_KEY];
  inst.data[STRIKE_END_KEY] = stepStart;
  inst.duration = stepStart + Math.max(0, recovery);
}

/**
 * Start an attack. The caller must already hold the matching attack token (if any); it is released
 * when the strike phase ends or the action is interrupted. Returns null (and cleans up) if the
 * entity cannot act right now.
 */
export function startEnemyAttack(w: WorldLike, e: Entity, o: EnemyAttackOptions): ActionInstance | null {
  const windup = Math.max(0, o.windup);
  const strike = Math.max(1 / 30, o.strike);
  const recovery = Math.max(0, o.recovery);
  const spec: ActionSpec = {
    id: o.id,
    anim: o.windupAnim,
    duration: windup + strike + recovery,
    speedStat: null,
    moveMult: o.moveMult ?? 0,
    turnRate: 0,
    cancelAfter: 1,
    superArmor: o.superArmor,
  };

  let tgs: Telegraph[] = [];
  let struck = false;

  const onUpdate = (w: WorldLike, self: Entity, dt: number, inst: ActionInstance): void => {
    // Time at the start of this step relative to the action start (strikes never precede the telegraph end).
    const t0 = inst.t - dt;
    if (inst.data[PHASE_KEY] === 0) {
      if (t0 + 1e-9 < inst.data[WINDUP_END_KEY]) {
        o.onWindup?.(w, self, inst, tgs, dt);
        return;
      }
      // A kill earlier in this action step can hide the target after the AI already checked visibility.
      const target = inst.targetId !== null ? w.get(inst.targetId) : undefined;
      if (target && isUnseen(w, target, self)) {
        if (self.ai) self.ai.targetId = null;
        interruptAction(w, self);
        return;
      }
      inst.data[PHASE_KEY] = 1;
      struck = true;
      setAnim(w, self, o.strikeAnim, Math.max(0.05, inst.duration - t0));
      if (o.strikeSfx !== null) w.emitFx({ type: 'sfx', id: o.strikeSfx ?? 'enemy_attack', pos: { x: self.pos.x, y: self.pos.y } });
      o.onStrike(w, self, inst);
      if (self.action !== inst) return;
    }
    if (inst.data[PHASE_KEY] === 1) {
      o.onActive?.(w, self, inst, dt);
      if (self.action !== inst) return;
      if (t0 + 1e-9 >= inst.data[STRIKE_END_KEY]) {
        inst.data[PHASE_KEY] = 2;
        releaseToken(w, self);
        const left = inst.duration - t0;
        if (o.recoverAnim && left > 0) setAnim(w, self, o.recoverAnim, left);
      }
    }
  };

  const onEnd = (w: WorldLike, self: Entity, inst: ActionInstance, interrupted: boolean): void => {
    if (!struck) for (const t of tgs) w.removeTelegraph(t.id);
    releaseToken(w, self);
    o.onFinish?.(w, self, inst, interrupted, struck);
  };

  const inst = startAction(w, e, spec, { speed: 1, targetId: o.targetId ?? null, onUpdate, onEnd });
  if (!inst) {
    releaseToken(w, e);
    return null;
  }
  inst.data[PHASE_KEY] = 0;
  inst.data[WINDUP_END_KEY] = windup;
  inst.data[STRIKE_END_KEY] = windup + strike;
  if (o.telegraphs) tgs = o.telegraphs.map((t) => w.addTelegraph(t));
  if (o.windupSfx !== null) w.emitFx({ type: 'sfx', id: o.windupSfx ?? 'enemy_windup', pos: { x: e.pos.x, y: e.pos.y } });
  w.events.emit('attackStarted', { source: e, actionId: o.id, tags: o.tags });
  return inst;
}
