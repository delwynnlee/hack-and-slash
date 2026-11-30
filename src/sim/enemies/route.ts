/**
 * Coarse routing around walls for enemy movement (fix round 2: a husk on the far side of a long
 * inner wall slid against it forever, because wall-feeler steering only sees 3 u ahead).
 *
 * When a wall tile blocks the straight line to a goal, moveToward steers toward a waypoint instead:
 * the farthest tile, along the shortest tile path to the goal, that is still in straight line of
 * sight. Paths come from a BFS distance field over the map's walkable tiles, one per goal tile,
 * cached per map (a small LRU bounds memory). Solid props are not part of the field: steering's
 * feelers still slide around pillars. Deterministic; never touches world.rng.
 *
 * M2 (SPEC §6.10; Inc 2 W0): Ossuary doors toggle `map.solid` on their tiles when they seal / open, so the
 * fields of that map go stale: the room director calls `invalidateRoutes(map)` after every door change.
 * Maps whose walls never change (the lab, the courtyard) never call it.
 */
import type { Vec2 } from '../../core/math';
import { hasLineOfSight } from '../physics';
import type { MapData, WorldLike } from '../types';

/** Distance fields kept per map (LRU by goal tile). */
const FIELD_CACHE = 48;
/** Tiles walked down the field when looking for the farthest visible waypoint. */
const LOOKAHEAD_TILES = 14;

interface FieldCache { fields: Map<number, Int16Array> }
const caches = new WeakMap<MapData, FieldCache>();

const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];

function walkable(map: MapData, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < map.width && y < map.height && map.solid[y * map.width + x] !== 1;
}

/** Diagonal steps only where both orthogonal neighbours are open (no corner cutting). */
function canStep(map: MapData, x: number, y: number, k: number): boolean {
  const nx = x + NX[k], ny = y + NY[k];
  if (!walkable(map, nx, ny)) return false;
  if (k < 4) return true;
  return walkable(map, nx, y) && walkable(map, x, ny);
}

let queue = new Int32Array(0);

/** BFS steps (8-connected, no corner cutting) from every tile to `goal`; -1 = unreachable or wall. */
function buildField(map: MapData, goal: number): Int16Array {
  const n = map.width * map.height;
  const field = new Int16Array(n).fill(-1);
  if (queue.length < n) queue = new Int32Array(n);
  let head = 0, tail = 0;
  field[goal] = 0;
  queue[tail++] = goal;
  while (head < tail) {
    const c = queue[head++];
    const cx = c % map.width, cy = (c - cx) / map.width;
    for (let k = 0; k < 8; k++) {
      if (!canStep(map, cx, cy, k)) continue;
      const ni = (cy + NY[k]) * map.width + cx + NX[k];
      if (field[ni] !== -1) continue;
      field[ni] = field[c] + 1;
      queue[tail++] = ni;
    }
  }
  return field;
}

/**
 * Drop every cached distance field of `map` (Inc 2 W0; final behaviour): the next route query rebuilds from the live
 * `map.solid`. Call it after a door seals or opens (SPEC §6.10, §6.8). A no-op for a map with no cache.
 */
export function invalidateRoutes(map: MapData): void {
  caches.delete(map);
}

function fieldFor(map: MapData, goal: number): Int16Array {
  let c = caches.get(map);
  if (!c) { c = { fields: new Map() }; caches.set(map, c); }
  let f = c.fields.get(goal);
  if (f) {
    // Refresh LRU order.
    c.fields.delete(goal);
    c.fields.set(goal, f);
    return f;
  }
  f = buildField(map, goal);
  c.fields.set(goal, f);
  if (c.fields.size > FIELD_CACHE) {
    const oldest = c.fields.keys().next().value;
    if (oldest !== undefined) c.fields.delete(oldest);
  }
  return f;
}

const centre: Vec2 = { x: 0, y: 0 };

/**
 * Waypoint toward `goal` when a wall blocks the straight line from `from` (written into `out`), or
 * null when the line is clear, either point is inside a wall, or the goal is unreachable.
 */
export function routeWaypoint(w: WorldLike, from: Vec2, goal: Vec2, out: Vec2): Vec2 | null {
  if (hasLineOfSight(w, from, goal)) return null;
  const map = w.map;
  const sx = Math.floor(from.x), sy = Math.floor(from.y);
  const gx = Math.floor(goal.x), gy = Math.floor(goal.y);
  if (!walkable(map, sx, sy) || !walkable(map, gx, gy)) return null;
  const field = fieldFor(map, gy * map.width + gx);
  let cx = sx, cy = sy;
  let cd = field[cy * map.width + cx];
  if (cd <= 0) return null;
  let bestX = -1, bestY = -1;
  for (let step = 0; step < LOOKAHEAD_TILES && cd > 0; step++) {
    let nx = -1, ny = -1, nd = cd;
    for (let k = 0; k < 8; k++) {
      if (!canStep(map, cx, cy, k)) continue;
      const tx = cx + NX[k], ty = cy + NY[k];
      const d = field[ty * map.width + tx];
      if (d >= 0 && d < nd) { nd = d; nx = tx; ny = ty; }
    }
    if (nx < 0) break;
    cx = nx; cy = ny; cd = nd;
    centre.x = cx + 0.5; centre.y = cy + 0.5;
    if (bestX >= 0 && !hasLineOfSight(w, from, centre)) break;
    bestX = cx; bestY = cy;
  }
  if (bestX < 0) return null;
  out.x = bestX + 0.5;
  out.y = bestY + 0.5;
  return out;
}
