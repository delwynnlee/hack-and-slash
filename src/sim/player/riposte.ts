/**
 * Riposte — the Revenant's perfect dodge (docs/M1_COMBAT_SPEC.md "Dodge — Grave Step", M1 polish 2).
 *
 * Rule: when an enemy damage instance (melee, projectile or area; never a DoT tick) that would deal
 * ≥ 1 damage is negated because the player is inside GRAVE STEP i-frames (not Ruinous Leap's flight,
 * not any other invulnerability), then — once per dodge —
 *   - the Revenant gains +12 Rage;
 *   - FxEvent 'riposte' phase 'ready' (until = time + 1.2) and a gold 'text' info "Riposte" anchored
 *     on the player are emitted (the usual "Evaded" text is skipped for that hit);
 *   - a 1.2 s window opens: the next Grave Cleave step that LANDS a hit is a guaranteed crit with
 *     +50 % stagger and +30 ms hit-stop (World caps the total at 120 ms) on every target of that
 *     step; then 'riposte' phase 'spent'. If no cleave lands in time, or the Revenant dies with the
 *     window armed: phase 'expired'.
 * A new perfect dodge while a window is open refreshes it (and grants the Rage again).
 *
 * "Negated because inside Grave Step i-frames" also covers a strike that resolves while the roll's
 * i-frames run and whose shape contains the spot where the roll BEGAN (dodgeGhost): enemy strikes
 * and projectiles deal such a hit to the player, where the i-frames evade it.
 *
 * Detection runs from combat-core's evade hook (combat.setEvadeHook, installed per world by
 * subscribeRevenantEvents). "Would deal ≥ 1" uses damage.previewHitTotal, which never touches
 * world.rng, so riposte detection cannot change a seeded run's random sequence.
 */
import { LAST_COMBAT_KEY, gainResource } from '../combat';
import { previewHitTotal } from '../damage';
import type { Vec2 } from '../../core/math';
import type { DamageSpec, Entity, WorldLike } from '../types';
import { DODGE_SPEC } from './dodge';

/** Rage granted by a perfect dodge. */
export const RIPOSTE_RAGE = 12;
/** Seconds the riposte stays armed. */
export const RIPOSTE_WINDOW = 1.2;
/** Stagger multiplier of the riposte cleave. */
export const RIPOSTE_STAGGER_MULT = 1.5;
/** Extra hit-stop (ms) of the riposte cleave (on top of the step's own and the crit's). */
export const RIPOSTE_HITSTOP_MS = 30;
/** Smallest negated hit (after mitigation, no rolls) that arms a riposte. */
export const RIPOSTE_MIN_DAMAGE = 1;
/** Gold: the riposte colour (text, FX, button glow). */
export const RIPOSTE_COLOR = 0xffc94a;

/** entity.data key: world.time the armed riposte window ends (absent / 0 = not armed). */
export const RIPOSTE_UNTIL_KEY = 'riposte.until';
/** ActionInstance.data flag on a Grave Step that already armed its riposte (once per dodge). */
const DODGE_USED_KEY = 'riposte';

/**
 * Where the current Grave Step began, while its i-frames still run (else null). A strike that would
 * have hit a body standing there was dodged THROUGH the i-frames — the roll carries the body out of
 * reach within a few frames, so judging melee and area strikes only at the current position would
 * make a melee riposte a 5-frame trick. Enemy strikes and projectiles test this "ghost" too.
 */
export function dodgeGhost(w: WorldLike, e: Entity, out: Vec2): Vec2 | null {
  const a = e.action;
  if (!a || a.spec.id !== DODGE_SPEC.id || !(w.time < e.invulnerableUntil)) return null;
  const x = a.data.fromX, y = a.data.fromY;
  if (x === undefined || y === undefined) return null;
  out.x = x;
  out.y = y;
  return out;
}

/** True while a riposte is armed on `e`. */
export function riposteArmed(w: WorldLike, e: Entity): boolean {
  const until = e.data[RIPOSTE_UNTIL_KEY];
  return typeof until === 'number' && until > w.time;
}

/** World time the armed window ends, or 0. */
export function riposteUntil(e: Entity): number {
  const until = e.data[RIPOSTE_UNTIL_KEY];
  return typeof until === 'number' ? until : 0;
}

function pos(e: Entity): Vec2 {
  return { x: e.pos.x, y: e.pos.y };
}

/**
 * Evade hook: arm a riposte if `target` is the Revenant rolling through a hostile hit that would
 * have dealt ≥ 1 damage. Returns true when it showed its own text (the caller then skips "Evaded").
 */
export function onPlayerEvaded(w: WorldLike, target: Entity, source: Entity | null, spec: DamageSpec, dir: Vec2 | null): boolean {
  if (target.kind !== 'player' || !target.player || !target.alive) return false;
  if (spec.tags.includes('dot')) return false;
  if (source && source.team === target.team) return false;
  const a = target.action;
  if (!a || a.spec.id !== DODGE_SPEC.id) return false;
  if (a.data[DODGE_USED_KEY] === 1) return false;
  if (previewHitTotal(w, source, target, spec, dir) < RIPOSTE_MIN_DAMAGE) return false;

  a.data[DODGE_USED_KEY] = 1;
  const until = w.time + RIPOSTE_WINDOW;
  target.data[RIPOSTE_UNTIL_KEY] = until;
  target.data[LAST_COMBAT_KEY] = w.time;
  gainResource(w, target, RIPOSTE_RAGE);
  w.emitFx({ type: 'riposte', entityId: target.id, phase: 'ready', pos: pos(target), until });
  w.emitFx({ type: 'text', pos: pos(target), text: 'Riposte', kind: 'info', color: RIPOSTE_COLOR, entityId: target.id });
  return true;
}

/**
 * Riposte bonus for a Grave Cleave step about to resolve: when armed, makes `spec` a guaranteed crit
 * with +50 % stagger and +30 ms hit-stop (mutates the fresh per-swing spec). Returns true if applied.
 */
export function applyRiposte(w: WorldLike, e: Entity, spec: DamageSpec): boolean {
  if (!riposteArmed(w, e)) return false;
  spec.critBonus = Math.max(spec.critBonus ?? 0, 1);
  spec.stagger *= RIPOSTE_STAGGER_MULT;
  spec.hitstopMs = (spec.hitstopMs ?? 0) + RIPOSTE_HITSTOP_MS;
  return true;
}

/** The riposte cleave landed: close the window and emit 'spent'. */
export function spendRiposte(w: WorldLike, e: Entity): void {
  if (!(riposteUntil(e) > 0)) return;
  e.data[RIPOSTE_UNTIL_KEY] = 0;
  w.emitFx({ type: 'riposte', entityId: e.id, phase: 'spent', pos: pos(e) });
}

/** The Revenant died with a window still armed: close it now ('expired'), so ready = spent + expired holds. */
export function expireRiposte(w: WorldLike, e: Entity): void {
  if (!(riposteUntil(e) > 0)) return;
  e.data[RIPOSTE_UNTIL_KEY] = 0;
  w.emitFx({ type: 'riposte', entityId: e.id, phase: 'expired', pos: pos(e) });
}

/** Per step (player controller): close an unused window with 'expired'. */
export function tickRiposte(w: WorldLike, e: Entity): void {
  const until = riposteUntil(e);
  if (!(until > 0) || w.time < until) return;
  e.data[RIPOSTE_UNTIL_KEY] = 0;
  w.emitFx({ type: 'riposte', entityId: e.id, phase: 'expired', pos: pos(e) });
}
