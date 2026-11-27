/**
 * Swarmer (Husk) state machine.
 *
 *   approach — shamble toward the player (individual speed ±15 %, a slight side-to-side sway).
 *   surround — claim a ring slot around the player: 8 inner slots (r 1.45) then 12 outer waiting
 *              slots (r 2.7). Slots are sticky, re-evaluated every ~0.7 s, never shared and never
 *              inside walls or props, so a crowd encircles the player instead of stacking.
 *   claw     — from an inner slot, with a free melee attack token: 0.55 s wind-up with a cone
 *              telegraph (r 1.4), then a short lunge; 12 damage; 1.6 s cooldown.
 * Husks without a token hold their slot and wait (attack tokens cap simultaneous melee at 3).
 */
import type { Vec2 } from '../../../core/math';
import type { SwarmerTuning } from '../../../content/enemies';
import { bodyInCone, dealDamage, queryCone } from '../../combat';
import { circleBlocked } from '../../physics';
import type { Entity, EnemyDef, WorldLike } from '../../types';
import { startEnemyAttack } from '../attack';
import {
  cachedSpec, defOf, distance, facePoint, facingError, isFlinching, meleeSpec, moveToward, phaseTime, ready,
  setCooldown, setState, stop, strikeDodgeGhost, tuningOf, windupTime,
} from '../kit';
import { tryAcquireToken } from '../tokens';

export const CLAW_ID = 'husk.claw';
export const INNER_SLOTS = 8;
export const OUTER_SLOTS = 12;
const TOTAL_SLOTS = INNER_SLOTS + OUTER_SLOTS;
/** Extra cost (squared units) of an outer slot: any free inner slot wins, so the pack encircles. */
const OUTER_PENALTY = 1000;
/** Slots more than this far around the ring are approached via waypoints on the ring (no cutting through the player). */
const ORBIT_STEP = Math.PI / 3;
const SLOT_KEY = 'slot';
const SLOT_AT_KEY = 'slotAt';
/** Beyond this distance a husk heads straight for the player instead of its slot. */
const DIRECT_CHASE_RANGE = 6;
/** Within this distance a husk keeps facing the player while shuffling into its slot. */
const FACE_TARGET_RANGE = 3;
/** Max facing error (rad) to begin a claw. */
const CLAW_ARC = 0.5;
/**
 * Arrival tolerance at a ring slot. Must keep ringRadius + SLOT_ARRIVE inside the claw reach
 * (engageRange): with a looser tolerance a husk could settle just outside reach and never attack.
 */
const SLOT_ARRIVE = 0.06;

const slotScratch: Vec2 = { x: 0, y: 0 };
const claimed = new Uint8Array(TOTAL_SLOTS);

/** World position of ring slot `slot` around `center` (written into `out`). */
export function slotPosition(center: Vec2, slot: number, t: SwarmerTuning, out: Vec2): Vec2 {
  let a: number, r: number;
  if (slot < INNER_SLOTS) { a = (slot / INNER_SLOTS) * Math.PI * 2; r = t.ringRadius; }
  else { a = ((slot - INNER_SLOTS + 0.5) / OUTER_SLOTS) * Math.PI * 2; r = t.outerRingRadius; }
  out.x = center.x + Math.cos(a) * r;
  out.y = center.y + Math.sin(a) * r;
  return out;
}

/** Pick the nearest free, unobstructed slot (inner slots preferred). -1 if none. */
function chooseSlot(w: WorldLike, e: Entity, target: Entity, t: SwarmerTuning): number {
  claimed.fill(0);
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const o = ents[i];
    if (o === e || !o.ai || !o.alive || o.remove) continue;
    const s = o.ai.mem[SLOT_KEY];
    if (s === undefined || s < 0 || s >= TOTAL_SLOTS) continue;
    if (defOf(o)?.behaviour === 'swarmer') claimed[s] = 1;
  }
  let best = -1, bestCost = Infinity;
  for (let s = 0; s < TOTAL_SLOTS; s++) {
    if (claimed[s]) continue;
    slotPosition(target.pos, s, t, slotScratch);
    if (circleBlocked(w, slotScratch.x, slotScratch.y, e.radius)) continue;
    const dx = slotScratch.x - e.pos.x, dy = slotScratch.y - e.pos.y;
    const cost = dx * dx + dy * dy + (s >= INNER_SLOTS ? OUTER_PENALTY : 0);
    if (cost < bestCost) { bestCost = cost; best = s; }
  }
  return best;
}

/** True if another living swarmer with a lower id claims the same slot (ties go to the older husk). */
function slotContested(w: WorldLike, e: Entity, slot: number): boolean {
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const o = ents[i];
    if (o === e || !o.ai || !o.alive || o.remove || o.id > e.id) continue;
    if (o.ai.mem[SLOT_KEY] === slot && defOf(o)?.behaviour === 'swarmer') return true;
  }
  return false;
}

function startClaw(w: WorldLike, e: Entity, def: EnemyDef, t: SwarmerTuning, target: Entity): boolean {
  if (!tryAcquireToken(w, e, 'melee')) return false;
  const windup = windupTime(e, t.clawWindup, false);
  const strike = phaseTime(e, t.clawStrike), recovery = phaseTime(e, t.clawRecovery);
  const spec = cachedSpec(`${def.id}.claw`, () => meleeSpec(t.clawDamage, t.clawStagger, t.clawKnockback, CLAW_ID));
  const inst = startEnemyAttack(w, e, {
    id: CLAW_ID, windup, strike, recovery, windupAnim: 'windup', strikeAnim: 'attack1',
    tags: spec.tags, targetId: target.id,
    telegraphs: [{
      ownerId: e.id, shape: 'cone', pos: { x: e.pos.x, y: e.pos.y }, dir: e.facing, radius: t.clawRange,
      halfAngle: t.clawHalfAngle, duration: windup, team: e.team, danger: 'normal',
    }],
    onStrike: (w, self) => {
      const fx = Math.cos(self.facing), fy = Math.sin(self.facing);
      self.push.x += fx * t.clawLunge;
      self.push.y += fy * t.clawLunge;
      // Claw rakes from the husk's right to its left (rig attack1: hand azimuth decreasing) → sweepDir -1.
      w.emitFx({ type: 'swing', ownerId: self.id, pos: { x: self.pos.x, y: self.pos.y }, facing: self.facing, halfAngle: t.clawHalfAngle, radius: t.clawRange, style: 'sweep', sweepDir: -1 });
      const hits = queryCone(w, self.pos, self.facing, t.clawRange, t.clawHalfAngle, self.team);
      for (const h of hits) dealDamage(w, self, h, spec);
      strikeDodgeGhost(w, self, hits, spec, (p, r) => bodyInCone(self.pos, self.facing, t.clawRange, t.clawHalfAngle, p, r));
    },
  });
  if (!inst) return false;
  setCooldown(w, e, 'claw', windup + strike + recovery + t.clawCooldown);
  setState(e, 'claw');
  return true;
}

/** First-tick setup: stagger the first claw so a freshly spawned pack does not strike in unison. */
export function initSwarmer(w: WorldLike, e: Entity): void {
  e.ai!.mem[SLOT_KEY] = -1;
  setCooldown(w, e, 'claw', w.rng.range(0.3, 1.0));
}

/** One AI step for a swarmer that is free to act. */
export function tickSwarmer(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  const t = tuningOf<SwarmerTuning>(def);
  const ai = e.ai!;
  const m = ai.mem;
  if (!target) { stop(e); setState(e, 'idle'); m[SLOT_KEY] = -1; return; }

  const d = distance(e.pos, target.pos);
  if (d <= DIRECT_CHASE_RANGE + 2 && (w.time >= (m[SLOT_AT_KEY] ?? 0) || m[SLOT_KEY] < 0)) {
    const current = m[SLOT_KEY] ?? -1;
    let keep = current >= 0 && !slotContested(w, e, current);
    if (keep) {
      slotPosition(target.pos, current, t, slotScratch);
      keep = !circleBlocked(w, slotScratch.x, slotScratch.y, e.radius);
    }
    if (!keep || current >= INNER_SLOTS) m[SLOT_KEY] = chooseSlot(w, e, target, t);
    m[SLOT_AT_KEY] = w.time + w.rng.range(0.55, 0.85);
  }
  const slot = m[SLOT_KEY] ?? -1;

  // ── attack ──
  const reach = t.engageRange + Math.max(0, target.radius - 0.4);
  if (slot >= 0 && slot < INNER_SLOTS && d <= reach && ready(w, e, 'claw') && facingError(e, target.pos) <= CLAW_ARC) {
    if (startClaw(w, e, def, t, target)) { stop(e); return; }
  }

  // ── move ──
  if (d > DIRECT_CHASE_RANGE || slot < 0) {
    setState(e, 'approach');
    moveToward(w, e, target.pos.x, target.pos.y, 1, t.turnRate, dt, reach * 0.8);
  } else {
    setState(e, slot < INNER_SLOTS ? 'surround' : 'wait');
    slotPosition(target.pos, slot, t, slotScratch);
    // Far side of the ring: walk around the player in steps instead of through them.
    const here = Math.atan2(e.pos.y - target.pos.y, e.pos.x - target.pos.x);
    const there = Math.atan2(slotScratch.y - target.pos.y, slotScratch.x - target.pos.x);
    let delta = there - here;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    if (Math.abs(delta) > ORBIT_STEP * 1.2) {
      const a = here + Math.sign(delta) * ORBIT_STEP;
      const r = Math.max(t.ringRadius + 0.3, Math.min(d, t.outerRingRadius));
      slotScratch.x = target.pos.x + Math.cos(a) * r;
      slotScratch.y = target.pos.y + Math.sin(a) * r;
    }
    moveToward(w, e, slotScratch.x, slotScratch.y, 1, d > FACE_TARGET_RANGE ? t.turnRate : 0, dt, SLOT_ARRIVE);
  }
  if (d <= FACE_TARGET_RANGE) facePoint(e, target.pos, t.turnRate, dt);

  // Shamble: sway perpendicular to the walk; stutter while flinching.
  const vl = Math.hypot(e.vel.x, e.vel.y);
  if (vl > 0.05) {
    const sway = Math.sin(w.time * 2.7 + e.id * 1.3) * 0.22;
    const px = -e.vel.y / vl, py = e.vel.x / vl;
    e.vel.x += px * sway * vl;
    e.vel.y += py * sway * vl;
  }
  if (isFlinching(w, e)) { e.vel.x *= 0.35; e.vel.y *= 0.35; }
}
