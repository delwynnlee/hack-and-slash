/**
 * Floor map model (SPEC §7.2; R22: the "seen" rule is E's; pure, no DOM; tests/ui-floormap.test.ts). From F's
 * `FloorMapInput` (the layout, the visited / cleared rooms, the current room, whether the secret is revealed and the
 * Rare+ ground left per room) it decides what the pause menu's read-only map draws:
 *
 *  - a room is drawn when VISITED or SEEN: a door-edge neighbour of a visited room (derived, never saved). Unseen rooms
 *    are not drawn (no fog beyond "seen"). The secret room only once its trapdoor is revealed, then through its
 *    'secretLink' edge (a neighbour of its visited host room);
 *  - at its grid cell (cells, in grid units); cleared rooms filled, the current room outlined;
 *  - door markers on seen doors: the marker of the room beyond (skull elite, chest treasure, stair, flame font, the
 *    sealed Vigil gate on floor 3, "?" unknown for a room seen but not visited);
 *  - Rare+ ground loot left in a drawn room as one dot in the best rarity's colour;
 *  - doors between drawn rooms where one side is visited (no route drawing; the secret's link is a trapdoor and a
 *    ladder, not a door, so it is never drawn as one).
 */
import { FLOORS_PER_DESCENT } from '../../content/dungeons/ossuary/descents';
import type { DungeonLayout, RoomInstance } from '../../sim/dungeon/types';
import type { Rarity } from '../../sim/items/types';
import { roman } from '../hud/roomText';
import type { FloorMapInput } from '../types';

export type MapMarker = 'elite' | 'treasure' | 'stairs' | 'font' | 'gate' | 'boss' | 'secret' | 'unknown' | null;

export interface MapRoom {
  id: number;
  /** Grid cell box (grid units). */
  x: number; y: number; w: number; h: number;
  state: 'current' | 'cleared' | 'visited' | 'seen';
  /** Shown marker (null = none: a visited room with nothing to mark). */
  marker: MapMarker;
  /** Best Rare+ rarity on its ground, else null. */
  dot: Rarity | null;
  secret: boolean;
  /** Accessible name: "Chamber 4, elite, cleared". */
  label: string;
}

export interface MapDoor {
  /** Edge id. */
  id: number;
  a: number; b: number;
  /** Door centre in grid units. */
  x: number; y: number;
  vertical: boolean;
  kind: 'door' | 'secretLink';
}

export interface FloorMapModel {
  title: string;
  /** "Descent II · Floor 2 of 3 · 7 of 13 chambers cleared". */
  sub: string;
  cellsW: number; cellsH: number;
  rooms: MapRoom[];
  doors: MapDoor[];
  /** The legend entries that appear on this map, in order. */
  legend: { marker: Exclude<MapMarker, null> | 'dot'; text: string }[];
}

const RARITY_RANK: Readonly<Record<Rarity, number>> = { common: 0, magic: 1, rare: 2, set: 2, legendary: 3, mythic: 4 };
const RARE_PLUS = 2;

/** The ids of the rooms the map draws (R22): visited ∪ door-edge neighbours ∪ the revealed secret via its link. */
export function seenRooms(layout: DungeonLayout, visited: readonly number[], secretRevealed: boolean): Set<number> {
  const v = new Set(visited.filter((id) => secretRevealed || id !== layout.secret.roomId));
  const out = new Set(v);
  for (const e of layout.edges) {
    const isLink = e.kind === 'secretLink';
    if (isLink && !secretRevealed) continue;
    if (v.has(e.a)) out.add(e.b);
    if (v.has(e.b)) out.add(e.a);
  }
  if (!secretRevealed) out.delete(layout.secret.roomId);
  return out;
}

const MARKER_WORD: Readonly<Record<Exclude<MapMarker, null>, string>> = {
  elite: 'elite', treasure: 'treasure', stairs: 'stairs', font: 'Ichor Font', gate: 'the sealed Vigil gate', boss: 'the Vigil',
  secret: 'reliquary', unknown: 'unexplored',
};

function markerOf(r: RoomInstance, layout: DungeonLayout, visited: boolean): MapMarker {
  if (r.id === layout.secret.roomId) return 'secret';
  if (r.marker !== 'unknown') return r.marker;
  return visited ? null : 'unknown';
}

/** Door centre in grid units from the placed door's two tiles (floor frame: cell cx starts at tile 1 + 16 cx, R1). */
function doorPoint(layout: DungeonLayout, edgeId: number, a: number): { x: number; y: number; vertical: boolean } | null {
  const room = layout.rooms.find((r) => r.id === a);
  const d = room?.doors.find((x) => x.id === edgeId);
  if (!d) return null;
  const tx = (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5, ty = (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5;
  return { x: (tx - 1) / 16, y: (ty - 1) / 16, vertical: d.edge === 'e' || d.edge === 'w' };
}

/** Centre of the shared boundary of two rooms' boxes (fallback for links without a placed door). */
function between(a: RoomInstance, b: RoomInstance): { x: number; y: number; vertical: boolean } {
  const ax = a.cell.cx + a.cells.w / 2, ay = a.cell.cy + a.cells.h / 2, bx = b.cell.cx + b.cells.w / 2, by = b.cell.cy + b.cells.h / 2;
  return { x: (ax + bx) / 2, y: (ay + by) / 2, vertical: Math.abs(ax - bx) >= Math.abs(ay - by) };
}

export function floorMapModel(input: FloorMapInput): FloorMapModel {
  const { layout } = input;
  const visited = new Set(input.visited);
  visited.add(input.currentRoomId);
  const seen = seenRooms(layout, [...visited], input.secretRevealed);
  const cleared = new Set(input.cleared);
  const dots = new Map<number, Rarity>();
  for (const g of input.groundRare) {
    if (RARITY_RANK[g.rarity] < RARE_PLUS) continue;
    const cur = dots.get(g.roomId);
    if (!cur || RARITY_RANK[g.rarity] > RARITY_RANK[cur]) dots.set(g.roomId, g.rarity);
  }
  const rooms: MapRoom[] = [];
  for (const r of layout.rooms) {
    if (!seen.has(r.id)) continue;
    const isVisited = visited.has(r.id);
    const state: MapRoom['state'] = r.id === input.currentRoomId ? 'current' : cleared.has(r.id) ? 'cleared' : isVisited ? 'visited' : 'seen';
    const marker = markerOf(r, layout, isVisited);
    const secret = r.id === layout.secret.roomId;
    const words = [secret ? 'Reliquary' : r.id === layout.entry ? 'Entry' : 'Chamber', marker && marker !== 'unknown' && marker !== 'secret' ? MARKER_WORD[marker] : null,
      state === 'current' ? 'you are here' : state === 'cleared' ? 'cleared' : state === 'seen' ? 'seen through a door' : 'visited',
      dots.has(r.id) ? `${dots.get(r.id)} loot left` : null].filter(Boolean);
    rooms.push({
      id: r.id, x: r.cell.cx, y: r.cell.cy, w: r.cells.w, h: r.cells.h, state, marker, dot: dots.get(r.id) ?? null, secret,
      label: words.join(', '),
    });
  }
  const doors: MapDoor[] = [];
  for (const e of layout.edges) {
    if (!seen.has(e.a) || !seen.has(e.b)) continue;
    if (!visited.has(e.a) && !visited.has(e.b)) continue;
    if (e.kind === 'secretLink') continue;
    const ra = layout.rooms.find((r) => r.id === e.a), rb = layout.rooms.find((r) => r.id === e.b);
    if (!ra || !rb) continue;
    // Each side places its door inside its own footprint (a tile or two from the wall): the midpoint of the two sides
    // is the shared wall itself, for 1 × 1 and multi-cell rooms alike.
    const pa = doorPoint(layout, e.id, e.a), pb = doorPoint(layout, e.id, e.b);
    const p = (pa && pb ? { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, vertical: pa.vertical } : pa ?? pb) ?? between(ra, rb);
    doors.push({ id: e.id, a: e.a, b: e.b, x: p.x, y: p.y, vertical: p.vertical, kind: e.kind });
  }
  const regular = layout.rooms.filter((r) => r.id !== layout.secret.roomId && r.role !== 'boss');
  const clearedRegular = regular.filter((r) => cleared.has(r.id)).length;
  const present = new Set(rooms.map((r) => r.marker).filter((m): m is Exclude<MapMarker, null> => m !== null));
  const legend: FloorMapModel['legend'] = (['elite', 'treasure', 'font', 'stairs', 'gate', 'secret', 'unknown'] as const)
    .filter((m) => present.has(m)).map((m) => ({ marker: m, text: m === 'gate' ? 'Vigil gate' : m === 'unknown' ? 'unexplored' : m === 'font' ? 'font' : MARKER_WORD[m] }));
  if (dots.size > 0 && rooms.some((r) => r.dot)) legend.push({ marker: 'dot', text: 'loot left' });
  return {
    title: input.floorName,
    sub: `Descent ${roman(layout.descent)} · Floor ${layout.floor} of ${FLOORS_PER_DESCENT} · ${clearedRegular} of ${regular.length} chambers cleared`,
    cellsW: layout.cellsW, cellsH: layout.cellsH, rooms, doors, legend,
  };
}

/** Fit the grid into a box (px): the cell size and the offset that centres it. */
export function fitGrid(cellsW: number, cellsH: number, w: number, h: number, pad = 8): { cell: number; ox: number; oy: number } {
  const cell = Math.max(0, Math.floor(Math.min((w - 2 * pad) / Math.max(1, cellsW), (h - 2 * pad) / Math.max(1, cellsH))));
  return { cell, ox: Math.round((w - cell * cellsW) / 2), oy: Math.round((h - cell * cellsH) / 2) };
}
