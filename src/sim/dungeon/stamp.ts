/**
 * Stamping a DungeonLayout into MapData (SPEC §6.5, §6.10): `roomMap` (chamber presentation, one World per room) and
 * `floorMap` (floor presentation, one World per floor). Owner: stream B. Pure and deterministic: every call returns a
 * NEW MapData with identical content.
 *
 * Template stamp (Inc 2): each room's (template, orientation) from the registry (content/dungeons/ossuary/rooms) is
 * centred in its footprint (cells × 16 tiles). Template outside → rock; `#` → wall; every other character → floor (the
 * ritual slate `,` is floor variant 5, others 1..4 seeded from `layout.hash` and the FLOOR tile, so a chamber and the
 * floor view paint a tile alike). Door slots used by a PlacedDoor stay open and get a 2-wide lane outward to the
 * footprint edge (a chamber also through its 1-tile border to the map edge); unused slots are walled. Props (`O B G R X
 * Y n u v k f i p`) become PropDefs at their tile centres; `B`, `v` and `*` become lights. `playerSpawn` = the entry `@`,
 * else the free tile nearest the room centre; `enemySpawns` = the spawn sockets.
 *
 * Rooms whose `templateId` is not in the registry (the authored fallback floors' 'oss.fixture.*', SPEC §6.5 step 10) keep
 * the Inc 2 W0 RECTANGLE STAMP: rock ring at offset 0 / last, wall ring at 1 / last − 1, a 12 × 12 interior per cell,
 * each PlacedDoor's two socket tiles open with a 2-wide lane through the rock ring, one light per cell centre.
 *
 * Tile encoding (D reads it through `staticSolid`): wall / rock → wallMask 1, solid 1; rock has floor 0, a wall a floor
 * variant 1..4; walkable → wallMask 0, solid 0, floor 1..5. `wallMask` = the static walls (door tiles are floor); `solid`
 * = a copy (every door open: the director seals by setting `solid` on door tiles and calls `invalidateRoutes(map)`).
 * Theme 'ossuary'; `ambientColor` = OSSUARY_THEME.ambient for every room (the renderer dims unlit rooms from their tag).
 */
import { hash32, hashString } from '../../core/rng';
import { ossuaryRoom } from '../../content/dungeons/ossuary/rooms';
import { OSSUARY_THEME } from '../../content/dungeons/ossuary/theme';
import type { LightDef, MapData, PropDef, PropKind, Vec2 } from '../types';
import { MAP_BORDER, floorSize, registerDungeonMap, roomFootprint, roomOf, roomOrigin, type MapRoomRect, type TileRect } from './layout';
import { TILE_FLOOR, TILE_OUTSIDE, parsedVariant } from './template';
import type { DungeonLayout, RoomInstance } from './types';

/** Floor variants of walkable tiles (1..FLOOR_VARIANTS); 5 is the ritual slate (template ','). */
export const FLOOR_VARIANTS = 4;
export const FLOOR_SLATE = 5;

const STEP: Readonly<Record<'n' | 'e' | 's' | 'w', Vec2>> = { n: { x: 0, y: -1 }, s: { x: 0, y: 1 }, e: { x: 1, y: 0 }, w: { x: -1, y: 0 } };

/** Kinds a random theme prop `p` resolves to (seeded per tile). */
const RANDOM_PROPS: readonly PropKind[] = ['bonepile', 'rubble', 'bones', 'gravestone'];

function blankMap(width: number, height: number): MapData {
  const n = width * height;
  const wallMask = new Uint8Array(n).fill(1);
  return {
    width, height, solid: new Uint8Array(n), floor: new Uint8Array(n), props: [], lights: [], theme: 'ossuary',
    wallMask, ambientColor: OSSUARY_THEME.ambient, playerSpawn: { x: width / 2, y: height / 2 }, enemySpawns: [],
  };
}

const variant = (seed: number, fx: number, fy: number): number => 1 + (hash32(seed, fx, fy) % FLOOR_VARIANTS);

type Setter = (fx: number, fy: number, wall: boolean, floor: number) => void;

function setter(map: MapData, origin: Vec2): Setter {
  const mask = map.wallMask as Uint8Array;
  return (fx, fy, wall, floor) => {
    const x = fx - origin.x, y = fy - origin.y;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
    const i = y * map.width + x;
    mask[i] = wall ? 1 : 0;
    map.floor[i] = floor;
  };
}

/** Carve a 2-wide lane outward from each tile of `d` until it leaves `fp` (+ `extra` tiles beyond, chamber border). */
function carveLane(set: Setter, seed: number, d: RoomInstance['doors'][number], fp: TileRect, extra: number): void {
  const s = STEP[d.edge];
  for (const t of d.tiles) {
    let x = t.x + s.x, y = t.y + s.y;
    let beyond = 0;
    for (let guard = 0; guard < 40; guard++) {
      const inside = x >= fp.x0 && x < fp.x1 && y >= fp.y0 && y < fp.y1;
      if (!inside) { if (beyond >= extra) break; beyond++; }
      set(x, y, false, variant(seed, x, y));
      x += s.x; y += s.y;
    }
  }
}

/** W0 rectangle stamp (the authored fallback floors). */
function stampRect(set: Setter, room: RoomInstance, fp: TileRect, seed: number, laneToEdge: boolean): void {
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

/** W0: one light per cell centre of a room (map frame). */
function rectLights(room: RoomInstance, fp: TileRect, origin: Vec2): LightDef[] {
  const out: LightDef[] = [];
  for (let i = 0; i < room.cells.w; i++) {
    for (let j = 0; j < room.cells.h; j++) {
      const cx = fp.x0 + (i + 0.5) * ((fp.x1 - fp.x0) / room.cells.w), cy = fp.y0 + (j + 0.5) * ((fp.y1 - fp.y0) / room.cells.h);
      out.push({ pos: { x: cx - origin.x, y: cy - origin.y }, z: 2.2, radius: 7, color: OSSUARY_THEME.ember, intensity: 0.7, flicker: true });
    }
  }
  return out;
}

/** Light of a template light source (brazier, candles, a bare light `*`). */
function lightOf(kind: PropKind | 'random' | null, pos: Vec2): LightDef {
  if (kind === 'brazier') return { pos, z: 1.1, radius: 6, color: OSSUARY_THEME.ember, intensity: 1, flicker: true };
  if (kind === 'candles') return { pos, z: 0.4, radius: 3.5, color: OSSUARY_THEME.ember, intensity: 0.6, flicker: true };
  return { pos, z: 2, radius: 5, color: OSSUARY_THEME.ember, intensity: 0.7, flicker: true };
}

/** Stamp one template room into `map` (map (0, 0) = floor tile `origin`). Returns false for a non-registry template. */
function stampTemplate(map: MapData, origin: Vec2, room: RoomInstance, fp: TileRect, seed: number, chamber: boolean): boolean {
  const src = ossuaryRoom(room.templateId);
  if (!src) return false;
  const set = setter(map, origin);
  const t = parsedVariant(src, room.rot, room.mirror);
  const ox = fp.x0 + ((fp.x1 - fp.x0) - t.w) / 2, oy = fp.y0 + ((fp.y1 - fp.y0) - t.h) / 2;
  for (let y = 0; y < t.h; y++) {
    for (let x = 0; x < t.w; x++) {
      const i = y * t.w + x, fx = ox + x, fy = oy + y;
      const k = t.tiles[i];
      if (k === TILE_OUTSIDE) set(fx, fy, true, 0);
      else if (k === TILE_FLOOR) set(fx, fy, false, t.floorVariant[i] === FLOOR_SLATE ? FLOOR_SLATE : variant(seed, fx, fy));
      else set(fx, fy, true, variant(seed, fx, fy));
    }
  }
  // Wall every slot no door uses; open the lanes of the used ones.
  const used = new Set(room.doors.map((d) => `${d.tiles[0].x},${d.tiles[0].y}`));
  for (const s of t.slots) {
    const a = { x: ox + s.tiles[0].x, y: oy + s.tiles[0].y }, b = { x: ox + s.tiles[1].x, y: oy + s.tiles[1].y };
    if (!used.has(`${a.x},${a.y}`)) { set(a.x, a.y, true, variant(seed, a.x, a.y)); set(b.x, b.y, true, variant(seed, b.x, b.y)); }
  }
  for (const d of room.doors) carveLane(set, seed, d, fp, chamber ? MAP_BORDER : 0);
  // Props and lights (map frame).
  const propAt = new Map<number, PropKind | 'random'>();
  for (const p of t.props) {
    const fx = ox + p.x, fy = oy + p.y;
    propAt.set(p.y * t.w + p.x, p.kind);
    const kind: PropKind = p.kind === 'random' ? RANDOM_PROPS[hash32(seed, fx, fy, 7) % RANDOM_PROPS.length] : p.kind;
    const prop: PropDef = {
      id: map.props.length, kind, pos: { x: fx + 0.5 - origin.x, y: fy + 0.5 - origin.y }, radius: p.radius, solid: p.solid,
      variant: hash32(seed, fx, fy, 3) % 4, rot: (hash32(seed, fx, fy, 5) % 4) * (Math.PI / 2),
    };
    map.props.push(prop);
  }
  for (const l of t.marks.light) {
    map.lights.push(lightOf(propAt.get(l.y * t.w + l.x) ?? null, { x: ox + l.x + 0.5 - origin.x, y: oy + l.y + 0.5 - origin.y }));
  }
  return true;
}

/** Stamp one room (template, else the W0 rectangle). */
function stampRoom(map: MapData, origin: Vec2, room: RoomInstance, fp: TileRect, seed: number, chamber: boolean): void {
  if (stampTemplate(map, origin, room, fp, seed, chamber)) return;
  stampRect(setter(map, origin), room, fp, seed, chamber);
  map.lights.push(...rectLights(room, fp, origin));
}

const toMap = (p: Vec2, origin: Vec2): Vec2 => ({ x: p.x - origin.x, y: p.y - origin.y });

/** The walkable tile centre nearest `p` (map frame) that no solid prop covers, searching outward in rings. */
export function nearestFreeTile(map: MapData, p: Vec2): Vec2 {
  const px = Math.floor(p.x), py = Math.floor(p.y);
  const blocked = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height || map.solid[y * map.width + x] !== 0) return true;
    for (const pr of map.props) if (pr.solid && Math.hypot(pr.pos.x - (x + 0.5), pr.pos.y - (y + 0.5)) < pr.radius + 0.5) return true;
    return false;
  };
  for (let r = 0; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (!blocked(px + dx, py + dy)) return { x: px + dx + 0.5, y: py + dy + 0.5 };
      }
    }
  }
  return { x: p.x, y: p.y };
}

/** The room's arrival point for 'entry' (its `@`), else its free centre (floor frame in, map frame out). */
function roomSpawn(map: MapData, room: RoomInstance, fp: TileRect, origin: Vec2): Vec2 {
  if (room.entryPoint) return toMap(room.entryPoint, origin);
  const c = toMap({ x: (fp.x0 + fp.x1) / 2, y: (fp.y0 + fp.y1) / 2 }, origin);
  // The W0 rectangle rooms (authored fallback) keep their exact centre (an open 12 × 12 interior).
  return ossuaryRoom(room.templateId) ? nearestFreeTile(map, c) : c;
}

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
  map.playerSpawn = roomSpawn(map, room, fp, origin);
  map.enemySpawns = room.spawns.map((s) => toMap(s.pos, origin));
  const rect: MapRoomRect = { roomId, x: MAP_BORDER, y: MAP_BORDER, w: fp.x1 - fp.x0, h: fp.y1 - fp.y0 };
  registerDungeonMap(map, { layout, presentation: 'chamber', roomId, origin, rooms: [rect] });
  return map;
}

/**
 * The whole floor as one MapData (floor presentation, SPEC §6.1, §6.10): `16 · cellsW + 2` × `16 · cellsH + 2` tiles,
 * every room (the secret included) stamped at its floor position, door lanes joined at the shared cell edges. Registers
 * the side tables (presentation 'floor', `roomId` null, origin (0, 0), every footprint). `playerSpawn` = the entry's `@`.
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
    for (const s of room.spawns) map.enemySpawns.push({ x: s.pos.x, y: s.pos.y });
    rects.push({ roomId: room.id, x: fp.x0, y: fp.y0, w: fp.x1 - fp.x0, h: fp.y1 - fp.y0 });
  }
  map.solid.set(map.wallMask as Uint8Array);
  const entry = roomOf(layout, layout.entry);
  map.playerSpawn = roomSpawn(map, entry, roomFootprint(layout, entry.id), origin);
  registerDungeonMap(map, { layout, presentation: 'floor', roomId: null, origin, rooms: rects });
  return map;
}
