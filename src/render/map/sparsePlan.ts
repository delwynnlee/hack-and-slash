/**
 * Floor-view sparse chunk plan (pure, DOM-free; tests/render-sparse-plan.test.ts). Owner: stream D. SPEC §6.10 "Floor view
 * render": the floor of a floor-view world is never baked whole; only the 512-point chunks (iso grid aligned at the
 * origin) intersecting a room rect dilated by SPARSE_DILATE tiles exist, at floor res SPARSE_RES. The entry room and its
 * door neighbours bake behind the floor fade; the neighbours of the current room stream in later (≤ 1 chunk per frame);
 * an LRU keeps at most SPARSE_LRU chunks — the current room and its neighbours always fit in it (render-sparse-plan).
 */
import type { MapDungeonInfo } from '../../sim/dungeon/layout';
import { CHUNK, isoRectHitsWorldRect } from './chunks';
import { ISO_X, ISO_Y } from '../constants';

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
