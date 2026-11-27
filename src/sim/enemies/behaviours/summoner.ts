/**
 * Summoner (Bone Caller) state machine.
 *
 *   lurk   — stay behind the other enemies at ~8 u from the player (on the far side of their
 *            centroid), facing the fight.
 *   flee   — the player is within 4 u: run directly away (wall-aware).
 *   summon — every 7 s, when not fleeing and fewer than 6 of its summons live: a rooted 1.2 s
 *            channel with circle telegraphs on two spots, then two husks are raised there through
 *            createEnemy (spawn style 'rise', 0.9 s 'rise' animation). A stagger cancels the
 *            channel (no husks) and the caller retries 3.5 s later.
 *   press  — last stand (≤ 2 enemies left in the wave, all casters / summoners): no fleeing; the
 *            caller walks in to 4.5 u of the player and keeps raising the dead, so the wave cannot
 *            end in a chase.
 */
import type { Vec2 } from '../../../core/math';
import type { SummonerTuning } from '../../../content/enemies';
import { circleBlocked, hasLineOfSight, sweepTo } from '../../physics';
import type { Entity, EnemyDef, WorldLike } from '../../types';
import { startEnemyAttack } from '../attack';
import { createEnemy } from '../factory';
import {
  SUMMONER_KEY, countSummons, defOf, distance, facePoint, inLastStand, moveToward, ready, setCooldown, setState, stop,
  tuningOf,
} from '../kit';

export const CHANNEL_ID = 'bone_caller.raise';
/** Candidate angular offsets (rad) from the caller→player direction for the two summon spots. */
const SPOT_ANGLES = [0.9, -0.9, 1.5, -1.5, 0.4, -0.4, 2.2, -2.2, Math.PI];
/** Summon spots must keep this distance from the player (no husk rises underfoot). */
const MIN_SPOT_PLAYER_DIST = 2.2;
const SPOT_PAIR_MIN_DIST = 1.2;
const LURK_X_KEY = 'lurkX';
const LURK_Y_KEY = 'lurkY';
const LURK_AT_KEY = 'lurkAt';
/** Seconds between re-evaluations of the lurk position. */
const LURK_INTERVAL = 0.3;
/** Allies whose centroid is this close to the player surround them rather than screen the caller. */
const ALLIES_CENTRED = 2;

function findSpots(w: WorldLike, e: Entity, t: SummonerTuning, target: Entity, count: number): Vec2[] {
  const spots: Vec2[] = [];
  const base = Math.atan2(target.pos.y - e.pos.y, target.pos.x - e.pos.x);
  for (let i = 0; i < SPOT_ANGLES.length && spots.length < count; i++) {
    const a = base + SPOT_ANGLES[i];
    const p = { x: e.pos.x + Math.cos(a) * t.summonDistance, y: e.pos.y + Math.sin(a) * t.summonDistance };
    if (circleBlocked(w, p.x, p.y, t.summonSpotRadius)) continue;
    if (!hasLineOfSight(w, e.pos, p)) continue;
    if (distance(p, target.pos) < MIN_SPOT_PLAYER_DIST) continue;
    let ok = true;
    for (const s of spots) if (distance(s, p) < SPOT_PAIR_MIN_DIST) { ok = false; break; }
    if (ok) spots.push(p);
  }
  return spots;
}

function startChannel(w: WorldLike, e: Entity, t: SummonerTuning, target: Entity, spots: Vec2[]): boolean {
  const telegraphs = spots.map((p) => ({
    ownerId: e.id, shape: 'circle' as const, pos: p, dir: 0, radius: t.summonSpotRadius, duration: t.channel,
    team: e.team, danger: 'normal' as const,
  }));
  const inst = startEnemyAttack(w, e, {
    id: CHANNEL_ID, windup: t.channel, strike: 0.15, recovery: t.channelRecovery, windupAnim: 'summon', strikeAnim: 'cast',
    tags: ['spell', 'summon', 'channel'], targetId: target.id, windupSfx: 'enemy_windup', strikeSfx: 'bone_raise',
    telegraphs,
    onStrike: (w, self) => {
      for (const p of spots) {
        if (countSummons(w, self.id) >= t.maxSummons) break;
        createEnemy(w, 'husk', p, { spawnStyle: 'rise', summonerId: self.id });
      }
    },
    onFinish: (w, self, _inst, interrupted, struck) => {
      if (interrupted && !struck) setCooldown(w, self, 'summon', t.interruptedRetry);
    },
  });
  if (!inst) return false;
  setCooldown(w, e, 'summon', t.summonInterval);
  setState(e, 'summon');
  return true;
}

/** First-tick setup: first channel shortly after appearing. */
export function initSummoner(w: WorldLike, e: Entity, def: EnemyDef): void {
  setCooldown(w, e, 'summon', tuningOf<SummonerTuning>(def).firstSummonDelay);
}

/** Centroid of the other living (non-summoned) enemies, or null when the caller is alone. */
function alliesCentroid(w: WorldLike, e: Entity, out: Vec2): Vec2 | null {
  let n = 0, sx = 0, sy = 0;
  const ents = w.entities;
  for (let i = 0; i < ents.length; i++) {
    const o = ents[i];
    if (o === e || o.kind !== 'enemy' || !o.alive || o.remove || o.data[SUMMONER_KEY] !== undefined) continue;
    if (defOf(o)?.behaviour === 'summoner') continue;
    sx += o.pos.x; sy += o.pos.y; n++;
  }
  if (n === 0) return null;
  out.x = sx / n; out.y = sy / n;
  return out;
}

const centroid: Vec2 = { x: 0, y: 0 };

/** One AI step for a summoner that is free to act. */
export function tickSummoner(w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number): void {
  const t = tuningOf<SummonerTuning>(def);
  if (!target) { stop(e); setState(e, 'idle'); return; }

  const d = distance(e.pos, target.pos);
  const stand = inLastStand(w);
  if (!stand && d < t.fleeRange) {
    setState(e, 'flee');
    const ux = (e.pos.x - target.pos.x) / Math.max(1e-6, d), uy = (e.pos.y - target.pos.y) / Math.max(1e-6, d);
    moveToward(w, e, e.pos.x + ux * 4, e.pos.y + uy * 4, 1, t.turnRate, dt, 0.1);
    return;
  }

  if (ready(w, e, 'summon')) {
    const want = Math.min(t.summonCount, t.maxSummons - countSummons(w, e.id));
    const spots = want > 0 ? findSpots(w, e, t, target, want) : null;
    if (spots && spots.length > 0 && startChannel(w, e, t, target, spots)) { stop(e); facePoint(e, target.pos, t.turnRate, dt); return; }
    // At the cap or no room to raise: look again in a second.
    setCooldown(w, e, 'summon', 1);
  }

  const m = e.ai!.mem;
  if (stand) {
    // Last stand: close in to lastStandDistance and hold there, facing the player.
    setState(e, 'press');
    if (d > t.lastStandDistance) moveToward(w, e, target.pos.x, target.pos.y, 1, 0, dt, t.lastStandDistance);
    else stop(e);
    m[LURK_AT_KEY] = 0;
    facePoint(e, target.pos, t.turnRate, dt);
    return;
  }

  // Stay on the far side of the allies, at keepDistance from the player (clamped to open ground).
  if (w.time >= (m[LURK_AT_KEY] ?? 0)) {
    const c = alliesCentroid(w, e, centroid);
    let ax: number, ay: number;
    if (c) { ax = c.x - target.pos.x; ay = c.y - target.pos.y; } else { ax = e.pos.x - target.pos.x; ay = e.pos.y - target.pos.y; }
    // Allies wrapped around the player give no "behind": hold the current bearing instead.
    if (Math.hypot(ax, ay) < ALLIES_CENTRED) { ax = e.pos.x - target.pos.x; ay = e.pos.y - target.pos.y; }
    const l = Math.max(1e-6, Math.hypot(ax, ay));
    const goal = sweepTo(w, target.pos, {
      x: target.pos.x + (ax / l) * t.keepDistance, y: target.pos.y + (ay / l) * t.keepDistance,
    }, e.radius + 0.1);
    m[LURK_X_KEY] = goal.x;
    m[LURK_Y_KEY] = goal.y;
    m[LURK_AT_KEY] = w.time + LURK_INTERVAL;
  }
  setState(e, 'lurk');
  const far = Math.hypot(m[LURK_X_KEY] - e.pos.x, m[LURK_Y_KEY] - e.pos.y) > 2;
  const left = moveToward(w, e, m[LURK_X_KEY], m[LURK_Y_KEY], far ? 1 : 0.6, 0, dt, 0.6);
  if (left <= 0.6) stop(e);
  facePoint(e, target.pos, t.turnRate, dt);
}
