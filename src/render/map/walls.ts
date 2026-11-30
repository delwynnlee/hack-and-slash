/**
 * Wall-block plan (pure, DOM-free; tests/render-walls.test.ts, tests/render-mapkey.test.ts). Owner: stream D.
 *
 * Which static wall tiles get a depth-sorted wall block, and how tall (SPEC §6.10):
 *  - only `staticSolid` tiles (a sealed door is never a wall: its portcullis is the InteractableLayer's);
 *  - only EDGE walls: a wall tile 8-adjacent to a walkable tile (static wall 0, floor ≠ 0). Rock deeper inside the mass
 *    is painted by the rock plan into the floor chunks, so an Ossuary floor holds a few hundred blocks, not thousands;
 *  - full height (WALL_FULL) at the back, a short stub on the camera side. Ossuary maps (with a wallMask): full only
 *    when walkable ground lies in front of it (within `FRONT_SCAN` tiles toward +x or +y, or on the +x+y diagonal),
 *    where a door gap (`doorGaps`: socket tiles and their outward lane) counts only ACROSS its wall line. The scan is
 *    local so, on a floor-view map, the east wall of one room is not made full by the next room further east, and a
 *    door gap along a camera-side wall never lifts its flanks; maps without a wallMask keep the Inc 1 rule (anything
 *    walkable beyond toward +x or +y);
 *  - each block is tagged with the room whose footprint holds it (else the room of an adjacent walkable tile; -1 on
 *    a map without room rects; diagnostics). The floor view puts in the sorted layer the blocks the camera view meets
 *    (map/sparsePlan.ts "sorted-layer activation"), not a room set.
 *
 * On the M1 arena (one tile thick perimeter, single-tile pillars) the plan is exactly the Inc 1 "every solid tile,
 * full when anything walkable lies beyond" set (pinned by render-walls).
 */
import { mapDungeonInfo } from '../../sim/dungeon/layout';
import type { MapData } from '../../sim/types';
import type { RoomRectLike } from './bounds';
import { staticSolid } from './staticSolid';

/** How far (tiles) a wall looks toward +x / +y for walkable ground before it counts as a camera-side stub. */
export const FRONT_SCAN = 3;

export interface WallTile {
  x: number; y: number;
  /** Full-height block (back wall) or short stub (camera side). */
  full: boolean;
  /** Room bucket (-1 when the map has no room rects). */
  roomId: number;
  /** Stable per-tile hash (texture variant). */
  hash: number;
}

export const tileHash = (x: number, y: number): number => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

/** Walkable for rendering: no static wall and a drawn floor. */
export function walkableAt(m: MapData, walls: Uint8Array, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= m.width || y >= m.height) return false;
  const i = y * m.width + x;
  return walls[i] === 0 && m.floor[i] !== 0;
}

/** Door-gap tiles: the gap runs along x (a door on an 'n' / 's' edge) or along y ('e' / 'w'). */
const GAP_ALONG_X = 1, GAP_ALONG_Y = 2;
const STEP = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/**
 * Door sockets and their outward lanes (map frame) of every door the map holds (chamber: its room's; floor: all),
 * tagged with the axis their wall line runs along. Empty for a map without dungeon info.
 */
export function doorGaps(m: MapData): Uint8Array {
  const out = new Uint8Array(m.width * m.height);
  const info = mapDungeonInfo(m);
  if (!info) return out;
  const walls = staticSolid(m);
  for (const room of info.layout.rooms) {
    if (info.roomId !== null && room.id !== info.roomId) continue;
    for (const d of room.doors) {
      const tag = d.edge === 'n' || d.edge === 's' ? GAP_ALONG_X : GAP_ALONG_Y;
      const [sx, sy] = STEP[d.edge];
      for (const t of d.tiles) {
        let x = t.x - info.origin.x, y = t.y - info.origin.y;
        while (walkableAt(m, walls, x, y)) { out[y * m.width + x] = tag; x += sx; y += sy; }
      }
    }
  }
  return out;
}

function roomAt(rooms: readonly RoomRectLike[], x: number, y: number): number {
  for (const r of rooms) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r.roomId;
  return -1;
}

/** The wall blocks of a map, row-major. */
export function planWalls(m: MapData, rooms: readonly RoomRectLike[] = mapDungeonInfo(m)?.rooms ?? []): WallTile[] {
  const walls = staticSolid(m);
  const out: WallTile[] = [];
  const W = m.width, H = m.height;
  const gaps = doorGaps(m);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (walls[y * W + x] !== 1) continue;
      let edge = false, adjRoom = -1;
      for (let dy = -1; dy <= 1 && !edge; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx || dy) && walkableAt(m, walls, x + dx, y + dy)) {
            edge = true;
            if (rooms.length) adjRoom = roomAt(rooms, x + dx, y + dy);
            break;
          }
        }
      }
      if (!edge) continue;
      let full = false;
      if (m.wallMask) {
        // Ossuary: full only with ground in front, judged locally (+x / +y within FRONT_SCAN, or the +x+y diagonal);
        // a door gap counts only across its wall line, never along it, so the flanks of a camera-side door stay stubs.
        full = walkableAt(m, walls, x + 1, y + 1) && gaps[(y + 1) * W + x + 1] === 0;
        for (let k = 1; k <= FRONT_SCAN && !full; k++) {
          full = (walkableAt(m, walls, x + k, y) && gaps[y * W + x + k] !== GAP_ALONG_X)
            || (walkableAt(m, walls, x, y + k) && gaps[(y + k) * W + x] !== GAP_ALONG_Y);
        }
      } else {
        // Maps without a wall mask (lab, courtyard, probe) keep the Inc 1 rule: anything walkable beyond.
        for (let k = 1; !full && (x + k < W || y + k < H); k++) full = walkableAt(m, walls, x + k, y) || walkableAt(m, walls, x, y + k);
      }
      const own = rooms.length ? roomAt(rooms, x, y) : -1;
      out.push({ x, y, full, roomId: own >= 0 ? own : adjRoom, hash: tileHash(x, y) });
    }
  }
  return out;
}
