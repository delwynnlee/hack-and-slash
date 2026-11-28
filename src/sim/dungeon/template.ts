/**
 * Room template parser and lint (SPEC §6.3–6.4; owner: stream B). Inc 1 ships the skeleton the Inc 2 generator
 * and `tests/dungeon-templates.test.ts` build on: the legend, rotation / mirror transforms, a parser into tile
 * grids and socket lists, the §6.4 lint rules, and the door-shape classes used by the coverage check (Inc 2).
 *
 * Coordinates are TILE coordinates of the (transformed) template: x = column, y = row, (0, 0) top-left. A tile's
 * centre is (x + 0.5, y + 0.5); the stamp (Inc 2) offsets them into the footprint.
 *
 * Legend (SPEC §6.3): `#` wall / rock · ` ` outside (solid rock, never 4-adjacent to floor) · everything else
 * is a floor tile, some with a socket or a prop: `.` floor · `,` ritual slate (floor variant 5) · `D` door
 * socket (exactly the 2 centre tiles of an edge) · `a`–`d` pack spawn groups · `E` elite anchor · `C` chest ·
 * `H` trapdoor candidate · `F` Ichor Font · `S` stairs · `L` ladder · `A` secret arrival · `T` tablet socket ·
 * `@` entry fallback · `Q` / `K` choir alcove / boss start · props `O` pillar, `B` brazier (+ light),
 * `G` gravestone, `R` rubble, `X` sarcophagus, `Y` statue, `n` banner, `k` bonepile, `f` coffins, `i` niche,
 * `*` light only, `p` random theme prop · `h` ash pit (top-left of 2 × 2, Inc 4).
 *
 * LEGEND CONFLICT (SPEC §6.3, reported to the lead): the SPEC gives `b` to both spawn group b and bones, and `c`
 * to both spawn group c and candles. Spawn groups win here (`a`–`d` are sockets the generator and the lint
 * need); bones and candles have no template character until the lead assigns them.
 *
 * Pure (no world, no RNG); the transforms are exact (no floats).
 */
import type { PropKind, RoomRole, Vec2 } from '../types';
import type { RoomTemplateSrc } from './types';

export type DoorEdge = 'n' | 'e' | 's' | 'w';
export const DOOR_EDGES: readonly DoorEdge[] = ['n', 'e', 's', 'w'];
export type Rot = 0 | 1 | 2 | 3;

/** Tile classes of a parsed template. */
export const TILE_OUTSIDE = 0, TILE_WALL = 1, TILE_FLOOR = 2;

/** Socket marks (non-prop floor characters). */
export type MarkKind =
  | 'door' | 'spawn' | 'elite' | 'chest' | 'trapdoor' | 'font' | 'stairs' | 'ladder' | 'arrival' | 'tablet'
  | 'entry' | 'choir' | 'bossStart' | 'ashPit' | 'light';

interface PropLegend { kind: PropKind | 'random'; radius: number; solid: boolean; light: boolean }

/** Props: radius and solidity as the M1 arena authors them (`createArenaMap`); `p` resolves per theme at stamp time. */
export const PROP_LEGEND: Readonly<Record<string, PropLegend>> = {
  O: { kind: 'pillar', radius: 0.8, solid: true, light: false },
  B: { kind: 'brazier', radius: 0.35, solid: true, light: true },
  G: { kind: 'gravestone', radius: 0.35, solid: true, light: false },
  R: { kind: 'rubble', radius: 0.5, solid: false, light: false },
  X: { kind: 'sarcophagus', radius: 0.8, solid: true, light: false },
  Y: { kind: 'statue', radius: 0.6, solid: true, light: false },
  n: { kind: 'banner', radius: 0.3, solid: false, light: false },
  // Lead ruling (B request 1, Inc 1): SPEC §6.3 gave 'b' / 'c' to bones / candles AND to spawn groups b / c; the
  // spawn groups keep 'a'–'d', bones are 'u' and candles 'v'.
  u: { kind: 'bones', radius: 0.4, solid: false, light: false },
  v: { kind: 'candles', radius: 0.25, solid: false, light: true },
  k: { kind: 'bonepile', radius: 0.5, solid: false, light: false },
  f: { kind: 'coffins', radius: 0.7, solid: true, light: false },
  i: { kind: 'niche', radius: 0.5, solid: true, light: false },
  // A random theme prop counts as solid with a pillar-like footprint for the lint (the conservative reading).
  p: { kind: 'random', radius: 0.6, solid: true, light: false },
};

/** Socket characters → mark kind (the spawn groups `a`–`d` are listed in SPAWN_CHARS). */
export const MARK_LEGEND: Readonly<Record<string, Exclude<MarkKind, 'spawn'>>> = {
  D: 'door', E: 'elite', C: 'chest', H: 'trapdoor', F: 'font', S: 'stairs', L: 'ladder',
  A: 'arrival', T: 'tablet', '@': 'entry', Q: 'choir', K: 'bossStart', h: 'ashPit', '*': 'light',
};

/** Pack spawn groups. */
export const SPAWN_CHARS = 'abcd';
const PLAIN_FLOOR = '.,';
/** Every legal template character. */
export const TEMPLATE_CHARS: ReadonlySet<string> = new Set([
  '#', ' ', ...PLAIN_FLOOR, ...SPAWN_CHARS, ...Object.keys(PROP_LEGEND), ...Object.keys(MARK_LEGEND),
]);

export interface TemplateProp { ch: string; kind: PropKind | 'random'; x: number; y: number; radius: number; solid: boolean; light: boolean }
export interface TemplateSpawn { group: 'a' | 'b' | 'c' | 'd'; x: number; y: number }

/** One (template, orientation) parsed into tiles and sockets. */
export interface ParsedTemplate {
  id: string;
  rot: Rot; mirror: boolean;
  /** Width and height in tiles (after the transform). */
  w: number; h: number;
  /** Footprint cells after the transform (w and h swap on odd rotations). */
  cells: { w: number; h: number };
  roles: readonly RoomRole[];
  /** The transformed rows. */
  rows: readonly string[];
  /** Per tile (y * w + x): TILE_OUTSIDE / TILE_WALL / TILE_FLOOR. */
  tiles: Uint8Array;
  /** Per tile: 5 for ritual slate, 1 for any other floor, 0 for walls and outside. */
  floorVariant: Uint8Array;
  /** Door sockets by edge (the two tiles of each door-capable edge, in reading order). */
  doors: Partial<Record<DoorEdge, readonly [Vec2, Vec2]>>;
  /** Every 'D' tile (lint: each must belong to a door of `doors`). */
  doorTiles: Vec2[];
  spawns: TemplateSpawn[];
  marks: Record<Exclude<MarkKind, 'door' | 'spawn'>, Vec2[]>;
  props: TemplateProp[];
}

// ───────────────────────────── transforms ─────────────────────────────

/** Mirror left ↔ right (column x → w − 1 − x). */
export function mirrorRows(rows: readonly string[]): string[] {
  return rows.map((r) => [...r].reverse().join(''));
}

/** Rotate 90° clockwise once: new[y][x] = old[h − 1 − x][y]; the width and height swap. */
export function rotateRows(rows: readonly string[]): string[] {
  const h = rows.length, w = h > 0 ? rows[0].length : 0;
  const out: string[] = [];
  for (let y = 0; y < w; y++) {
    let line = '';
    for (let x = 0; x < h; x++) line += rows[h - 1 - x][y] ?? ' ';
    out.push(line);
  }
  return out;
}

/** Mirror first (if asked), then rotate `rot` quarter turns clockwise. */
export function transformRows(rows: readonly string[], rot: Rot, mirror: boolean): string[] {
  let out = mirror ? mirrorRows(rows) : rows.slice();
  for (let k = 0; k < rot; k++) out = rotateRows(out);
  return out;
}

/** Where a door edge goes under the same transform (mirror first, then clockwise turns). */
export function transformEdge(e: DoorEdge, rot: Rot, mirror: boolean): DoorEdge {
  let i = DOOR_EDGES.indexOf(e);
  if (mirror && (e === 'e' || e === 'w')) i = (i + 2) % 4;
  return DOOR_EDGES[(i + rot) % 4];
}

/** The orientations a template allows (SPEC §6.3 `rotate` / `mirror`): 1, 2, 4 or 8 variants, identity first. */
export function templateVariants(src: Pick<RoomTemplateSrc, 'rotate' | 'mirror'>): { rot: Rot; mirror: boolean }[] {
  const rots: Rot[] = src.rotate ? [0, 1, 2, 3] : [0];
  const out: { rot: Rot; mirror: boolean }[] = [];
  for (const m of src.mirror ? [false, true] : [false]) for (const r of rots) out.push({ rot: r, mirror: m });
  return out;
}

// ───────────────────────────── parsing ─────────────────────────────

/** The two centre tiles of an edge of a w × h grid (w, h even). */
export function edgeCentre(e: DoorEdge, w: number, h: number): [Vec2, Vec2] {
  switch (e) {
    case 'n': return [{ x: w / 2 - 1, y: 0 }, { x: w / 2, y: 0 }];
    case 's': return [{ x: w / 2 - 1, y: h - 1 }, { x: w / 2, y: h - 1 }];
    case 'w': return [{ x: 0, y: h / 2 - 1 }, { x: 0, y: h / 2 }];
    case 'e': return [{ x: w - 1, y: h / 2 - 1 }, { x: w - 1, y: h / 2 }];
  }
}

/**
 * Parse one orientation of a template. Assumes the shape rules (rectangular, even dimensions); `lintTemplate`
 * reports a template that breaks them before parsing it. Unknown characters parse as walls.
 */
export function parseTemplate(src: RoomTemplateSrc, rot: Rot = 0, mirror = false): ParsedTemplate {
  const rows = transformRows(src.rows, rot, mirror);
  const h = rows.length, w = h > 0 ? rows[0].length : 0;
  const tiles = new Uint8Array(w * h);
  const floorVariant = new Uint8Array(w * h);
  const doorTiles: Vec2[] = [];
  const spawns: TemplateSpawn[] = [];
  const props: TemplateProp[] = [];
  const marks: ParsedTemplate['marks'] = {
    elite: [], chest: [], trapdoor: [], font: [], stairs: [], ladder: [], arrival: [], tablet: [], entry: [], choir: [],
    bossStart: [], ashPit: [], light: [],
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x] ?? '#';
      const i = y * w + x;
      if (ch === ' ') { tiles[i] = TILE_OUTSIDE; continue; }
      if (ch === '#' || !TEMPLATE_CHARS.has(ch)) { tiles[i] = TILE_WALL; continue; }
      tiles[i] = TILE_FLOOR;
      floorVariant[i] = ch === ',' ? 5 : 1;
      if (SPAWN_CHARS.includes(ch)) { spawns.push({ group: ch as TemplateSpawn['group'], x, y }); continue; }
      const prop = PROP_LEGEND[ch];
      if (prop) {
        props.push({ ch, kind: prop.kind, x, y, radius: prop.radius, solid: prop.solid, light: prop.light });
        if (prop.light) marks.light.push({ x, y });
        continue;
      }
      const m = MARK_LEGEND[ch];
      if (m === 'door') doorTiles.push({ x, y });
      else if (m) marks[m].push({ x, y });
    }
  }
  const doors: ParsedTemplate['doors'] = {};
  if (w % 2 === 0 && h % 2 === 0 && w >= 2 && h >= 2) {
    for (const e of DOOR_EDGES) {
      const [a, b] = edgeCentre(e, w, h);
      if (rows[a.y][a.x] === 'D' && rows[b.y][b.x] === 'D') doors[e] = [a, b];
    }
  }
  const odd = rot % 2 === 1;
  return {
    id: src.id, rot, mirror, w, h, cells: odd ? { w: src.cells.h, h: src.cells.w } : { w: src.cells.w, h: src.cells.h },
    roles: src.roles, rows, tiles, floorVariant, doors, doorTiles, spawns, marks, props,
  };
}

/** Door-capable edges of a parsed orientation, in n, e, s, w order. */
export function doorEdges(t: ParsedTemplate): DoorEdge[] {
  return DOOR_EDGES.filter((e) => t.doors[e] !== undefined);
}

export type DoorShape = 'none' | 'deadEnd' | 'straight' | 'corner' | 'T' | 'cross';

/** The coverage class of a set of door edges (SPEC §6.4): dead end, straight, corner, T or cross. */
export function doorShape(edges: readonly DoorEdge[]): DoorShape {
  const set = new Set(edges);
  switch (set.size) {
    case 0: return 'none';
    case 1: return 'deadEnd';
    case 2: return (set.has('n') && set.has('s')) || (set.has('e') && set.has('w')) ? 'straight' : 'corner';
    case 3: return 'T';
    default: return 'cross';
  }
}

// ───────────────────────────── lint (SPEC §6.4) ─────────────────────────────

/** Lint thresholds (SPEC §6.4). Distances in tiles (= u) between tile centres. */
export const TEMPLATE_LINT = {
  maxTilesPerCell: 16,
  spawnFromDoor: 4,
  spawnFromSolidProp: 1.8,
  eliteFromDoor: 4,
  /** Door lanes: 2 wide, this many tiles deep inward of the door tiles. */
  laneDepth: 2,
} as const;

const NEEDS_TRAPDOOR: ReadonlySet<RoomRole> = new Set<RoomRole>(['combat', 'transit', 'treasure']);
const ASCII = /^[\x20-\x7e]+$/;

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Inward unit step of an edge. */
function inward(e: DoorEdge): Vec2 {
  return e === 'n' ? { x: 0, y: 1 } : e === 's' ? { x: 0, y: -1 } : e === 'w' ? { x: 1, y: 0 } : { x: -1, y: 0 };
}

/** Tiles of every door lane (2 wide × laneDepth deep inward of the door tiles), as y * w + x indices. */
export function laneTiles(t: ParsedTemplate): Set<number> {
  const out = new Set<number>();
  for (const e of DOOR_EDGES) {
    const d = t.doors[e];
    if (!d) continue;
    const s = inward(e);
    for (const tile of d) {
      for (let k = 1; k <= TEMPLATE_LINT.laneDepth; k++) {
        const x = tile.x + s.x * k, y = tile.y + s.y * k;
        if (x >= 0 && y >= 0 && x < t.w && y < t.h) out.add(y * t.w + x);
      }
    }
  }
  return out;
}

/** 4-connected walkable regions of a parsed orientation (each region = its tile indices). */
export function walkableRegions(t: ParsedTemplate): number[][] {
  const seen = new Uint8Array(t.w * t.h);
  const regions: number[][] = [];
  for (let i = 0; i < t.tiles.length; i++) {
    if (t.tiles[i] !== TILE_FLOOR || seen[i]) continue;
    const region: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length > 0) {
      const j = stack.pop() as number;
      region.push(j);
      const x = j % t.w, y = (j - x) / t.w;
      const nb = [x > 0 ? j - 1 : -1, x < t.w - 1 ? j + 1 : -1, y > 0 ? j - t.w : -1, y < t.h - 1 ? j + t.w : -1];
      for (const k of nb) if (k >= 0 && !seen[k] && t.tiles[k] === TILE_FLOOR) { seen[k] = 1; stack.push(k); }
    }
    regions.push(region);
  }
  return regions;
}

/** Shape problems that stop parsing (rows, dimensions, characters). */
function shapeProblems(src: RoomTemplateSrc): string[] {
  const out: string[] = [];
  const rows = src.rows;
  if (rows.length === 0) return ['no rows'];
  const w = rows[0].length;
  if (rows.some((r) => r.length !== w)) out.push('rows are not rectangular');
  if (w % 2 !== 0 || rows.length % 2 !== 0) out.push(`dimensions ${w} x ${rows.length} are not even`);
  if (w > TEMPLATE_LINT.maxTilesPerCell * src.cells.w || rows.length > TEMPLATE_LINT.maxTilesPerCell * src.cells.h) {
    out.push(`${w} x ${rows.length} tiles exceed the ${src.cells.w} x ${src.cells.h} cell footprint`);
  }
  const bad = new Set<string>();
  for (const r of rows) for (const ch of r) if (!TEMPLATE_CHARS.has(ch)) bad.add(ch);
  if (bad.size > 0) out.push(`illegal characters ${[...bad].map((c) => JSON.stringify(c)).join(' ')}`);
  return out;
}

/** Problems of one parsed orientation (SPEC §6.4 rules). */
export function lintParsed(t: ParsedTemplate): string[] {
  const out: string[] = [];
  const at = (p: Vec2): string => `(${p.x},${p.y})`;
  // Door sockets: exactly the two centre tiles of an edge.
  const inDoor = new Set<string>();
  for (const e of DOOR_EDGES) { const d = t.doors[e]; if (d) for (const p of d) inDoor.add(`${p.x},${p.y}`); }
  for (const p of t.doorTiles) if (!inDoor.has(`${p.x},${p.y}`)) out.push(`door socket ${at(p)} is not one of the two centre tiles of an edge`);
  // One connected walkable region (so every door pair is connected).
  const regions = walkableRegions(t);
  if (regions.length === 0) out.push('no walkable tile');
  else if (regions.length > 1) out.push(`walkable area is split into ${regions.length} regions`);
  // Outside never 4-adjacent to floor.
  for (let y = 0; y < t.h; y++) {
    for (let x = 0; x < t.w; x++) {
      if (t.tiles[y * t.w + x] !== TILE_OUTSIDE) continue;
      const nb: [number, number][] = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
      if (nb.some(([nx, ny]) => nx >= 0 && ny >= 0 && nx < t.w && ny < t.h && t.tiles[ny * t.w + nx] === TILE_FLOOR)) {
        out.push(`outside tile (${x},${y}) touches floor`);
      }
    }
  }
  const doorCentres: Vec2[] = [];
  for (const e of DOOR_EDGES) { const d = t.doors[e]; if (d) for (const p of d) doorCentres.push(p); }
  const solid = t.props.filter((p) => p.solid);
  for (const s of t.spawns) {
    for (const d of doorCentres) {
      if (dist(s, d) < TEMPLATE_LINT.spawnFromDoor - 1e-9) { out.push(`spawn ${s.group} ${at(s)} is closer than ${TEMPLATE_LINT.spawnFromDoor} u to a door`); break; }
    }
    for (const p of solid) {
      if (dist(s, p) < TEMPLATE_LINT.spawnFromSolidProp - 1e-9) { out.push(`spawn ${s.group} ${at(s)} is closer than ${TEMPLATE_LINT.spawnFromSolidProp} u to a solid ${p.kind}`); break; }
    }
  }
  for (const e of t.marks.elite) {
    for (const d of doorCentres) {
      if (dist(e, d) < TEMPLATE_LINT.eliteFromDoor - 1e-9) { out.push(`elite anchor ${at(e)} is closer than ${TEMPLATE_LINT.eliteFromDoor} tiles to a door`); break; }
    }
  }
  const lanes = laneTiles(t);
  for (const [kind, list] of [['chest', t.marks.chest], ['trapdoor', t.marks.trapdoor], ['stairs', t.marks.stairs]] as const) {
    for (const p of list) if (lanes.has(p.y * t.w + p.x)) out.push(`${kind} ${at(p)} is inside a door lane`);
  }
  if (t.marks.light.length === 0) out.push('no light (B or *)');
  if (t.roles.some((r) => NEEDS_TRAPDOOR.has(r)) && t.marks.trapdoor.length === 0) out.push('a combat, transit or treasure template needs a trapdoor candidate (H)');
  return out;
}

/**
 * Every §6.4 problem of a template across all of its orientations (empty = clean). Shape problems (rows,
 * dimensions, characters, footprint, the ASCII id) are reported once; per-orientation problems carry
 * `[rot r, mirror m]`.
 */
export function lintTemplate(src: RoomTemplateSrc): string[] {
  const out: string[] = [];
  if (!ASCII.test(src.id)) out.push(`id ${JSON.stringify(src.id)} is not ASCII`);
  if (src.roles.length === 0) out.push('no roles');
  const shape = shapeProblems(src);
  if (shape.length > 0) return [...out, ...shape];
  for (const v of templateVariants(src)) {
    const t = parseTemplate(src, v.rot, v.mirror);
    for (const p of lintParsed(t)) out.push(`[rot ${v.rot}, mirror ${v.mirror ? 1 : 0}] ${p}`);
  }
  return out;
}
