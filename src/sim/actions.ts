/**
 * Action runner: attacks, abilities, dodges and enemy moves are timed `ActionInstance`s.
 *
 *  - Speed: `opts.speed ?? entity.stats.get(spec.speedStat) ?? 1`; scaled duration = spec.duration / speed.
 *  - Cancel windows: another action may start once normalised time ≥ cancelAfter (dodges use
 *    dodgeCancelAfter, defaulting to cancelAfter). Dead, stunned or staggered entities cannot act.
 *  - Markers fire once, in time order, possibly several in one step; a marker callback that ends or
 *    replaces the action stops further processing of the old instance.
 *  - I-frames: while normalised time is inside spec.iframes, `invulnerableUntil` covers the window.
 *    Windows that start at 0 are applied immediately on start so same-step hits are evaded. If the
 *    action is interrupted, the i-frames it granted are revoked.
 */
import { copy, fromAngle } from '../core/math';
import { isStunned } from './status';
import type { ActionInstance, ActionSpec, AnimName, Entity, WorldLike } from './types';

export interface StartActionOptions extends Partial<Pick<ActionInstance, 'aim' | 'aimPoint' | 'targetId' | 'onMarker' | 'onUpdate' | 'onEnd'>> {
  /** Override speed multiplier (otherwise from spec.speedStat on the entity's stats). */
  speed?: number;
  /** Start even if the current action isn't cancelable (e.g. stagger/death reactions). */
  force?: boolean;
  /** Use the dodge cancel window. Defaults to true when spec.anim is 'dodge'. */
  forDodge?: boolean;
}

/** entity.data key holding the invulnerableUntil value granted by the current action's i-frames. */
const IFRAME_KEY = 'actions.iframeUntil';
/** Looping animations are not restarted when set again (controllers may set them every step). */
const LOOPING: ReadonlySet<AnimName> = new Set<AnimName>(['idle', 'run']);
/** Specs whose markers had to be sorted, cached so sorting happens once per spec. */
const sortedSpecs = new WeakMap<ActionSpec, ActionSpec>();

/** Normalised progress 0..1+ of an action instance. */
export function actionProgress(inst: ActionInstance): number {
  return inst.duration > 0 ? inst.t / inst.duration : 1;
}

/** True while the instance is inside its spec's i-frame window. */
export function inActionIframes(inst: ActionInstance | null): boolean {
  if (!inst || !inst.spec.iframes) return false;
  const p = actionProgress(inst);
  return p >= inst.spec.iframes[0] && p < inst.spec.iframes[1];
}

/**
 * True if `e` is alive, not stunned/staggered, and has no action or its action is past cancelAfter
 * (dodgeCancelAfter when `forDodge`). `now` (world.time) makes the stagger check exact; without it,
 * any non-zero poise.staggeredUntil counts (combat resets it to 0 when the stagger ends).
 */
export function canStartAction(e: Entity, forDodge = false, now?: number): boolean {
  if (!e.alive || e.remove) return false;
  if (isStunned(e)) return false;
  if (e.poise && e.poise.staggeredUntil > (now ?? 0)) return false;
  const a = e.action;
  if (!a) return true;
  const window = forDodge ? (a.spec.dodgeCancelAfter ?? a.spec.cancelAfter) : a.spec.cancelAfter;
  return window < 1 && actionProgress(a) >= window;
}

function withSortedMarkers(spec: ActionSpec): ActionSpec {
  const m = spec.markers;
  if (!m || m.length < 2) return spec;
  let sorted = true;
  for (let i = 1; i < m.length; i++) if (m[i].t < m[i - 1].t) { sorted = false; break; }
  if (sorted) return spec;
  let cached = sortedSpecs.get(spec);
  if (!cached) {
    cached = { ...spec, markers: m.slice().sort((a, b) => a.t - b.t) };
    sortedSpecs.set(spec, cached);
  }
  return cached;
}

/** Grant i-frames up to `until`, remembering the value so an interrupt can revoke it. */
function grantIframes(e: Entity, until: number): void {
  if (until > e.invulnerableUntil) e.invulnerableUntil = until;
  e.data[IFRAME_KEY] = until;
}

/** Revoke i-frames granted by an action that ended early (keeps longer grants from other sources). */
function revokeIframes(w: WorldLike, e: Entity): void {
  const granted = e.data[IFRAME_KEY];
  if (typeof granted !== 'number') return;
  if (e.invulnerableUntil === granted && granted > w.time) e.invulnerableUntil = w.time;
  delete e.data[IFRAME_KEY];
}

/** Starts (interrupting any cancelable current action, calling its onEnd(interrupted=true)). Sets vis anim. */
export function startAction(w: WorldLike, e: Entity, spec: ActionSpec, opts: StartActionOptions = {}): ActionInstance | null {
  if (!e.alive || e.remove) return null;
  if (!opts.force && !canStartAction(e, opts.forDodge ?? spec.anim === 'dodge', w.time)) return null;

  const statSpeed = spec.speedStat && e.stats ? e.stats.get(spec.speedStat) : 1;
  const speed = Math.max(0.05, opts.speed ?? statSpeed);
  const duration = Math.max(0, spec.duration / speed);

  // Interrupt whatever is running; an onEnd may itself start an action, so drain (bounded).
  for (let guard = 0; e.action && guard < 4; guard++) interruptAction(w, e);

  const inst: ActionInstance = {
    spec: withSortedMarkers(spec),
    t: 0,
    duration,
    nextMarker: 0,
    aim: opts.aim ? copy(opts.aim) : fromAngle(e.facing),
    aimPoint: opts.aimPoint ? copy(opts.aimPoint) : null,
    targetId: opts.targetId ?? null,
    data: {},
    onMarker: opts.onMarker,
    onUpdate: opts.onUpdate,
    onEnd: opts.onEnd,
  };
  e.action = inst;
  setAnim(w, e, spec.anim, duration);
  if (spec.iframes && spec.iframes[0] <= 0 && spec.iframes[1] > 0) grantIframes(e, w.time + spec.iframes[1] * duration);
  return inst;
}

/** End the current action early (onEnd interrupted=true) and revoke the i-frames it granted. */
export function interruptAction(w: WorldLike, e: Entity): void {
  const inst = e.action;
  if (!inst) return;
  e.action = null;
  revokeIframes(w, e);
  if (e.alive && e.vis.anim === inst.spec.anim) setAnim(w, e, 'idle');
  inst.onEnd?.(w, e, inst, true);
}

/** Advance all entity actions: fire markers in order, apply iframes, end & clear finished actions. */
export function updateActions(w: WorldLike, dt: number): void {
  const ents = w.entities;
  const n = ents.length; // entities spawned by callbacks start next step
  for (let i = 0; i < n; i++) {
    const e = ents[i];
    const inst = e.action;
    if (!inst) continue;
    if (!e.alive || e.remove) { interruptAction(w, e); continue; }
    advance(w, e, inst, dt);
  }
}

function advance(w: WorldLike, e: Entity, inst: ActionInstance, dt: number): void {
  inst.t += dt;
  const spec = inst.spec;
  const dur = inst.duration;

  if (spec.iframes) {
    const s = spec.iframes[0] * dur, end = spec.iframes[1] * dur;
    // Window reached by the end of this step and not finished before it began.
    if (inst.t >= s && inst.t - dt < end) grantIframes(e, w.time + dt - inst.t + end);
  }

  const markers = spec.markers;
  if (markers) {
    while (inst.nextMarker < markers.length && inst.t >= markers[inst.nextMarker].t * dur - 1e-9) {
      const m = markers[inst.nextMarker++];
      inst.onMarker?.(w, e, m.id, inst);
      if (e.action !== inst) return;
    }
  }

  inst.onUpdate?.(w, e, dt, inst);
  if (e.action !== inst) return;

  if (inst.t >= dur - 1e-9) {
    e.action = null;
    delete e.data[IFRAME_KEY];
    inst.onEnd?.(w, e, inst, false);
    if (e.action === null && e.alive) setAnim(w, e, 'idle');
  }
}

/** Set the visual animation (resets animStart). Re-setting a looping anim (idle/run) keeps its phase. */
export function setAnim(w: WorldLike, e: Entity, anim: AnimName, dur?: number): void {
  const vis = e.vis;
  if (vis.anim === anim && LOOPING.has(anim)) {
    if (dur !== undefined) vis.animDur = dur;
    return;
  }
  vis.anim = anim;
  vis.animStart = w.time;
  vis.animDur = dur !== undefined && dur > 0 ? dur : 1;
}
