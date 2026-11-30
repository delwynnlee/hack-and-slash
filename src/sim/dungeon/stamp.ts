/**
 * Stamping a DungeonLayout into MapData (SPEC §6.5, §6.10): `roomMap` (chamber presentation, one World per room) and
 * `floorMap` (floor presentation, one World per floor). Owner: stream B.
 *
 * Inc 2 W0 (lead): final signatures with a deterministic RECTANGLE STAMP that ignores `templateId` (no templates
 * exist yet), so D (rock plan, walls, staticSolid, bake LRU, sparse floor bake, probe, preview scenes), F (chamber
 * worlds, transitions) and A / C (loot and resume in real chamber worlds) work from day 2. B replaces the body with the
 * template stamp; the frames, the side tables and the tile encoding below stay.
 *
 * W0 stamp, per room footprint (cells × 16 tiles, offsets from its corner): rock ring at offset 0 / last (solid,
 * wallMask, floor 0), wall ring at 1 / last − 1 (solid, wallMask, floor variant drawn under the wall), a 12 × 12
 * interior per cell (floor variants 1–4, seeded from `layout.hash` and the FLOOR tile, so a chamber and the floor view
 * paint the same tile alike), each PlacedDoor's two socket tiles open with a 2-wide lane through the rock ring (and, in
 * a chamber, through the 1-tile border to the map edge). Everything outside a footprint is rock. `wallMask` = the static
 * walls (door tiles are floor); `solid` = a copy (every door open: the director seals by setting `solid` on door tiles
 * and calls `invalidateRoutes(map)`). Theme 'ossuary', `ambientColor` = OSSUARY_THEME.ambient for every room (the
 * renderer dims unlit rooms from their tag), no props, one light per cell centre, `playerSpawn` = the room centre,
 * `enemySpawns` = the spawn sockets. Pure and deterministic: every call returns a NEW MapData with identical content.
 *
 * Tile encoding (D reads it through `staticSolid`): wall / rock → wallMask 1, solid 1; rock has floor 0, a wall a floor
 * variant 1..4; walkable → wallMask 0, solid 0, floor 1..4 (5 = ritual slate, from templates).
 */
import { hash32, hashString } from '../../core/rng';
import { OSSUARY_THEME } from '../../content/dungeons/ossuary/theme';
import type { LightDef, MapData, Vec2 } from '../types';
import { MAP_BORDER, floorSize, registerDungeonMap, roomFootprint, roomOf, roomOrigin, type MapRoomRect, type TileRect } from './layout';
import type { DungeonLayout, RoomInstance } from './types';

/** Floor variants of walkable tiles (1..FLOOR_VARIANTS); 5 is the ritual slate (template ','). */
export const FLOOR_VARIANTS = 4;
export const FLOOR_SLATE = 5;

const STEP: Readonly<Record<'n' | 'e' | 's' | 'w', Vec2>> = { n: { x: 0, y: -1 }, s: { x: 0, y: 1 }, e: { x: 1, y: 0 }, w: { x: -1, y: 0 } };

function blankMap(width: number, height: number): MapData {
  const n = width * height;
  const wallMask = new Uint8Array(n).fill(1);
  return {
    width, height, solid: new Uint8Array(n), floor: new Uint8Array(n), props: [], lights: [], theme: 'ossuary',
    wallMask, ambientColor: OSSUARY_THEME.ambient, playerSpawn: { x: width / 2, y: height / 2 }, enemySpawns: [],
  };
}

const variant = (seed: number, fx: number, fy: number): number => 1 + (hash32(seed, fx, fy) % FLOOR_VARIANTS);

/** Stamp one room footprint into `map` (whose (0, 0) is floor tile `origin`). */
function stampRoom(map: MapData, origin: Vec2, room: RoomInstance, fp: TileRect, seed: number, laneToEdge: boolean): void {
  const mask = map.wallMask as Uint8Array;
  const set = (fx: number, fy: number, wall: boolean, floor: number): void => {
    const x = fx - origin.x, y = fy - origin.y;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
    const i = y * map.width + x;
    mask[i] = wall ? 1 : 0;
    map.floor[i] = floor;
  };
  const w = fp.x1 - fp.x0, h = fp.y1 - fp.y0;
  for (let fy = fp.y0; fy < fp.y1; fy++) {
    for (let fx = fp.x0; fx < fp.x1; fx++) {
      const ox = fx - fp.x0, oy = fy - fp.y0;
      const rock = ox === 0 || oy === 0 || ox === w - 1 || oy === h - 1;
      const wall = !rock && (ox === 1 || oy === 1 || ox === w - 2 || oy === h - 2);
      set(fx, fy, rock || wall, rock ? 0 : variant(seed, fx, fy));
    }
  }
  for (const d of room.doors) {
    const s = STEP[d.edge];
    for (const t of d.tiles) {
      set(t.x, t.y, false, variant(seed, t.x, t.y));
      const lane = laneToEdge ? 2 : 1;
      for (let k = 1; k <= lane; k++) set(t.x + s.x * k, t.y + s.y * k, false, variant(seed, t.x + s.x * k, t.y + s.y * k));
    }
  }
}

/** One light per cell centre of a room (map frame). */
function roomLights(room: RoomInstance, fp: TileRect, origin: Vec2): LightDef[] {
  const out: LightDef[] = [];
  for (let i = 0; i < room.cells.w; i++) {
    for (let j = 0; j < room.cells.h; j++) {
      const cx = fp.x0 + (i + 0.5) * ((fp.x1 - fp.x0) / room.cells.w), cy = fp.y0 + (j + 0.5) * ((fp.y1 - fp.y0) / room.cells.h);
      out.push({ pos: { x: cx - origin.x, y: cy - origin.y }, z: 2.2, radius: 7, color: OSSUARY_THEME.ember, intensity: 0.7, flicker: true });
    }
  }
  return out;
}

const toMap = (p: Vec2, origin: Vec2): Vec2 => ({ x: p.x - origin.x, y: p.y - origin.y });

/**
 * The chamber MapData of one room (SPEC §6.5, §6.10): its footprint plus a 1-tile rock border (1 × 1 rooms 18 × 18
 * tiles, 2 × 1 rooms 34 × 18). Registers `dungeonLayout` / `mapDungeonInfo` (presentation 'chamber', `roomId`,
 * `origin` = the floor tile of the map's (0, 0)). RangeError for an unknown room id.
 */
export function roomMap(layout: DungeonLayout, roomId: number): MapData {
  const room = roomOf(layout, roomId);
  const fp = roomFootprint(layout, roomId);
  const origin = roomOrigin(layout, roomId);
  const map = blankMap(fp.x1 - fp.x0 + 2 * MAP_BORDER, fp.y1 - fp.y0 + 2 * MAP_BORDER);
  stampRoom(map, origin, room, fp, hashString(layout.hash), true);
  map.solid.set(map.wallMask as Uint8Array);
  map.lights = roomLights(room, fp, origin);
  map.playerSpawn = toMap({ x: (fp.x0 + fp.x1) / 2, y: (fp.y0 + fp.y1) / 2 }, origin);
  map.enemySpawns = room.spawns.map((s) => toMap(s.pos, origin));
  const rect: MapRoomRect = { roomId, x: MAP_BORDER, y: MAP_BORDER, w: fp.x1 - fp.x0, h: fp.y1 - fp.y0 };
  registerDungeonMap(map, { layout, presentation: 'chamber', roomId, origin, rooms: [rect] });
  return map;
}

/**
 * The whole floor as one MapData (floor presentation, SPEC §6.1, §6.10): `16 · cellsW + 2` × `16 · cellsH + 2` tiles,
 * every room (the secret included) stamped at its floor position, door lanes joined. Registers the side tables
 * (presentation 'floor', `roomId` null, origin (0, 0), every footprint). `playerSpawn` = the entry room's centre.
 */
export function floorMap(layout: DungeonLayout): MapData {
  const size = floorSize(layout);
  const map = blankMap(size.width, size.height);
  const origin = { x: 0, y: 0 };
  const seed = hashString(layout.hash);
  const rects: MapRoomRect[] = [];
  for (const room of layout.rooms) {
    const fp = roomFootprint(layout, room.id);
    stampRoom(map, origin, room, fp, seed, false);
    map.lights.push(...roomLights(room, fp, origin));
    for (const s of room.spawns) map.enemySpawns.push({ x: s.pos.x, y: s.pos.y });
    rects.push({ roomId: room.id, x: fp.x0, y: fp.y0, w: fp.x1 - fp.x0, h: fp.y1 - fp.y0 });
    if (room.id === layout.entry) map.playerSpawn = { x: (fp.x0 + fp.x1) / 2, y: (fp.y0 + fp.y1) / 2 };
  }
  map.solid.set(map.wallMask as Uint8Array);
  registerDungeonMap(map, { layout, presentation: 'floor', roomId: null, origin, rooms: rects });
  return map;
}
