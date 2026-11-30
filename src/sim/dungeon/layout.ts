/**
 * Dungeon map side tables and floor-frame geometry (SPEC §6.5, §6.10). Owner: stream B. Inc 2 W0 (lead): FINAL
 * signatures; the registration is real (`stamp.ts` registers every map it builds).
 *
 * Like `arenaLayout(map)`, a dungeon MapData carries no dungeon fields itself: `roomMap` / `floorMap` register a
 * `MapDungeonInfo` in a WeakMap keyed by the map, and readers (D's renderer: presentation, room rects, camera bounds,
 * door markers; B's targeting and floor-view room tracking; F's telemetry; A's per-room scatter) look it up here.
 * A map that was never registered (the lab, the courtyard arena, a probe map) returns `undefined` / -1 everywhere, so
 * every consumer keeps its M1 behaviour there.
 *
 * Frames (sim/dungeon/types.ts header): layout positions are FLOOR tile coordinates; `info.origin` is the floor tile
 * of the map's (0, 0) — `{ x: 0, y: 0 }` for a floor map, the room's footprint corner minus one tile for a chamber.
 */
import { OSSUARY_GRID } from '../../content/dungeons/ossuary/recipe';
import type { MapData, Vec2 } from '../types';
import type { DungeonLayout, PresentationMode, RoomInstance } from './types';

/** A room's footprint in a map's own tile frame (x1 / y1 exclusive). */
export interface MapRoomRect { roomId: number; x: number; y: number; w: number; h: number }

/** What a dungeon map is (registered by roomMap / floorMap). */
export interface MapDungeonInfo {
  layout: DungeonLayout;
  presentation: PresentationMode;
  /** Chamber: its room; floor: null. */
  roomId: number | null;
  /** Floor tile coordinates of this map's (0, 0). */
  origin: Vec2;
  /** Footprints of the rooms this map holds, in the map's frame (chamber: one; floor: every room incl. the secret). */
  rooms: readonly MapRoomRect[];
}

/** Floor-frame tile rectangle (x1 / y1 exclusive). */
export interface TileRect { x0: number; y0: number; x1: number; y1: number }

/** Tiles per cell side (content/dungeons/ossuary/recipe.ts; one source). */
export const CELL_TILES = OSSUARY_GRID.cellTiles;
/** Rock ring around the floor and around a chamber's footprint (tiles). */
export const MAP_BORDER = OSSUARY_GRID.border;

const infos = new WeakMap<MapData, MapDungeonInfo>();

/** Stamp side (B): attach `info` to `map`. Called by roomMap / floorMap; never by readers. */
export function registerDungeonMap(map: MapData, info: MapDungeonInfo): void {
  infos.set(map, info);
}

/** The layout a map was stamped from, or undefined (lab, courtyard, probe maps). */
export function dungeonLayout(map: MapData): DungeonLayout | undefined {
  return infos.get(map)?.layout;
}

/** The registered dungeon info of a map, or undefined. */
export function mapDungeonInfo(map: MapData): Readonly<MapDungeonInfo> | undefined {
  return infos.get(map);
}

/** The room whose footprint holds tile point (x, y) of `map` (map frame), or -1 (outside every room, unregistered map). */
export function roomIdAt(map: MapData, x: number, y: number): number {
  const info = infos.get(map);
  if (!info) return -1;
  for (const r of info.rooms) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r.roomId;
  return -1;
}

/** A room of a layout (throws RangeError for an unknown id). */
export function roomOf(layout: DungeonLayout, roomId: number): RoomInstance {
  const r = layout.rooms.find((x) => x.id === roomId);
  if (!r) throw new RangeError(`dungeon layout has no room ${roomId}`);
  return r;
}

/** A room's footprint in FLOOR tile coordinates. */
export function roomFootprint(layout: DungeonLayout, roomId: number): TileRect {
  const r = roomOf(layout, roomId);
  const x0 = MAP_BORDER + CELL_TILES * r.cell.cx, y0 = MAP_BORDER + CELL_TILES * r.cell.cy;
  return { x0, y0, x1: x0 + CELL_TILES * r.cells.w, y1: y0 + CELL_TILES * r.cells.h };
}

/** Floor tile of `roomMap(layout, roomId)`'s (0, 0): the footprint corner minus the 1-tile chamber border. */
export function roomOrigin(layout: DungeonLayout, roomId: number): Vec2 {
  const f = roomFootprint(layout, roomId);
  return { x: f.x0 - MAP_BORDER, y: f.y0 - MAP_BORDER };
}

/** Size of `floorMap(layout)` in tiles. */
export function floorSize(layout: Pick<DungeonLayout, 'cellsW' | 'cellsH'>): { width: number; height: number } {
  return { width: CELL_TILES * layout.cellsW + 2 * MAP_BORDER, height: CELL_TILES * layout.cellsH + 2 * MAP_BORDER };
}
