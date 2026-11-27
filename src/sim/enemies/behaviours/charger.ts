/**
 * Charger (Gorehound) state machine.
 *
 *   circle — orbit the player at 5–7 u (orbit side flips now and then or on wall contact).
 *   charge — with a melee token and a clear lane to the player: heavy 0.8 s wind-up with a line
 *            telegraph showing exactly how far the run will go (up to 9 u, shortened by walls), then
 *            a 14 u/s dash along the locked line with 'enemy_charge' sfx and a 'trail'. The first
 *            hostile the hound's body sweeps through takes 18 damage + knockback 9 and the dash
 *            ends (a dodging player is passed through). Slamming into a wall or pillar stuns the
 *            hound for 1.5 s ('impact' dust).
 *   bite   — when the player is in melee range: 0.45 s wind-up, small cone, 6 damage.
 */
import type { ChargerTuning } from '../../../content/enemies';
import { bodyInCone, bodyInLine, dealDamage, queryCone, queryLine } from '../../combat';
import { sweepTo, WALL_CONTACT_KEY } from '../../physics';
import { applyStatus } from '../../status';
import { setAnim } from '../../actions';
import type { ActionInstance, DamageSpec, Entity, EnemyDef, WorldLike } from '../../types';
import { endStrikePhase, startEnemyAttack } from '../attack';
import {
  cachedSpec, clearShot, distance, facePoint, facingError, meleeSpec, moveToward, phaseTime, ready, setCooldown,
  setState, stop, strikeDodgeGhost, tuningOf, windupTime,
} from '../kit';
import { heavyAvailable, tryAcquireHeavy, tryAcquireToken } from '../tokens';

export const CHARGE_ID = 'gorehound.charge';
export const BITE_ID = 'gorehound.bite';
const ORBIT_KEY = 'orbit';
const ORBIT_FLIP_KEY = 'orbitFlipAt';
const CHARGE_ARC = 0.25;
const BITE_ARC = 0.6;
/** A dash step that achieves less than this fraction of its intended travel while touching a wall is an impact. */
const IMPACT_PROGRESS = 0.6;

function chargeSpec(def: EnemyDef, t: ChargerTuning): DamageSpec {
  return cachedSpec(`${def.id}.charge`, () => meleeSpec(t.chargeDamage, t.chargeStagger, t.chargeKnockback, CHARGE_ID, {
    hitstopMs: t.chargeHitstopMs, shake: t.chargeShake,
  }));
}

/** Wall/pillar impact: stun, dust, sound. The stun interrupts the charge action. */
function slam(w: WorldLike, e: Entity, t: ChargerTuning): void {
  const pos = { x: e.pos.x + Math.cos(e.facing) * e.radius, y: e.pos.y + Math.sin(e.facing) * e.radius };
  w.emitFx({ type: 'impact', pos, radius: 0.9, style: 'dust', dir: e.facing });
  w.emitFx({ type: 'sfx', id: 'slam', pos, volume: 0.7 });
  w.emitFx({ type: 'text', pos: { x: e.pos.x, y: e.pos.y }, text: 'Stunned', kind: 'status', entityId: e.id });
  stop(e);
  applyStatus(w, e, null, 'stun', t.wallStun, 0);
  setAnim(w, e, 'stagger', t.wallStun);
}

function startCharge(w: WorldLike, e: Entity, def: EnemyDef, t: ChargerTuning, target: Entity): boolean {
  // Heavy: also needs the single heavy slot (tokens.ts).
  if (!heavyAvailable(w, e) || !tryAcquireToken(w, e, 'melee') || !tryAcquireHeavy(w, e)) return false;
  const windup = windupTime(e, t.chargeWindup, true);
  const dash = t.chargeDistance / t.chargeSpeed;
  const recovery = phaseTime(e, t.chargeRecovery);
  const spec = chargeSpec(def, t);
  const angle = Math.atan2(target.pos.y - e.pos.y, target.pos.x - e.pos.x);
  const ux = Math.cos(angle), uy = Math.sin(angle);
  e.facing = angle;
  // The telegraph shows the real run: up to 9 u, cut short where the hound would hit a wall/pillar.
  const end = sweepTo(w, e.pos, { x: e.pos.x + ux * t.chargeDistance, y: e.pos.y + uy * t.chargeDistance }, e.radius);
  const lane = Math.max(0.5, Math.hypot(end.x - e.pos.x, end.y - e.pos.y) + e.radius);
  const dir = { x: ux, y: uy };
  const from = { x: 0, y: 0 };
  /** Bodies already met by this charge (a dodging player is passed through once, not re-tested). */
  const met: number[] = [];
  /** The lane already swept the roll's start point (Riposte reported; the real body stays hittable). */
  let ghostMet = false;
  let trailOn = false;

  const finishDash = (w: WorldLike, self: Entity): void => {
    if (trailOn) { w.emitFx({ type: 'trail', entityId: self.id, style: 'charge', on: false }); trailOn = false; }
    stop(self);
  };

  const inst = startEnemyAttack(w, e, {
    id: CHARGE_ID, windup, strike: dash, recovery, windupAnim: 'windup', strikeAnim: 'charge', recoverAnim: 'recover',
    moveMult: 1, tags: spec.tags, targetId: target.id, strikeSfx: 'enemy_charge',
    telegraphs: [{
      ownerId: e.id, shape: 'line', pos: { x: e.pos.x, y: e.pos.y }, dir: angle, radius: lane, length: lane,
      width: 2 * (e.radius + 0.1), duration: windup, team: e.team, danger: 'heavy',
    }],
    onWindup: (_w, self) => stop(self),
    onStrike: (w, self, inst) => {
      self.facing = angle;
      inst.data.px = self.pos.x;
      inst.data.py = self.pos.y;
      inst.data.dashFrom = w.time;
      inst.data.traveled = 0;
      w.emitFx({ type: 'trail', entityId: self.id, style: 'charge', on: true });
      trailOn = true;
    },
    onActive: (w, self, inst: ActionInstance, dt) => {
      const px = inst.data.px, py = inst.data.py;
      const stepLen = Math.hypot(self.pos.x - px, self.pos.y - py);
      inst.data.traveled += stepLen;
      // Physics recorded a wall/prop contact during the last dash step: did it actually stop us?
      const contactAt = (self.data[WALL_CONTACT_KEY] as number | undefined) ?? -Infinity;
      const expected = t.chargeSpeed * dt;
      if (inst.data.moving === 1 && contactAt >= inst.data.dashFrom && stepLen < expected * IMPACT_PROGRESS) {
        finishDash(w, self);
        slam(w, self, t);
        return;
      }
      // Anything hostile swept by the body since the last step takes the hit and the dash ends;
      // a target inside dodge i-frames is passed through.
      from.x = px; from.y = py;
      let connected = false;
      const swept = queryLine(w, from, dir, stepLen, self.radius + 0.15, self.team);
      for (const h of swept) {
        if (met.includes(h.id)) continue;
        met.push(h.id);
        const r = dealDamage(w, self, h, spec, dir);
        if (r && !r.evaded) connected = true;
      }
      // Rolled out of the lane through the i-frames: the body passes the roll's start point (Riposte).
      // Tracked apart from `met`, so a roll straight down the lane still meets the hound after the
      // i-frames end.
      const pl = w.player();
      if (!connected && !ghostMet && pl && !met.includes(pl.id)) {
        ghostMet = strikeDodgeGhost(w, self, swept, spec, (p, r) => bodyInLine(from, dir, stepLen, self.radius + 0.15, p, r), dir);
      }
      if (connected) {
        finishDash(w, self);
        endStrikePhase(inst, inst.t - dt);
        return;
      }
      if (inst.data.traveled >= t.chargeDistance - 1e-3) {
        finishDash(w, self);
        endStrikePhase(inst, inst.t - dt);
        return;
      }
      inst.data.px = self.pos.x;
      inst.data.py = self.pos.y;
      inst.data.moving = 1;
      const left = t.chargeDistance - inst.data.traveled;
      const speed = Math.min(t.chargeSpeed, left / dt);
      self.vel.x = ux * speed;
      self.vel.y = uy * speed;
    },
    onFinish: (w, self) => finishDash(w, self),
  });
  if (!inst) return false;
  inst.data.moving = 0;
  setCooldown(w, e, 'charge', windup + dash + recovery + t.chargeCooldown * w.rng.range(0.85, 1.2));
  setCooldown(w, e, 'bite', windup + dash + recovery + 0.4);
  setState(e, 'charge');
  return true;
}

function startBite(w: WorldLike, e: Entity, def: EnemyDef, t: ChargerTuning, target: Entity): boolean {
  if (!tryAcquireToken(w, e, 'melee')) return false;
  const windup = windupTime(e, t.biteWindup, false);
  const strike = phaseTime(e, t.biteStrike), recovery = phaseTime(e, t.biteRecovery);
  const spec = cachedSpec(`${def.id}.bite`, () => meleeSpec(t.biteDamage, t.biteStagger, t.biteKnockback, BITE_ID));
  const inst = startEnemyAttack(w, e, {
    id: BITE_ID, windup, strike, recovery, windupAnim: 'windup', strikeAnim: 'attack1',
    tags: spec.tags, targetId: target.id,
    telegraphs: [{
      ownerId: e.id, shape: 'cone', pos: { x: e.pos.x, y: e.pos.y }, dir: e.facing, radius: t.biteRange,
      halfAngle: t.biteHalfAngle, duration: windup, team: e.team, danger: 'normal',
    }],
    onStrike: (w, self) => {
      self.push.x += Math.cos(self.facing) * 2.5;
      self.push.y += Math.sin(self.facing) * 2.5;
      w.emitFx({ type: 'swing', ownerId: self.id, pos: { x: self.pos.x, y: self.pos.y }, facing: self.facing, halfAngle: t.biteHalfAngle, radius: t.biteRange, style: 'thrust' });
      const hits = queryCone(w, self.pos, self.facing, t.biteRange, t.biteHalfAngle, self.team);
      for (const h of hits) dealDamage(w, self, h, spec);
      strikeDodgeGhost(w, self, hits, spec, (p, r) => bodyInCone(self.pos, self.facing, t.biteRange, t.biteHalfAngle, p, r));
    },
  });
  if (!inst) return false;
  setCooldown(w, e, 'bite', windup + strike + recovery + t.biteCooldown);
  setState(e, 'bite');
  return true;
}

/** First-tick setup: random orbit side; first charge 1.5–3 s after appearing. */
export function initCharger(w: WorldLike, e: Entity): void {
  const m = e.ai!.mem;
  m[ORBIT_KEY] = w.rng.chance(0.5) ? 1 : -1;
  m[ORBIT_FLIP_KEY] = w.time + w.rng.range(3, 6);
  setCooldown(w, e, 'charge', w.rng.range(1.5, 3));
  setCooldown(w, e, 'bite', 0.5);
}

/** One AI step for a charger that is free to act. */
export function tickCharger(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  const t = tuningOf<ChargerTuning>(def);
  const m = e.ai!.mem;
  if (!target) { stop(e); setState(e, 'idle'); return; }

  const d = distance(e.pos, target.pos);
  const biteReach = t.biteRange + target.radius * 0.5;

  // ── bite when the player is on top of us ──
  if (d <= biteReach + 0.8) {
    facePoint(e, target.pos, t.turnRate, dt);
    if (d <= biteReach && ready(w, e, 'bite') && facingError(e, target.pos) <= BITE_ARC && startBite(w, e, def, t, target)) {
      stop(e);
      return;
    }
  }

  // ── charge ──
  if (ready(w, e, 'charge') && d >= t.chargeMinRange && d <= t.chargeDistance) {
    facePoint(e, target.pos, t.turnRate, dt);
    if (facingError(e, target.pos) <= CHARGE_ARC && clearShot(w, e.pos, target.pos, e.radius * 0.5) && startCharge(w, e, def, t, target)) {
      stop(e);
      return;
    }
  }

  // ── circle at 5–7 u ──
  if (d <= biteReach + 0.8 && ready(w, e, 'bite')) {
    setState(e, 'close');
    moveToward(w, e, target.pos.x, target.pos.y, 1, 0, dt, biteReach * 0.8);
    return;
  }
  setState(e, 'circle');
  const lastWall = (e.data[WALL_CONTACT_KEY] as number | undefined) ?? -Infinity;
  if (w.time >= (m[ORBIT_FLIP_KEY] ?? 0) || (w.time - lastWall < dt * 1.5 && e.ai!.stateT > 0.5)) {
    m[ORBIT_KEY] = -(m[ORBIT_KEY] || 1);
    m[ORBIT_FLIP_KEY] = w.time + w.rng.range(3, 6);
    e.ai!.stateT = 0;
  }
  const side = m[ORBIT_KEY] || 1;
  // Too close: open the gap to the far edge of the band. Too far: close in to its middle.
  const r = d < t.circleMin ? t.circleMax : d > t.circleMax ? (t.circleMin + t.circleMax) / 2 : d;
  const a = Math.atan2(e.pos.y - target.pos.y, e.pos.x - target.pos.x) + side * 0.7;
  moveToward(w, e, target.pos.x + Math.cos(a) * r, target.pos.y + Math.sin(a) * r, 1, t.turnRate, dt, 0.2);
}
