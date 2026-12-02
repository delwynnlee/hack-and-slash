/**
 * Earthsplitter — direction-aimed guard breaker (range 8, cooldown 9 s, 35 Rage).
 *
 * A 0.60 s rooted slam. At 0.5 a fissure erupts along an 8 u line (half-width 0.9 × area) and runs
 * outward in 4 segments over 0.3 s. Each segment emits an 'impact' fx (style 'fissure', with dir and
 * length) and hits every enemy in it once per cast: ×2.6 weapon damage, stagger 80, ignores frontal
 * guards, knocks targets 5 u/s sideways away from the line and applies Vulnerable (+20 % damage
 * taken, 4 s). Hit-stop (60 ms) and shake (0.55) fire on the first segment that connects.
 *
 * Once erupted, the fissure is a world effect owned by the caster (pooled in
 * `entity.data['revenant.fissures']`): it completes even if the slam is interrupted. The fissure
 * stops at the first wall along its path. A slam interrupted BEFORE the eruption refunds its 35
 * Rage (the cooldown still runs).
 *
 * M2 Inc 3 (SPEC §3.8): ability parameter `length` (`abilityParam(caster, 'earthsplitter', 'length', 8)`; Faultline adds 4)
 * sets the fissure's reach; the refund gives back the recorded payment in its original kind (Rage, or Life under the Sanguine
 * Pact). Without a parameter op or a cost hook every number is the M1 one.
 */
import type { Vec2 } from '../../../core/math';
import { startAction } from '../../actions';
import { queryLine } from '../../combat';
import { sweepTo } from '../../physics';
import { abilityParam } from '../../hitHooks';
import { beginRageSwing, endRageSwing, nextSwingId } from '../../player/runtime';
import type { AbilityContext, AbilityDef, ActionInstance, ActionSpec, DamageSpec, Entity, EntityId, Tag, WorldLike } from '../../types';
import { areaScale, emitSfx, emitStrikeResolved, makeHitSpec, num, pct, strikeOne } from './shared';
import { ABILITY_IDS, EARTHSPLITTER } from './tuning';

const E = EARTHSPLITTER;
const TAGS: Tag[] = ['attack', 'melee', 'aoe', 'slam', 'shockwave', 'rage'];
const FISSURES_KEY = 'revenant.fissures';
/** Clearance radius used to find where the fissure meets a wall. */
const FISSURE_PROBE_RADIUS = 0.2;
/** Shortest fissure (when slamming straight into a wall). */
const MIN_FISSURE_LENGTH = 1;
const VULNERABLE: NonNullable<DamageSpec['statuses']> = [
  { id: 'vulnerable', chance: 1, duration: E.vulnerableDuration, magnitude: E.vulnerableMagnitude },
];

export const EARTHSPLITTER_SPEC: ActionSpec = {
  id: 'revenant.earthsplitter',
  anim: 'slam',
  duration: E.duration,
  speedStat: null,
  moveMult: 0,
  turnRate: 0,
  cancelAfter: E.cancelAfter,
  dodgeCancelAfter: E.cancelAfter,
  markers: [{ t: E.eruptAt, id: 'erupt' }],
};

interface Fissure {
  active: boolean;
  ox: number; oy: number;
  dx: number; dy: number;
  segLen: number;
  halfWidth: number;
  next: number;
  nextAt: number;
  swing: number;
  connected: boolean;
  hit: EntityId[];
  spec: DamageSpec;
}

function fissuresOf(e: Entity): Fissure[] {
  let list = e.data[FISSURES_KEY] as Fissure[] | undefined;
  if (!list) { list = []; e.data[FISSURES_KEY] = list; }
  return list;
}

function acquire(e: Entity): Fissure {
  const list = fissuresOf(e);
  for (const f of list) if (!f.active) return f;
  const f: Fissure = {
    active: false, ox: 0, oy: 0, dx: 1, dy: 0, segLen: 0, halfWidth: 0, next: 0, nextAt: 0, swing: 0, connected: false, hit: [],
    spec: makeHitSpec({
      abilityId: ABILITY_IDS.earthsplitter, tags: TAGS, stagger: E.stagger, knockback: E.sideKnockback, ignoreGuard: true, statuses: VULNERABLE,
    }),
  };
  list.push(f);
  return f;
}

/** Number of fissures of this caster still erupting. */
export function activeFissureCount(e: Entity): number {
  const list = e.data[FISSURES_KEY] as Fissure[] | undefined;
  if (!list) return 0;
  let n = 0;
  for (const f of list) if (f.active) n++;
  return n;
}

const segFrom: Vec2 = { x: 0, y: 0 };
const segDir: Vec2 = { x: 0, y: 0 };
const side: Vec2 = { x: 0, y: 0 };

function resolveSegment(w: WorldLike, e: Entity, f: Fissure, k: number): void {
  segFrom.x = f.ox + f.dx * f.segLen * k;
  segFrom.y = f.oy + f.dy * f.segLen * k;
  segDir.x = f.dx;
  segDir.y = f.dy;
  w.emitFx({
    type: 'impact', pos: { x: segFrom.x, y: segFrom.y }, radius: f.halfWidth, style: 'fissure', dir: Math.atan2(f.dy, f.dx), length: f.segLen,
  });
  const targets = queryLine(w, segFrom, segDir, f.segLen, f.halfWidth, e.team);
  const cx = segFrom.x + f.dx * f.segLen * 0.5, cy = segFrom.y + f.dy * f.segLen * 0.5;
  if (targets.length === 0) {
    emitStrikeResolved(w, e, ABILITY_IDS.earthsplitter, TAGS, cx, cy, 0);
    return;
  }
  let hits = 0;
  const prev = beginRageSwing(e, f.swing);
  try {
    for (const t of targets) {
      if (f.hit.includes(t.id)) continue;
      f.hit.push(t.id);
      // Knock sideways, away from the line (left/right by the sign of the cross product).
      const cross = f.dx * (t.pos.y - f.oy) - f.dy * (t.pos.x - f.ox);
      const s = cross > 0 ? 1 : cross < 0 ? -1 : (t.id % 2 === 0 ? 1 : -1);
      side.x = -f.dy * s;
      side.y = f.dx * s;
      f.spec.hitstopMs = f.connected ? 0 : E.hitstopMs;
      f.spec.shake = f.connected ? 0 : E.shake;
      const r = strikeOne(w, e, t, f.spec, E.coefficient, side);
      if (r && !r.evaded) { f.connected = true; hits++; }
    }
  } finally {
    endRageSwing(e, prev);
  }
  emitStrikeResolved(w, e, ABILITY_IDS.earthsplitter, TAGS, cx, cy, hits);
}

function stepFissure(w: WorldLike, e: Entity, f: Fissure): void {
  while (f.active && f.next < E.segments && w.time >= f.nextAt - 1e-9) {
    const k = f.next;
    f.next += 1;
    f.nextAt += E.spread / E.segments;
    resolveSegment(w, e, f, k);
  }
  if (f.next >= E.segments) f.active = false;
}

/** Erupt a fissure from the caster along unit (dx, dy); the first segment resolves immediately. */
export function startFissure(w: WorldLike, e: Entity, dx: number, dy: number, paidWithLife = false, martyrdomBonus?: number): void {
  const l = Math.hypot(dx, dy);
  const ux = l > 1e-9 ? dx / l : Math.cos(e.facing), uy = l > 1e-9 ? dy / l : Math.sin(e.facing);
  // M2 Inc 3: the fissure's length is an ability parameter (Faultline: + 4 u); exactly E.length without one.
  const reach = abilityParam(e, ABILITY_IDS.earthsplitter, 'length', E.length);
  const end = sweepTo(w, e.pos, { x: e.pos.x + ux * reach, y: e.pos.y + uy * reach }, FISSURE_PROBE_RADIUS);
  const length = Math.max(MIN_FISSURE_LENGTH, Math.hypot(end.x - e.pos.x, end.y - e.pos.y));
  const f = acquire(e);
  f.spec.paidWithLife = paidWithLife;
  f.spec.martyrdomBonus = martyrdomBonus;
  f.active = true;
  f.ox = e.pos.x; f.oy = e.pos.y;
  f.dx = ux; f.dy = uy;
  f.segLen = length / E.segments;
  f.halfWidth = E.halfWidth * areaScale(e);
  f.next = 0;
  f.nextAt = w.time;
  f.swing = nextSwingId(e);
  f.connected = false;
  f.hit.length = 0;
  emitSfx(w, e, 'slam');
  emitSfx(w, e, 'fissure');
  w.events.emit('fissureOpened', {
    source: e, from: { x: f.ox, y: f.oy }, dir: { x: ux, y: uy }, length, width: 2 * f.halfWidth,
  });
  stepFissure(w, e, f);
}

/** Advance this caster's erupting fissures (called every step by the player controller). */
export function updateFissures(w: WorldLike, e: Entity): void {
  const list = e.data[FISSURES_KEY] as Fissure[] | undefined;
  if (!list) return;
  for (let i = 0; i < list.length; i++) if (list[i].active) stepFissure(w, e, list[i]);
}

function onMarker(w: WorldLike, self: Entity, id: string, inst: ActionInstance): void {
  if (id !== 'erupt') return;
  inst.data.erupted = 1;
  startFissure(w, self, inst.aim.x, inst.aim.y, inst.paidCost?.kind === 'life', inst.martyrdomBonus);
}

/**
 * A slam broken before the fissure erupts (stagger, stun, death) refunds its Rage cost; the
 * cooldown keeps running (a refunded cast is not free to spam). The refund is restored directly —
 * it is not a 'resourceGained' (no gain procs, no resourceGen scaling).
 */
function onEnd(_w: WorldLike, self: Entity, inst: ActionInstance, interrupted: boolean): void {
  if (!interrupted || inst.data.erupted === 1 || !self.alive) return;
  // M2 Inc 3: refund what was paid, in the kind it was paid in (the Sanguine Pact's cost hook pays Life).
  const paid = inst.paidCost;
  if (!paid) return;
  const r = self.resource;
  if (paid.kind === 'rage') {
    if (r && r.kind === 'rage') r.current = Math.min(r.max, r.current + paid.amount);
  } else if (paid.kind === 'life' && self.health && paid.amount > 0) {
    self.health.hp = Math.min(self.health.max, self.health.hp + paid.amount);
  }
}

function activate(w: WorldLike, caster: Entity, ctx: AbilityContext): boolean {
  const l = Math.hypot(ctx.aimDir.x, ctx.aimDir.y);
  const aim = l > 1e-9 ? { x: ctx.aimDir.x / l, y: ctx.aimDir.y / l } : { x: Math.cos(caster.facing), y: Math.sin(caster.facing) };
  const inst = startAction(w, caster, EARTHSPLITTER_SPEC, { aim, targetId: ctx.targetId, onMarker, onEnd });
  if (!inst) return false;
  caster.facing = Math.atan2(aim.y, aim.x);
  emitSfx(w, caster, 'swing_heavy');
  return true;
}

export const EARTHSPLITTER_DEF: AbilityDef = {
  id: ABILITY_IDS.earthsplitter,
  name: 'Earthsplitter',
  classId: 'revenant',
  description:
    `Costs ${E.cost} Rage. Slam the ground to tear open a fissure ${num(E.length)} m long that deals ${pct(E.coefficient)} weapon damage `
    + `with ${E.stagger} stagger, ignores shields and guards, throws enemies aside and makes them Vulnerable `
    + `(+${pct(E.vulnerableMagnitude)} damage taken) for ${num(E.vulnerableDuration)} s. Cooldown ${num(E.cooldown)} s.`,
  icon: 'earthsplitter',
  slot: 'active',
  aim: 'direction',
  range: E.range,
  cooldown: E.cooldown,
  cost: E.cost,
  costKind: 'rage',
  tags: TAGS,
  activate,
};
