/**
 * Player targeting: which hostile the Revenant's swings face, magnetism lunges at, taps leap onto
 * and the HUD target frame shows. The choice is stored in PlayerState.targetId.
 *
 * Priority (selectTarget):
 *  1. Explicit selection — `intent.selectAt` picks the nearest hostile within 1.3 u of the tapped
 *     point and keeps it for 6 s (while alive and within EXPLICIT_LEASH). Tapping empty ground
 *     clears the explicit selection. Explicit selection works on anything hostile, the training
 *     dummy included, and in every director phase.
 *  2. Combat lull — while a running lab is not fighting (intro, intermission, victory, defeat) and
 *     the player is not attacking (attack / ability pressed or held, or an attack action running),
 *     nothing is auto-acquired: targetId is cleared.
 *  3. Scored auto-target among hostiles within `range`:
 *       score = distance + ANGLE_WEIGHT × |angle off the reference direction|
 *               − THREAT_BONUS (enemy is winding up: owns a telegraph or is in a wind-up anim)
 *               − STICKY_BONUS (the current target; it also stays eligible up to range + 1)
 *     Training dummies are never auto-picked while any other hostile is within range + DUMMY_EXCLUSION_RANGE,
 *     nor beyond DUMMY_AUTO_RANGE (melee / magnetism reach): swinging next to the dummy faces it, but a
 *     tapped Leap between waves goes forward instead of flying across the arena at the dummy.
 *     The reference direction is the free aim (mouse / right stick) when present, else the move
 *     direction while moving, else the facing. The lowest score wins.
 * The current target's bonus and extended range are the hysteresis that stops flicker between
 * near-equal candidates, while a clearly better candidate (e.g. an enemy stepping into your
 * swing) still takes over.
 *
 * Auto-targeting scans world.entities directly (no queryRadius array per step), so it allocates
 * nothing. combat.killEntity clears PlayerState.targetId when the target dies.
 */
import type { Vec2 } from '../core/math';
import { angleDiff } from '../core/math';
import { inCombatLull } from './arena/state';
import { mapDungeonInfo, roomIdAt } from './dungeon/layout';
import { hasLineOfSight } from './physics';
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
/**
 * Training dummies are excluded from auto-targeting while any other hostile is within
 * range + this many units.
 */
export const DUMMY_EXCLUSION_RANGE = 2;
/** Training dummies are only auto-picked within this distance (the melee magnetism reach). */
export const DUMMY_AUTO_RANGE = 3.5;
/** Score bonus of the current target (hysteresis). */
export const STICKY_BONUS = 1.5;
/** Extra range within which the current target stays eligible (hysteresis). */
export const STICKY_RANGE = 1;

const MOVE_REFERENCE_DEADZONE = 0.1;
const WINDUP_ANIMS: ReadonlySet<AnimName> = new Set<AnimName>(['windup', 'charge', 'cast', 'summon']);
/** Player actions that count as attacking (auto-targeting stays on during a lull). */
const ATTACK_ANIMS: ReadonlySet<AnimName> = new Set<AnimName>(['attack1', 'attack2', 'attack3', 'slam', 'leap', 'spin']);

/**
 * Dungeon maps (SPEC §6.10): `e` is in the hero's room (floor view; a corridor position, -1, matches any room) and in
 * line of sight. Chamber maps pass `heroRoom` -1 (one room).
 */
export function inRoomAndSight(w: WorldLike, hero: Entity, e: Entity, heroRoom: number): boolean {
  if (heroRoom >= 0) {
    const r = roomIdAt(w.map, e.pos.x, e.pos.y);
    if (r >= 0 && r !== heroRoom) return false;
  }
  return hasLineOfSight(w, hero.pos, e.pos);
}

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

/** True if the player is attacking this step: attack / ability pressed or held, or an attack action running. */
export function isPlayerAttacking(player: Entity, intent: InputIntent): boolean {
  if (intent.attackHeld || intent.attackPressed) return true;
  for (let i = 0; i < 3; i++) if (intent.abilityPressed[i] || intent.abilityHeld[i]) return true;
  const a = player.action;
  return !!a && ATTACK_ANIMS.has(a.spec.anim);
}

/**
 * Choose the player's target. Priority: explicit selection (sticky until explicitTargetUntil) →
 * nothing during a combat lull unless attacking → best score by distance, angle to the reference
 * direction and threat (winding-up enemies) within `range`, with hysteresis for the current target.
 * Returns null if nothing hostile is eligible. Writes the choice to player.player.targetId (and
 * explicitTargetUntil on selection changes).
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

  // ── combat lull: no auto-acquisition unless the player is attacking ──
  if (inCombatLull(w) && !isPlayerAttacking(player, intent)) {
    if (st) st.targetId = null;
    return null;
  }

  // ── scored auto-target (scans entities directly: no per-step allocation) ──
  const current = st ? w.get(st.targetId) : undefined;
  const ref = referenceAngle(player, intent);
  const px = player.pos.x, py = player.pos.y;
  const ents = w.entities;
  const dummyReach = range + DUMMY_EXCLUSION_RANGE;
  let realNear = false;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (e.kind === 'dummy' || e === player || !isValidTarget(e, player.team)) continue;
    const dx = e.pos.x - px, dy = e.pos.y - py;
    if (dx * dx + dy * dy <= dummyReach * dummyReach) { realNear = true; break; }
  }

  // M2 Inc 2 (SPEC §6.10): in an Ossuary map only foes in the hero's room and in line of sight are auto-targeted (a
  // chamber holds one room, so there it is the LOS filter alone). Maps without dungeon info (the lab) skip it.
  const dungeon = mapDungeonInfo(w.map);
  const heroRoom = dungeon && dungeon.presentation === 'floor' ? roomIdAt(w.map, px, py) : -1;
  let best: Entity | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (e === player || !isValidTarget(e, player.team)) continue;
    if (e.kind === 'dummy' && realNear) continue;
    const dx = e.pos.x - px, dy = e.pos.y - py;
    const d = Math.hypot(dx, dy);
    if (e.kind === 'dummy' && d > DUMMY_AUTO_RANGE) continue;
    const isCurrent = e === current;
    if (d > range + (isCurrent ? STICKY_RANGE : 0)) continue;
    if (dungeon && !inRoomAndSight(w, player, e, heroRoom)) continue;
    let score = d;
    if (d > 1e-6) score += ANGLE_WEIGHT * Math.abs(angleDiff(ref, Math.atan2(dy, dx)));
    if (isWindingUp(w, e)) score -= THREAT_BONUS;
    if (isCurrent) score -= STICKY_BONUS;
    if (score < bestScore || (score === bestScore && best !== null && e.id < best.id)) { bestScore = score; best = e; }
  }
  if (st) st.targetId = best ? best.id : null;
  return best;
}
