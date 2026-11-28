/**
 * Bake-probe inputs (pure, DOM-free; tests/render-probe.test.ts). Owner: stream D. SPEC §9 (Inc 1 chamber probe).
 *
 *  - `probeChamberMap()`: the synthetic 28 × 28 chamber the probe bakes through today's MapView (built here, not by
 *    the generator): perimeter walls, mixed flagstones, a slate ritual patch, pillars, braziers, graves and bones.
 *  - `sparseFloorChunks()`: the extrapolation input of the Inc 2 floor view: a 13-room floor (11 rooms of 1 × 1
 *    cells and two of 2 × 1, 18-tile cells on a 20-tile pitch) and the 512 pt chunks intersecting each room rect
 *    dilated by 2 tiles (SPEC §6.10 "sparse chunk set"); the entry room + its neighbours is what bakes behind the
 *    floor fade. [Inc 1: the committed fixture layouts are Inc 2 (B, tests/fixtures/layouts/**), and render may not
 *    import tests, so this synthetic layout stands in; the label says "extrapolated".]
 */
import { Rng } from '../../core/rng';
import type { MapData, PropDef, PropKind } from '../../sim/types';
import { ISO_X, ISO_Y } from '../constants';

export const CHAMBER_SIZE = 28;
/** Floor-view chunk edge (points) and the dilation of room rects (tiles), SPEC §6.10. */
export const SPARSE_CHUNK_PT = 512;
export const SPARSE_DILATE = 2;

export function probeChamberMap(): MapData {
  const W = CHAMBER_SIZE, H = CHAMBER_SIZE;
  const solid = new Uint8Array(W * H);
  const floor = new Uint8Array(W * H);
  const rng = new Rng('hc-probe-chamber');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    floor[i] = 1 + rng.int(0, 3);
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) solid[i] = 1;
  }
  for (let y = 11; y <= 16; y++) for (let x = 11; x <= 16; x++) if (Math.hypot(x + 0.5 - 14, y + 0.5 - 14) < 3.2) floor[y * W + x] = 5;
  let id = 1;
  const props: PropDef[] = [];
  const prop = (kind: PropKind, x: number, y: number, variant = 0, radius = 0.4, isSolid = true): void => {
    props.push({ id: id++, kind, pos: { x, y }, radius, solid: isSolid, variant, rot: rng.range(0, Math.PI * 2) });
  };
  for (const [x, y] of [[7, 7], [21, 7], [7, 21], [21, 21]] as const) prop('pillar', x + 0.5, y + 0.5, (x + y) % 2, 0.55);
  for (const [x, y] of [[10, 14], [18, 14], [14, 10], [14, 18]] as const) prop('brazier', x + 0.5, y + 0.5, 0, 0.35);
  for (let i = 0; i < 6; i++) prop('gravestone', 3 + i * 4 + 0.5, 3.5, i);
  for (let i = 0; i < 10; i++) prop('bones', rng.range(2, 26), rng.range(2, 26), i, 0.3, false);
  for (let i = 0; i < 4; i++) prop('rubble', rng.range(3, 25), rng.range(22, 25), i, 0.35);
  return {
    width: W, height: H, solid, floor, props,
    lights: [{ pos: { x: 14, y: 14 }, z: 2, radius: 10, color: 0xffb070, intensity: 0.8, flicker: true }],
    theme: 'ashen_crypt', ambientColor: 0x2a2224, playerSpawn: { x: 14, y: 20 }, enemySpawns: [],
  };
}

/** A world-tile rect. */
export interface TileRect { x0: number; y0: number; x1: number; y1: number }

/** The 13 rooms of the synthetic floor (tile rects) and the index of the entry room. */
export function sparseFloorRooms(): { rooms: TileRect[]; entry: number; cells: { c: number; r: number; w: number }[] } {
  const PITCH = 20, CELL = 18;
  // (column, row, width in cells); a connected branching floor of 13 rooms, two of them 2 × 1.
  const cells = [
    { c: 0, r: 0, w: 1 }, { c: 1, r: 0, w: 1 }, { c: 2, r: 0, w: 2 }, { c: 4, r: 0, w: 1 },
    { c: 0, r: 1, w: 1 }, { c: 2, r: 1, w: 1 }, { c: 4, r: 1, w: 1 },
    { c: 1, r: 2, w: 1 }, { c: 2, r: 2, w: 1 }, { c: 3, r: 2, w: 1 },
    { c: 1, r: 3, w: 1 }, { c: 2, r: 3, w: 2 }, { c: 4, r: 3, w: 1 },
  ];
  const rooms = cells.map((k) => ({ x0: k.c * PITCH + 1, y0: k.r * PITCH + 1, x1: k.c * PITCH + 1 + CELL + (k.w - 1) * PITCH, y1: k.r * PITCH + 1 + CELL }));
  return { rooms, entry: 0, cells };
}

/** Rooms sharing a cell edge with room `i` (grid neighbours). */
export function neighbours(cells: readonly { c: number; r: number; w: number }[], i: number): number[] {
  const a = cells[i];
  const out: number[] = [];
  cells.forEach((b, j) => {
    if (j === i) return;
    const ax0 = a.c, ax1 = a.c + a.w, bx0 = b.c, bx1 = b.c + b.w;
    const sameRow = a.r === b.r && (ax1 === bx0 || bx1 === ax0);
    const adjRow = Math.abs(a.r - b.r) === 1 && ax0 < bx1 && bx0 < ax1;
    if (sameRow || adjRow) out.push(j);
  });
  return out;
}

/** Separating-axis test: iso-plane rect [u0, u1] × [v0, v1] against the iso rhombus of a world rect. */
export function isoRectHitsTiles(u0: number, v0: number, u1: number, v1: number, r: TileRect): boolean {
  const P = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map(([x, y]) => [(x - y) * ISO_X, (x + y) * ISO_Y]);
  const Q = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const axes = [[1, 0], [0, 1], [ISO_Y, ISO_X], [-ISO_Y, ISO_X]];
  for (const [ax, ay] of axes) {
    let pmin = Infinity, pmax = -Infinity, qmin = Infinity, qmax = -Infinity;
    for (const [x, y] of P) { const d = x * ax + y * ay; pmin = Math.min(pmin, d); pmax = Math.max(pmax, d); }
    for (const [x, y] of Q) { const d = x * ax + y * ay; qmin = Math.min(qmin, d); qmax = Math.max(qmax, d); }
    if (pmax < qmin || qmax < pmin) return false;
  }
  return true;
}

/** Distinct 512 pt chunks (grid-aligned at the iso origin) touching any of the rooms, each dilated by 2 tiles. */
export function chunksForRooms(rooms: readonly TileRect[]): number {
  const seen = new Set<string>();
  for (const r0 of rooms) {
    const r = { x0: r0.x0 - SPARSE_DILATE, y0: r0.y0 - SPARSE_DILATE, x1: r0.x1 + SPARSE_DILATE, y1: r0.y1 + SPARSE_DILATE };
    const us = [r.x0 - r.y1, r.x1 - r.y0].map((d) => d * ISO_X), vs = [r.x0 + r.y0, r.x1 + r.y1].map((d) => d * ISO_Y);
    const cu0 = Math.floor(us[0] / SPARSE_CHUNK_PT), cu1 = Math.floor(us[1] / SPARSE_CHUNK_PT);
    const cv0 = Math.floor(vs[0] / SPARSE_CHUNK_PT), cv1 = Math.floor(vs[1] / SPARSE_CHUNK_PT);
    for (let cv = cv0; cv <= cv1; cv++) for (let cu = cu0; cu <= cu1; cu++) {
      const u = cu * SPARSE_CHUNK_PT, v = cv * SPARSE_CHUNK_PT;
      if (isoRectHitsTiles(u, v, u + SPARSE_CHUNK_PT, v + SPARSE_CHUNK_PT, r)) seen.add(`${cu},${cv}`);
    }
  }
  return seen.size;
}

/** Tiles of the rooms, each dilated by 2 (what a sparse bake composes). */
export function roomTiles(rooms: readonly TileRect[]): number {
  let n = 0;
  for (const r of rooms) n += (r.x1 - r.x0 + SPARSE_DILATE * 2) * (r.y1 - r.y0 + SPARSE_DILATE * 2);
  return n;
}

/** Chunk and tile counts of the synthetic 13-room floor: every room, and the entry room with its neighbours. */
export function sparseFloorChunks(): { rooms: number; all: number; entry: number; entryRooms: number; allTiles: number; entryTiles: number } {
  const f = sparseFloorRooms();
  const near = [f.entry, ...neighbours(f.cells, f.entry)].map((i) => f.rooms[i]);
  return {
    rooms: f.rooms.length, all: chunksForRooms(f.rooms), entry: chunksForRooms(near), entryRooms: near.length,
    allTiles: roomTiles(f.rooms), entryTiles: roomTiles(near),
  };
}

/** Median of a list (0 for empty). */
export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
