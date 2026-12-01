/**
 * Floor-view sparse chunk plan (pure, DOM-free; tests/render-sparse-plan.test.ts). Owner: stream D. SPEC §6.10 "Floor view
 * render": the floor of a floor-view world is never baked whole; only the 512-point chunks (iso grid aligned at the
 * origin) intersecting a room rect dilated by SPARSE_DILATE tiles exist, at floor res SPARSE_RES. The entry room and its
 * door neighbours bake behind the floor fade; the neighbours of the current room stream in later (≤ 1 chunk per frame);
 * an LRU keeps at most SPARSE_LRU chunks — the current room and its neighbours always fit in it (render-sparse-plan).
 */
import type { MapDungeonInfo } from '../../sim/dungeon/layout';
import { CHUNK, isoRectHitsWorldRect } from './chunks';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';
import { WALL_FULL } from '../art/walls';

/** Floor-view bake resolution (SPEC §6.10). */
export const SPARSE_RES = 1.25;
/** Room rects are dilated by this many tiles before picking chunks (SPEC §6.10). */
export const SPARSE_DILATE = 2;
/** Chunks resident at most in the floor view (SPEC §6.10, ≤ 26 MB at res 1.25 [est]). */
export const SPARSE_LRU = 16;

export interface SparseChunk {
  key: string;
  /** Chunk origin in iso points. */
  x0: number; y0: number;
  /** Rooms whose dilated rect touches it. */
  rooms: number[];
}

export interface SparsePlan {
  chunks: Map<string, SparseChunk>;
  /** Chunk keys per room (its own dilated rect). */
  byRoom: Map<number, string[]>;
  /** Door neighbours per room (Edge kind 'door'; the secret link is not a neighbour: the trapdoor is an in-world jump). */
  neighbours: Map<number, number[]>;
}

/** The chunk keys a tile rect (map frame) dilated by `dilate` touches. */
export function rectChunks(r: { x: number; y: number; w: number; h: number }, dilate = SPARSE_DILATE): { key: string; x0: number; y0: number }[] {
  const x0 = r.x - dilate, y0 = r.y - dilate, x1 = r.x + r.w + dilate, y1 = r.y + r.h + dilate;
  const rect = { x0, y0, x1, y1 };
  const u0 = Math.floor(((x0 - y1) * ISO_X) / CHUNK), u1 = Math.floor(((x1 - y0) * ISO_X) / CHUNK);
  const v0 = Math.floor(((x0 + y0) * ISO_Y) / CHUNK), v1 = Math.floor(((x1 + y1) * ISO_Y) / CHUNK);
  const out: { key: string; x0: number; y0: number }[] = [];
  for (let cv = v0; cv <= v1; cv++) for (let cu = u0; cu <= u1; cu++) {
    const u = cu * CHUNK, v = cv * CHUNK;
    if (isoRectHitsWorldRect(u, v, u + CHUNK, v + CHUNK, rect)) out.push({ key: `${cu},${cv}`, x0: u, y0: v });
  }
  return out;
}

/** The sparse chunk plan of a floor-view map. */
export function sparsePlan(info: Pick<MapDungeonInfo, 'layout' | 'rooms'>, dilate = SPARSE_DILATE): SparsePlan {
  const chunks = new Map<string, SparseChunk>();
  const byRoom = new Map<number, string[]>();
  for (const r of info.rooms) {
    const keys: string[] = [];
    for (const c of rectChunks(r, dilate)) {
      let ch = chunks.get(c.key);
      if (!ch) { ch = { key: c.key, x0: c.x0, y0: c.y0, rooms: [] }; chunks.set(c.key, ch); }
      ch.rooms.push(r.roomId);
      keys.push(c.key);
    }
    byRoom.set(r.roomId, keys);
  }
  const neighbours = new Map<number, number[]>();
  for (const r of info.rooms) neighbours.set(r.roomId, []);
  for (const e of info.layout.edges) {
    if (e.kind !== 'door') continue;
    neighbours.get(e.a)?.push(e.b);
    neighbours.get(e.b)?.push(e.a);
  }
  return { chunks, byRoom, neighbours };
}

/** Rooms that must be drawn around `roomId`: itself first, then its door neighbours. */
export function roomsAround(plan: SparsePlan, roomId: number): number[] {
  return [roomId, ...(plan.neighbours.get(roomId) ?? [])];
}

/** Chunk keys needed around `roomId` (its own first, then its neighbours'), without duplicates. */
export function neededChunks(plan: SparsePlan, roomId: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of roomsAround(plan, roomId)) for (const k of plan.byRoom.get(r) ?? []) if (!seen.has(k)) { seen.add(k); out.push(k); }
  return out;
}

/** Iso point of a world point (map frame). */
function isoOf(p: { x: number; y: number }): { x: number; y: number } {
  return { x: (p.x - p.y) * ISO_X, y: (p.x + p.y) * ISO_Y };
}

/** An iso-plane rectangle (points): the camera's view with its margin (MapView.viewRect). */
export interface IsoRect { x0: number; y0: number; x1: number; y1: number }

/**
 * The chunks the floor view keeps resident around the hero in `roomId`, in priority order and at most `cap` long: every
 * chunk of the current room's own dilated rect first, then the sparse chunks the camera `view` shows (any room: the
 * corners of the screen reach diagonal rooms), then the door neighbours' chunks — each group nearest the hero first, so
 * the side the hero walks toward fills in first. The room's own chunks always fit (a 2 × 1 room touches ≤ 11 <
 * SPARSE_LRU) and own ∪ view stays ≤ 16 on the phone viewport (render-sparse-plan), so the LRU never evicts what the
 * camera frames.
 */
export function wantedChunks(
  plan: SparsePlan, roomId: number, hero: { x: number; y: number } | null, view: IsoRect | null = null, cap = SPARSE_LRU,
): string[] {
  const h = hero ? isoOf(hero) : null;
  const dist = (k: string): number => {
    const c = plan.chunks.get(k);
    if (!c || !h) return 0;
    return Math.hypot(c.x0 + CHUNK / 2 - h.x, c.y0 + CHUNK / 2 - h.y);
  };
  const byDist = (a: string, b: string): number => dist(a) - dist(b) || (a < b ? -1 : a > b ? 1 : 0);
  const own = [...(plan.byRoom.get(roomId) ?? [])].sort(byDist);
  const seen = new Set(own);
  const shown: string[] = [];
  if (view) {
    for (const c of plan.chunks.values()) {
      if (seen.has(c.key) || c.x0 >= view.x1 || c.x0 + CHUNK <= view.x0 || c.y0 >= view.y1 || c.y0 + CHUNK <= view.y0) continue;
      shown.push(c.key);
      seen.add(c.key);
    }
    shown.sort(byDist);
  }
  const others = neededChunks(plan, roomId).filter((k) => !seen.has(k)).sort(byDist);
  return [...own, ...shown, ...others].slice(0, cap);
}

/**
 * Residency bookkeeping of the floor view's chunk LRU (pure; MapView's sparse floor drives it, render-sparse-plan tests
 * it). `step(wanted)` names the next chunk to bake and the resident chunk to destroy first (the least recently wanted
 * one outside `wanted`), so at most `cap` chunks are ever live and a wanted chunk is never evicted for another.
 */
export class SparseResidency {
  /** Least recently wanted first. */
  private order: string[] = [];
  /** Chunks destroyed to make room (diagnostics). */
  evictions = 0;

  constructor(readonly cap = SPARSE_LRU) {}

  get size(): number { return this.order.length; }
  get keys(): readonly string[] { return this.order; }
  has(key: string): boolean { return this.order.includes(key); }

  /** Mark the resident chunks of `wanted` as most recently wanted (in priority order: the first stays newest). */
  touch(wanted: readonly string[]): void {
    for (let i = wanted.length - 1; i >= 0; i--) {
      const j = this.order.indexOf(wanted[i]);
      if (j < 0) continue;
      this.order.splice(j, 1);
      this.order.push(wanted[i]);
    }
  }

  /** The next bake toward `wanted` (null when every wanted chunk is resident or nothing may be evicted). */
  step(wanted: readonly string[]): { bake: string; evict: string | null } | null {
    const want = new Set(wanted);
    for (const k of wanted) {
      if (this.has(k)) continue;
      if (this.order.length < this.cap) return { bake: k, evict: null };
      const evict = this.order.find((r) => !want.has(r));
      return evict === undefined ? null : { bake: k, evict };
    }
    return null;
  }

  add(key: string): void {
    this.remove(key);
    this.order.push(key);
  }

  remove(key: string): boolean {
    const j = this.order.indexOf(key);
    if (j < 0) return false;
    this.order.splice(j, 1);
    return true;
  }

  clear(): void { this.order = []; }
}

/** A door of `roomId` whose lane (≤ `reach` u from its gap centre, map frame) holds the hero: the room across it, else null. */
export function laneNeighbour(
  info: Pick<MapDungeonInfo, 'layout' | 'origin'>, roomId: number, hero: { x: number; y: number }, reach = LANE_REACH,
): number | null {
  const room = info.layout.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  let best: number | null = null, bestD = reach;
  for (const d of room.doors) {
    const cx = (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5 - info.origin.x, cy = (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 - info.origin.y;
    const dd = Math.hypot(hero.x - cx, hero.y - cy);
    if (dd <= bestD) { bestD = dd; best = d.to; }
  }
  return best;
}

/** Door-lane reach (u) for the floor view's union camera bounds (the 2-wide lane plus the hero's approach). */
export const LANE_REACH = 3;

// ───────────────────────── sorted-layer activation (floor view) ─────────────────────────
/**
 * The floor view puts in the depth-sorted layer only the wall blocks and props whose sprite box meets the camera's view
 * (SPEC §6.10 "≤ 300 sprites"). The Inc 2 first cut activated the current room and its door neighbours instead; on
 * generated floors that reached 344 walls (above the budget) while the rooms the corners of the screen show — whose
 * floor chunks `wantedChunks` does bake — had no walls at all (review D-fix 1, 2). The view rule is bounded by the
 * screen's area, whatever the rooms around: ≤ 209 walls on the phone and ≤ 285 on a 4:3 tablet over B's generator
 * (render-sparse-plan; the tablet figure from a denser 60-seed sweep with the real Camera, QA Q15). The whole sorted
 * layer — walls, props, the interactables the view meets (InteractableLayer, the same rule) and the entity rigs — is the
 * §6.10 "≤ 300" budget on the PHONE (≈ 252 + rigs); a 4:3 tablet's taller view holds ≈ 350 before rigs, pinned in
 * render-sparse-plan (SPEC §10 targets iPhone).
 *
 * Hysteresis: the layer is re-activated for the view `act` (the camera view with its 90-point margin, MapView.update's
 * rect) and kept until the view, shrunk by ACTIVE_SLACK, leaves `act`, so every block the camera can show is in the
 * layer and the layer changes only every ≈ 1.4 u of camera travel, not every frame.
 */
/** A wall block's sprite box around its anchor (iso points): MapView culls and activates with the same box. */
export const WALL_BOX = { half: 34, up: 20 + WALL_FULL * ISO_Z, down: 20 } as const;
/** A prop sprite's box around its feet (iso points). */
export const PROP_BOX = { half: 60, up: 120, down: 30 } as const;
/** Points the view may travel inside the activation rect before the sorted layer is re-activated. */
export const ACTIVE_SLACK = 45;

/** A sprite box (anchor `ix`, `iy`) meets the iso rect `r`. */
export function boxMeets(ix: number, iy: number, box: { half: number; up: number; down: number }, r: IsoRect): boolean {
  return ix + box.half > r.x0 && ix - box.half < r.x1 && iy + box.down > r.y0 && iy - box.up < r.y1;
}

/** The sorted layer activated for `act` no longer covers `view` with ACTIVE_SLACK to spare (or was never activated). */
export function needsActivation(act: IsoRect | null, view: IsoRect, slack = ACTIVE_SLACK): boolean {
  return !act || view.x0 + slack < act.x0 || view.x1 - slack > act.x1 || view.y0 + slack < act.y0 || view.y1 - slack > act.y1;
}

/** Iso anchor of a wall block on tile (x, y) (MapView.buildWalls). */
export function wallAnchor(x: number, y: number): { ix: number; iy: number } {
  return { ix: (x - y) * ISO_X, iy: (x + y + 1) * ISO_Y };
}
