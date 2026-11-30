/**
 * Camera bounds of a baked map (pure; tests/render-mapkey.test.ts, tests/render-sparse-plan.test.ts). Owner: stream D.
 *
 *  - `mapBounds(map, margin)`: the world AABB of the map's drawn tiles (floor or static wall, void excluded) plus the
 *    allowed overhang — the lab, the courtyard and every Ossuary chamber. Reads walls through `staticSolid` (SPEC
 *    §6.10), so a sealed door never moves the camera bounds.
 *  - `roomCameraBounds(map, roomId, …)`: the floor view's bounds (SPEC §6.10): the current room's footprint ⊕ 1.5 u,
 *    and while the hero stands in a door lane the union of the two rooms' rects (the camera spring glides between).
 */
import type { MapData } from '../../sim/types';
import type { CameraBounds } from '../camera';
import { staticSolid } from './staticSolid';

/** World AABB of the map's drawn floor (void tiles excluded) plus the allowed overhang. */
export function mapBounds(m: MapData, margin: number): CameraBounds | null {
  const walls = staticSolid(m);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (m.floor[y * m.width + x] === 0 && walls[y * m.width + x] === 0) continue;
      if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1;
      if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1;
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1, margin } : null;
}

/** A room rect in the map frame (MapRoomRect shape). */
export interface RoomRectLike { roomId: number; x: number; y: number; w: number; h: number }

/** Floor view: room rect ⊕ this many units (SPEC §6.10). */
export const ROOM_CAMERA_PAD = 1.5;

/**
 * Floor-view camera bounds: room `roomId`'s rect ⊕ `pad` (margin 0: the rock between rooms is never framed beyond the
 * pad); with `other` (the room across the door lane the hero stands in) the union of both padded rects. Null when the
 * room is unknown.
 */
export function roomCameraBounds(rooms: readonly RoomRectLike[], roomId: number, other: number | null = null, pad = ROOM_CAMERA_PAD): CameraBounds | null {
  const a = rooms.find((r) => r.roomId === roomId);
  if (!a) return null;
  let x0 = a.x - pad, y0 = a.y - pad, x1 = a.x + a.w + pad, y1 = a.y + a.h + pad;
  const b = other !== null && other !== roomId ? rooms.find((r) => r.roomId === other) : undefined;
  if (b) {
    x0 = Math.min(x0, b.x - pad); y0 = Math.min(y0, b.y - pad);
    x1 = Math.max(x1, b.x + b.w + pad); y1 = Math.max(y1, b.y + b.h + pad);
  }
  return { x0, y0, x1, y1, margin: 0 };
}
