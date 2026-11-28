/**
 * Enemy arrival placement shared by the combat-laboratory director (sim/arena/director.ts) and the M2 room
 * director (sim/dungeon/**). Moved out of arena/director.ts in M2 Inc 1 (SPEC §2.2) with the lab's exact
 * behaviour: the same world.rng draws in the same order, the same float maths, the same fallbacks, so the lab
 * golden hashes (tests/lab-golden.test.ts) do not move.
 *
 *  - `freeSpotNear`: a jittered spot near a point where a body fits and nothing stands (draws world.rng).
 *  - `crowdSpotNear`: the first free spot on fixed rings around a point (no RNG; the crowded-surge fallback).
 *  - `arrivalCandidates`: where a definition arrives on a map: husks rise at rise points and gates, everything
 *    else steps through the gates (arena maps); any other map uses `map.enemySpawns`.
 *  - `arrivalPoint`: rotate through the candidates from a shared cursor, never closer than `minDistance` to
 *    `from` (the hero), widening the jitter, then the crowd rings, then the farthest point.
 */
import type { Vec2 } from '../core/math';
import { ENEMIES } from '../content/enemies';
import { arenaLayout } from './arena/map';
import { circleBlocked, hasLineOfSight } from './physics';
import type { MapData, WorldLike } from './types';

/** Enemies never appear closer than this to the player (lab and courtyard). */
export const MIN_SPAWN_DISTANCE = 5;
/** First-pass scatter radius around an arrival point (the second pass doubles it). */
export const SPAWN_JITTER = 0.9;

/** Rotating start index into the arrival candidates (the lab runtime and the room director each keep one). */
export interface ArrivalCursor { cursor: number }

/** A point near `p` (within `jitter`) where a body of radius `r` fits and nothing stands. */
export function freeSpotNear(w: WorldLike, p: Vec2, r: number, jitter: number, avoid: Vec2, minAvoid: number): Vec2 | null {
  for (let attempt = 0; attempt < 8; attempt++) {
    const a = w.rng.range(-Math.PI, Math.PI);
    const d = attempt === 0 ? 0 : w.rng.range(0.2, jitter);
    const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
    if (circleBlocked(w, x, y, r + 0.05)) continue;
    if (Math.hypot(x - avoid.x, y - avoid.y) < minAvoid) continue;
    if (w.queryRadius({ x, y }, r).length > 0) continue;
    return { x, y };
  }
  return null;
}

/**
 * Fixed ring offsets (rings 1.1–3.5 u, ~0.9 u apart along each ring) for a crowded surge: tried in
 * order, so the fallback is deterministic and never draws from world.rng.
 */
export const CROWD_OFFSETS: readonly Vec2[] = (() => {
  const out: Vec2[] = [];
  for (const rad of [1.1, 1.7, 2.3, 2.9, 3.5]) {
    const n = Math.max(6, Math.round((2 * Math.PI * rad) / 0.9));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI + rad; // rotate each ring so the spokes do not line up
      out.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
    }
  }
  return out;
})();

/** First free ring spot around `c` (reachable from `c`, body fits, nothing stands there, ≥ minAvoid from `avoid`). */
export function crowdSpotNear(w: WorldLike, c: Vec2, r: number, avoid: Vec2, minAvoid: number): Vec2 | null {
  for (let i = 0; i < CROWD_OFFSETS.length; i++) {
    const x = c.x + CROWD_OFFSETS[i].x, y = c.y + CROWD_OFFSETS[i].y;
    if (circleBlocked(w, x, y, r + 0.05)) continue;
    if (Math.hypot(x - avoid.x, y - avoid.y) < minAvoid) continue;
    if (w.queryRadius({ x, y }, r).length > 0) continue;
    if (!hasLineOfSight(w, c, { x, y })) continue;
    return { x, y };
  }
  return null;
}

/**
 * Arrival candidates of `defId` on `map`: on an arena map husks rise at the rise points and the gates and every
 * other definition steps through the gates; on any other map (or an empty pool) `map.enemySpawns`.
 * Returns the layout's own arrays where it can (never mutate the result).
 */
export function arrivalCandidates(map: MapData, defId: string): readonly Vec2[] {
  const layout = arenaLayout(map);
  const rises = defId === 'husk';
  const pool = layout ? (rises ? [...layout.risePoints, ...layout.gates] : layout.gates) : map.enemySpawns;
  return pool.length > 0 ? pool : map.enemySpawns;
}

/**
 * Pick an arrival point for `defId` among `candidates`, ≥ `minDistance` from `from`.
 *  - `nearest` > 0 (the lab's Ascendant surge): only the k candidates nearest `from` that are far enough.
 *  - Candidates are tried from `cur.cursor` on; the cursor advances past the chosen one (shared between calls,
 *    so a burst spreads over the map). Each candidate gets a free jittered spot (jitter 0.9, then 1.8).
 *  - Every candidate crowded or too close: the fixed crowd rings around each candidate, farthest first;
 *    then the farthest candidate itself (separation pushes the bodies apart).
 *  - No candidates at all: `minDistance` north of `from`.
 */
export function arrivalPoint(
  w: WorldLike, cur: ArrivalCursor, defId: string, from: Vec2, pool: readonly Vec2[], nearest: number,
  minDistance: number = MIN_SPAWN_DISTANCE,
): Vec2 {
  let candidates = pool;
  if (nearest > 0 && candidates.length > nearest) {
    // Surge delivery: only the k points nearest the player (still ≥ minDistance away).
    const far = candidates.filter((c) => Math.hypot(c.x - from.x, c.y - from.y) >= minDistance);
    if (far.length > 0) {
      far.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
      candidates = far.slice(0, nearest);
    }
  }
  const def = ENEMIES[defId];
  const r = def ? def.radius : 0.5;
  if (candidates.length > 0) {
    // A surge (Ascendant) can crowd every point: retry with a wider scatter before giving up.
    for (const jitter of [SPAWN_JITTER, SPAWN_JITTER * 2]) {
      for (let k = 0; k < candidates.length; k++) {
        const c = candidates[(cur.cursor + k) % candidates.length];
        if (Math.hypot(c.x - from.x, c.y - from.y) < minDistance) continue;
        const spot = freeSpotNear(w, c, r, jitter, from, minDistance);
        if (!spot) continue;
        cur.cursor = (cur.cursor + k + 1) % candidates.length;
        return spot;
      }
    }
    // Every point is crowded (an Ascendant surge) or close to the player: a fixed ring of spots around
    // each point, farthest point first, so no two bodies arrive on the same spot.
    const byFar = candidates.slice().sort((a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y));
    for (const c of byFar) {
      const spot = crowdSpotNear(w, c, r, from, minDistance);
      if (spot) return spot;
    }
    // Last resort (nothing fits anywhere): the farthest point; separation pushes the bodies apart.
    const best = byFar[0];
    return { x: best.x, y: best.y };
  }
  return { x: from.x, y: from.y - minDistance };
}
