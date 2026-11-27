/**
 * Guardian (Grave Knight) state machine.
 *
 *   advance  — turns toward the player at only 2.2 rad/s (so flanking works) and walks mostly along
 *              its facing, holding ~1.5 u; frontal guard up (70°, −80 %).
 *   bash     — 0.5 s wind-up, cone r 1.8 telegraph, 14 damage + knockback; short recovery.
 *   cleave   — heavy 1.0 s wind-up, line 3 × 1.2 telegraph, 26 damage, then 0.9 s recovery.
 *   guard    — down while winding up, striking or recovering, while staggered, and for 2 s after a
 *              stagger begins (`onGuardianStaggered`, called from the world 'staggered' hook).
 *
 * Attacks only start when the player is inside a narrow arc in front of the knight and a melee
 * attack token is free; the knight never turns during a wind-up, so side-stepping the telegraph
 * is always possible. Shield riposte: for `riposteWindow` seconds after a blow lands on the raised
 * guard, a ready bash starts at once against an attacker anywhere inside the bash cone.
 */
import { fromAngle } from '../../../core/math';
import type { GuardianTuning } from '../../../content/enemies';
import { bodyInCone, bodyInLine, queryCone, queryLine, dealDamage } from '../../combat';
import type { Entity, EnemyDef, WorldLike } from '../../types';
import { startEnemyAttack, WINDUP_END_KEY } from '../attack';
import {
  cachedSpec, distance, facePoint, facingError, isDisabled, meleeSpec, moveToward, phaseTime, ready, setCooldown,
  setState, stop, strikeDodgeGhost, tuningOf, windupTime,
} from '../kit';
import { heavyAvailable, tryAcquireHeavy, tryAcquireToken } from '../tokens';

export const BASH_ID = 'grave_knight.bash';
export const CLEAVE_ID = 'grave_knight.cleave';
const GUARD_DOWN_KEY = 'guardDownUntil';
/** Beyond this distance the knight faces its path instead of the player (walking around pillars). */
const FACE_TARGET_RANGE = 4;

/** Keep `guard.active` in sync with the knight's state. Runs every AI step, even while disabled. */
export function updateGuard(w: WorldLike, e: Entity): void {
  const g = e.guard;
  if (!g) return;
  const downUntil = e.ai?.mem[GUARD_DOWN_KEY] ?? -Infinity;
  const attackAction = !!e.action && e.action.data[WINDUP_END_KEY] !== undefined;
  g.active = e.alive && !isDisabled(w, e) && !attackAction && !(downUntil > w.time);
}

/** ai.mem key: world.time until which a ready bash answers a blocked hit (shield riposte). */
const RIPOSTE_KEY = 'riposteUntil';

/** A hit landed on the raised guard: arm the shield riposte (GuardianTuning.riposteWindow). */
export function onGuardianBlocked(w: WorldLike, e: Entity, def: EnemyDef): void {
  const t = tuningOf<GuardianTuning>(def);
  if (e.ai && t.riposteWindow > 0) e.ai.mem[RIPOSTE_KEY] = w.time + t.riposteWindow;
}

/** A stagger drops the guard immediately and keeps it down for `guardDropAfterStagger` seconds. */
export function onGuardianStaggered(w: WorldLike, e: Entity, def: EnemyDef): void {
  const t = tuningOf<GuardianTuning>(def);
  if (e.ai) e.ai.mem[GUARD_DOWN_KEY] = w.time + t.guardDropAfterStagger;
  if (e.guard) e.guard.active = false;
}

function startBash(w: WorldLike, e: Entity, def: EnemyDef, t: GuardianTuning, target: Entity): boolean {
  if (!tryAcquireToken(w, e, 'melee')) return false;
  const windup = windupTime(e, t.bashWindup, false);
  const strike = phaseTime(e, t.bashStrike), recovery = phaseTime(e, t.bashRecovery);
  const spec = cachedSpec(`${def.id}.bash`, () => meleeSpec(t.bashDamage, t.bashStagger, t.bashKnockback, BASH_ID));
  const inst = startEnemyAttack(w, e, {
    id: BASH_ID, windup, strike, recovery, windupAnim: 'windup', strikeAnim: 'attack1',
    tags: spec.tags, targetId: target.id,
    telegraphs: [{
      ownerId: e.id, shape: 'cone', pos: { x: e.pos.x, y: e.pos.y }, dir: e.facing, radius: t.bashRange,
      halfAngle: t.bashHalfAngle, duration: windup, team: e.team, danger: 'normal',
    }],
    onStrike: (w, self) => {
      w.emitFx({ type: 'swing', ownerId: self.id, pos: { x: self.pos.x, y: self.pos.y }, facing: self.facing, halfAngle: t.bashHalfAngle, radius: t.bashRange, style: 'thrust' });
      const hits = queryCone(w, self.pos, self.facing, t.bashRange, t.bashHalfAngle, self.team);
      for (const h of hits) dealDamage(w, self, h, spec);
      strikeDodgeGhost(w, self, hits, spec, (p, r) => bodyInCone(self.pos, self.facing, t.bashRange, t.bashHalfAngle, p, r));
    },
  });
  if (!inst) return false;
  setCooldown(w, e, 'bash', windup + strike + recovery + t.bashCooldown);
  setState(e, 'bash');
  return true;
}

function startCleave(w: WorldLike, e: Entity, def: EnemyDef, t: GuardianTuning, target: Entity): boolean {
  // Heavy: also needs the single heavy slot (tokens.ts), so two cleaves never land in one exchange.
  if (!heavyAvailable(w, e) || !tryAcquireToken(w, e, 'melee') || !tryAcquireHeavy(w, e)) return false;
  const windup = windupTime(e, t.cleaveWindup, true);
  const strike = phaseTime(e, t.cleaveStrike), recovery = phaseTime(e, t.cleaveRecovery);
  const spec = cachedSpec(`${def.id}.cleave`, () => meleeSpec(t.cleaveDamage, t.cleaveStagger, t.cleaveKnockback, CLEAVE_ID, {
    hitstopMs: t.cleaveHitstopMs, shake: t.cleaveShake,
  }));
  const inst = startEnemyAttack(w, e, {
    id: CLEAVE_ID, windup, strike, recovery, windupAnim: 'windup', strikeAnim: 'attack2', recoverAnim: 'recover',
    tags: spec.tags, targetId: target.id,
    telegraphs: [{
      ownerId: e.id, shape: 'line', pos: { x: e.pos.x, y: e.pos.y }, dir: e.facing, radius: t.cleaveLength,
      length: t.cleaveLength, width: t.cleaveWidth, duration: windup, team: e.team, danger: 'heavy',
    }],
    onStrike: (w, self) => {
      const dir = fromAngle(self.facing);
      w.emitFx({ type: 'swing', ownerId: self.id, pos: { x: self.pos.x, y: self.pos.y }, facing: self.facing, halfAngle: 0.3, radius: t.cleaveLength, style: 'overhead' });
      const hits = queryLine(w, self.pos, dir, t.cleaveLength, t.cleaveWidth / 2, self.team);
      for (const h of hits) dealDamage(w, self, h, spec);
      strikeDodgeGhost(w, self, hits, spec, (p, r) => bodyInLine(self.pos, dir, t.cleaveLength, t.cleaveWidth / 2, p, r), dir);
      const land = t.cleaveLength * 0.75;
      w.emitFx({ type: 'impact', pos: { x: self.pos.x + dir.x * land, y: self.pos.y + dir.y * land }, radius: 0.9, style: 'dust', dir: self.facing });
    },
  });
  if (!inst) return false;
  setCooldown(w, e, 'cleave', windup + strike + recovery + t.cleaveCooldown);
  setState(e, 'cleave');
  return true;
}

/** One AI step for a guardian that is free to act (not disabled, no action running). */
export function tickGuardian(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  const t = tuningOf<GuardianTuning>(def);
  const ai = e.ai!;
  if (!target) { stop(e); setState(e, 'idle'); updateGuard(w, e); return; }

  const d = distance(e.pos, target.pos);
  if (d <= FACE_TARGET_RANGE) facePoint(e, target.pos, t.turnRate, dt);

  // Shield riposte: a blow on the raised shield is answered with a bash if the attacker stands in its cone.
  if ((ai.mem[RIPOSTE_KEY] ?? -Infinity) > w.time && ready(w, e, 'bash')
    && d <= t.bashRange + target.radius * 0.5 && facingError(e, target.pos) <= t.bashHalfAngle) {
    if (startBash(w, e, def, t, target)) { ai.mem[RIPOSTE_KEY] = -Infinity; stop(e); updateGuard(w, e); return; }
  }

  if (facingError(e, target.pos) <= t.attackArc && w.time >= ai.nextThinkAt) {
    const cleaveReach = t.cleaveLength + target.radius * 0.5;
    const bashReach = t.bashRange + target.radius * 0.5;
    let started = false;
    const preferCleave = d > bashReach - 0.3 || !ready(w, e, 'bash') || w.rng.chance(0.4);
    if (d <= cleaveReach && ready(w, e, 'cleave') && preferCleave) started = startCleave(w, e, def, t, target);
    if (!started && d <= bashReach && ready(w, e, 'bash')) started = startBash(w, e, def, t, target);
    if (started) { stop(e); updateGuard(w, e); return; }
    ai.nextThinkAt = w.time + 0.1;
  }

  if (d > t.holdRange) {
    setState(e, 'advance');
    moveToward(w, e, target.pos.x, target.pos.y, 1, d > FACE_TARGET_RANGE ? t.turnRate : 0, dt, t.holdRange);
    // A heavy knight walks where it looks: sideways motion is slow, so circling it works.
    const vl = Math.hypot(e.vel.x, e.vel.y);
    if (vl > 1e-6) {
      const along = (e.vel.x * Math.cos(e.facing) + e.vel.y * Math.sin(e.facing)) / vl;
      const k = Math.max(0.2, along);
      e.vel.x *= k; e.vel.y *= k;
    }
  } else {
    setState(e, 'hold');
    stop(e);
  }
  updateGuard(w, e);
}
