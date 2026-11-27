/**
 * Player targeting: which hostile the Revenant's swings face, magnetism lunges at, taps leap onto
 * and the HUD target frame shows. The choice is stored in PlayerState.targetId.
 *
 * Priority (selectTarget):
 *  1. Explicit selection — `intent.selectAt` picks the nearest hostile within 1.3 u of the tapped
 *     point and keeps it for 6 s (while alive and within EXPLICIT_LEASH). Tapping empty ground
 *     clears the explicit selection.
 *  2. Scored auto-target among hostiles within `range`:
 *       score = distance + ANGLE_WEIGHT × |angle off the reference direction|
 *               − THREAT_BONUS (enemy is winding up: owns a telegraph or is in a wind-up anim)
 *               + DUMMY_PENALTY (training dummy while real enemies are in range)
 *               − STICKY_BONUS (the current target; it also stays eligible up to range + 1)
 *     The reference direction is the free aim (mouse / right stick) when present, else the move
 *     direction while moving, else the facing. The lowest score wins.
 * The current target's bonus and extended range are the hysteresis that stops flicker between
 * near-equal candidates, while a clearly better candidate (e.g. an enemy stepping into your
 * swing) still takes over.
 */
import type { Vec2 } from '../core/math';
import { angleDiff } from '../core/math';
import type { AnimName, Entity, InputIntent, WorldLike } from './types';

/** Seconds an explicit (tapped) selection overrides auto-targeting. */
export const EXPLICIT_TARGET_SECONDS = 6;
/** Tap-to-select radius around the tapped point. */
export const PICK_RADIUS = 1.3;
/** An explicit target farther than this is released. */
export const EXPLICIT_LEASH = 14;
/** Score units (≈ world units) per radian off the reference direction. */
export const ANGLE_WEIGHT = 1.2;
/** Score bonus for enemies currently winding up an attack. */
export const THREAT_BONUS = 1.5;
/** Score penalty for training dummies while real enemies are in range. */
export const DUMMY_PENALTY = 6;
/** Score bonus of the current target (hysteresis). */
export const STICKY_BONUS = 1.5;
/** Extra range within which the current target stays eligible (hysteresis). */
export const STICKY_RANGE = 1;

const MOVE_REFERENCE_DEADZONE = 0.1;
const WINDUP_ANIMS: ReadonlySet<AnimName> = new Set<AnimName>(['windup', 'charge', 'cast', 'summon']);

/** Living, hittable entity hostile to the player team. */
function isValidTarget(e: Entity | undefined, team: Entity['team']): e is Entity {
  if (!e || !e.alive || e.remove || !e.health) return false;
  if (e.kind === 'projectile' || e.kind === 'prop') return false;
  return (team === 'player' && e.team === 'enemy') || (team === 'enemy' && e.team === 'player');
}

/** True if the entity is telegraphing or winding up an attack. */
export function isWindingUp(w: WorldLike, e: Entity): boolean {
  const a = e.action;
  if (a && WINDUP_ANIMS.has(a.spec.anim)) return true;
  const tg = w.telegraphs;
  for (let i = 0; i < tg.length; i++) if (tg[i].ownerId === e.id) return true;
  return false;
}

/** Nearest hostile (to the player team) to a world point within `radius` (for tap-to-select). */
export function pickAt(w: WorldLike, point: Vec2, radius: number): Entity | null {
  const list = w.queryRadius(point, radius, 'player');
  let best: Entity | null = null;
  let bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!isValidTarget(e, 'player')) continue;
    const d = Math.hypot(e.pos.x - point.x, e.pos.y - point.y);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

/** Reference angle for scoring: free aim, else movement, else facing. */
function referenceAngle(player: Entity, intent: InputIntent): number {
  const aim = intent.aim;
  if (aim && (aim.x !== 0 || aim.y !== 0)) return Math.atan2(aim.y, aim.x);
  const m = intent.move;
  if (m.x * m.x + m.y * m.y > MOVE_REFERENCE_DEADZONE * MOVE_REFERENCE_DEADZONE) return Math.atan2(m.y, m.x);
  return player.facing;
}

/**
 * Choose the player's target. Priority: explicit selection (sticky until explicitTargetUntil) →
 * current target if still valid & near → best score by distance, angle to move direction (or facing),
 * threat (winding-up enemies) within `range`. Returns null if nothing hostile is in range.
 * Writes the choice to player.player.targetId (and explicitTargetUntil on selection changes).
 */
export function selectTarget(w: WorldLike, player: Entity, intent: InputIntent, range: number): Entity | null {
  const st = player.player;
  const now = w.time;

  // ── explicit selection ──
  if (intent.selectAt) {
    const picked = pickAt(w, intent.selectAt, PICK_RADIUS);
    if (st) {
      if (picked) { st.targetId = picked.id; st.explicitTargetUntil = now + EXPLICIT_TARGET_SECONDS; }
      else st.explicitTargetUntil = 0;
    }
  }
  if (st && now < st.explicitTargetUntil) {
    const t = w.get(st.targetId);
    if (isValidTarget(t, player.team)) {
      const d = Math.hypot(t.pos.x - player.pos.x, t.pos.y - player.pos.y);
      if (d <= EXPLICIT_LEASH) return t;
    }
    st.explicitTargetUntil = 0;
  }

  // ── scored auto-target ──
  const current = st ? w.get(st.targetId) : undefined;
  const candidates = w.queryRadius(player.pos, range + STICKY_RANGE, player.team);
  const ref = referenceAngle(player, intent);
  let realInRange = false;
  for (let i = 0; i < candidates.length; i++) {
    const e = candidates[i];
    if (e.kind === 'dummy' || !isValidTarget(e, player.team)) continue;
    if (Math.hypot(e.pos.x - player.pos.x, e.pos.y - player.pos.y) <= range) { realInRange = true; break; }
  }

  let best: Entity | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const e = candidates[i];
    if (e === player || !isValidTarget(e, player.team)) continue;
    const dx = e.pos.x - player.pos.x, dy = e.pos.y - player.pos.y;
    const d = Math.hypot(dx, dy);
    const isCurrent = e === current;
    if (d > range + (isCurrent ? STICKY_RANGE : 0)) continue;
    let score = d;
    if (d > 1e-6) score += ANGLE_WEIGHT * Math.abs(angleDiff(ref, Math.atan2(dy, dx)));
    if (isWindingUp(w, e)) score -= THREAT_BONUS;
    if (e.kind === 'dummy' && realInRange) score += DUMMY_PENALTY;
    if (isCurrent) score -= STICKY_BONUS;
    if (score < bestScore || (score === bestScore && best !== null && e.id < best.id)) { bestScore = score; best = e; }
  }
  if (st) st.targetId = best ? best.id : null;
  return best;
}
