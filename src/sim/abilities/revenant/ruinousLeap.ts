/**
 * Ruinous Leap — location-aimed leap (range 7, cooldown 7 s, no cost).
 *
 *  - Landing spot: explicit aim point (clamped to range), else onto the current target stopping
 *    0.8 u short, else 5 u along the facing. The flight path is planned with sweepTo, so the leap
 *    lands short of walls instead of inside them.
 *  - 0.70 s action. During flight (0 → 0.65) the Revenant is invulnerable and `entity.z` follows a
 *    parabolic arc (peak 1.8) for the renderer; a 'leap' trail runs from launch to landing.
 *  - Landing at 0.65: circle r 2.6 (× area), ×2.2 weapon damage, stagger 60, knockback 8 outward,
 *    hit-stop 80 ms, shake 0.5, 'impact' fx style 'leap'. +20 Rage if anything was hit.
 */
import type { Vec2 } from '../../../core/math';
import { actionProgress, startAction } from '../../actions';
import { gainResource, queryCircle } from '../../combat';
import { advancePlannedMove, planMove } from '../../player/motion';
import { nextSwingId } from '../../player/runtime';
import type { AbilityContext, AbilityDef, ActionInstance, ActionSpec, Entity, Tag, WorldLike } from '../../types';
import { areaScale, emitSfx, emitStrikeResolved, makeHitSpec, num, pct, strikeAll } from './shared';
import { ABILITY_IDS, RUINOUS_LEAP } from './tuning';

const L = RUINOUS_LEAP;
const TAGS: Tag[] = ['attack', 'melee', 'aoe', 'slam', 'movement'];

export const LEAP_SPEC: ActionSpec = {
  id: 'revenant.leap',
  anim: 'leap',
  duration: L.duration,
  speedStat: null,
  moveMult: 0,
  turnRate: 0,
  cancelAfter: L.cancelAfter,
  dodgeCancelAfter: L.dodgeCancelAfter,
  iframes: [0, L.landAt],
  markers: [{ t: L.landAt, id: 'land' }],
};

/** Height of the leap arc at flight fraction f (0..1). */
export function leapHeight(f: number): number {
  const k = f < 0 ? 0 : f > 1 ? 1 : f;
  return 4 * L.arcHeight * k * (1 - k);
}

/** Where the leap wants to land (before wall clamping). */
export function desiredLanding(w: WorldLike, caster: Entity, ctx: AbilityContext): Vec2 {
  const px = caster.pos.x, py = caster.pos.y;
  if (ctx.explicitAim) {
    const dx = ctx.aimPoint.x - px, dy = ctx.aimPoint.y - py;
    const d = Math.hypot(dx, dy);
    const k = d > L.range ? L.range / d : 1;
    return { x: px + dx * k, y: py + dy * k };
  }
  const t = w.get(ctx.targetId);
  if (t && t.alive && !t.remove) {
    const dx = t.pos.x - px, dy = t.pos.y - py;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) return { x: px, y: py };
    const travel = Math.min(L.range, Math.max(0, d - L.tapStopShort));
    return { x: px + (dx / d) * travel, y: py + (dy / d) * travel };
  }
  return { x: px + Math.cos(caster.facing) * L.tapForward, y: py + Math.sin(caster.facing) * L.tapForward };
}

const center: Vec2 = { x: 0, y: 0 };

function land(w: WorldLike, self: Entity, inst: ActionInstance): void {
  advancePlannedMove(w, self, inst.data, 1);
  self.z = 0;
  inst.data.landed = 1;
  center.x = self.pos.x;
  center.y = self.pos.y;
  const r = L.radius * areaScale(self);
  w.emitFx({ type: 'trail', entityId: self.id, style: 'leap', on: false });
  w.emitFx({ type: 'impact', pos: { x: center.x, y: center.y }, radius: r, style: 'leap' });
  emitSfx(w, self, 'leap_land');
  const spec = makeHitSpec({
    abilityId: ABILITY_IDS.ruinousLeap, tags: TAGS, stagger: L.stagger, knockback: L.knockback, hitstopMs: L.hitstopMs, shake: L.shake,
  });
  spec.martyrdomBonus = inst.martyrdomBonus;
  const targets = queryCircle(w, center, r, self.team);
  const landed = strikeAll(w, self, targets, spec, L.coefficient, nextSwingId(self), center, self.facing);
  if (landed > 0 && self.alive) gainResource(w, self, L.rageOnHit);
  emitStrikeResolved(w, self, ABILITY_IDS.ruinousLeap, TAGS, center.x, center.y, landed);
}

function onMarker(w: WorldLike, self: Entity, id: string, inst: ActionInstance): void {
  if (id === 'land') land(w, self, inst);
}

function onUpdate(w: WorldLike, self: Entity, _dt: number, inst: ActionInstance): void {
  if (inst.data.landed === 1) return;
  const f = Math.min(1, actionProgress(inst) / L.landAt);
  advancePlannedMove(w, self, inst.data, f);
  self.z = leapHeight(f);
}

function onEnd(w: WorldLike, self: Entity, inst: ActionInstance): void {
  self.z = 0;
  if (inst.data.landed !== 1) w.emitFx({ type: 'trail', entityId: self.id, style: 'leap', on: false });
}

function activate(w: WorldLike, caster: Entity, ctx: AbilityContext): boolean {
  const desired = desiredLanding(w, caster, ctx);
  const inst = startAction(w, caster, LEAP_SPEC, { aim: ctx.aimDir, targetId: ctx.targetId, onMarker, onUpdate, onEnd });
  if (!inst) return false;
  const dest = planMove(w, caster, desired, inst.data);
  inst.aimPoint = dest;
  const dx = dest.x - caster.pos.x, dy = dest.y - caster.pos.y;
  if (dx * dx + dy * dy > 1e-4) caster.facing = Math.atan2(dy, dx);
  emitSfx(w, caster, 'leap_launch');
  w.emitFx({ type: 'trail', entityId: caster.id, style: 'leap', on: true });
  return true;
}

export const RUINOUS_LEAP_DEF: AbilityDef = {
  id: ABILITY_IDS.ruinousLeap,
  name: 'Ruinous Leap',
  classId: 'revenant',
  description:
    `Leap up to ${num(L.range)} m, invulnerable in flight, and crash down for ${pct(L.coefficient)} weapon damage `
    + `in a ${num(L.radius)} m radius with ${L.stagger} stagger, knocking enemies back. Generates ${L.rageOnHit} Rage if it hits. `
    + `Tap to leap at your target (or ${num(L.tapForward)} m forward). Cooldown ${num(L.cooldown)} s.`,
  icon: 'ruinous_leap',
  slot: 'active',
  aim: 'location',
  range: L.range,
  cooldown: L.cooldown,
  cost: 0,
  costKind: 'none',
  tags: TAGS,
  activate,
};
