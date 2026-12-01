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

/**
 * A door slot (Inc 2): the two door-socket tiles of one CELL-EDGE SEGMENT. A 1 × 1 template has at most one slot per
 * edge (k = 0): the two centre tiles of that edge. A 2 × 1 template (or a 1 × 2 after a quarter turn) has two slots on
 * each long edge, one per cell (k = 0 left / top, 1 right / bottom), each centred on its cell's edge segment, because
 * adjacent footprints connect at shared cell-edge centres (SPEC §6.1). Positions are template tiles; the template is
 * centred in its footprint, so the slot tiles of cell k on a horizontal edge are x = 16k + 7 − ox and 16k + 8 − ox with
 * ox = (16 · cells.w − w) / 2 (vertical edges alike).
 */
export interface DoorSlot { edge: DoorEdge; k: number; tiles: readonly [Vec2, Vec2] }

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
  /** Every door-capable cell-edge slot (Inc 2; equals `doors` for a 1 × 1 template), in n, e, s, w then k order. */
  slots: DoorSlot[];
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
  const cells = odd ? { w: src.cells.h, h: src.cells.w } : { w: src.cells.w, h: src.cells.h };
  const slots: DoorSlot[] = [];
  if (w % 2 === 0 && h % 2 === 0 && w >= 2 && h >= 2) {
    for (const s of slotCandidates(w, h, cells)) {
      const [a, b] = s.tiles;
      if (rows[a.y]?.[a.x] === 'D' && rows[b.y]?.[b.x] === 'D') slots.push(s);
    }
  }
  return {
    id: src.id, rot, mirror, w, h, cells, roles: src.roles, rows, tiles, floorVariant, doors, slots, doorTiles, spawns, marks, props,
  };
}

/** Tiles per footprint cell side (SPEC §6.1; the same 16 as content/dungeons/ossuary/recipe.ts OSSUARY_GRID.cellTiles). */
export const TEMPLATE_CELL_TILES = 16;

/**
 * Every possible door slot of a w × h template centred in a `cells` footprint (whether or not it holds 'D' tiles), in
 * n, e, s, w then k order. Slots outside the template (a template larger than its footprint) are skipped.
 */
export function slotCandidates(w: number, h: number, cells: { w: number; h: number }): DoorSlot[] {
  const out: DoorSlot[] = [];
  const ox = (TEMPLATE_CELL_TILES * cells.w - w) / 2, oy = (TEMPLATE_CELL_TILES * cells.h - h) / 2;
  const half = TEMPLATE_CELL_TILES / 2;
  for (const edge of DOOR_EDGES) {
    const horizontal = edge === 'n' || edge === 's';
    const n = horizontal ? cells.w : cells.h;
    for (let k = 0; k < n; k++) {
      const c = TEMPLATE_CELL_TILES * k + half - 1 - (horizontal ? ox : oy);
      let a: Vec2, b: Vec2;
      if (edge === 'n') { a = { x: c, y: 0 }; b = { x: c + 1, y: 0 }; }
      else if (edge === 's') { a = { x: c, y: h - 1 }; b = { x: c + 1, y: h - 1 }; }
      else if (edge === 'w') { a = { x: 0, y: c }; b = { x: 0, y: c + 1 }; }
      else { a = { x: w - 1, y: c }; b = { x: w - 1, y: c + 1 }; }
      if (c < 0 || c + 1 >= (horizontal ? w : h)) continue;
      out.push({ edge, k, tiles: [a, b] });
    }
  }
  return out;
}

/** Slot key used by the generator's required-door sets ('n0', 'e1' …). */
export const slotKey = (edge: DoorEdge, k: number): string => `${edge}${k}`;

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
  for (const slot of t.slots) {
    const s = inward(slot.edge);
    for (const tile of slot.tiles) {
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
  // Door sockets: exactly the two centre tiles of an edge (of a cell-edge segment for a 2 × 1 template).
  const inDoor = new Set<string>();
  for (const s of t.slots) for (const p of s.tiles) inDoor.add(`${p.x},${p.y}`);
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
  for (const s of t.slots) for (const p of s.tiles) doorCentres.push(p);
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

// ───────────────────────────── Inc 2: cache, Ossuary role rules, coverage ─────────────────────────────

const variantCache = new WeakMap<RoomTemplateSrc, ParsedTemplate[]>();

/** Parsed orientation `(rot, mirror)` of a registry template, cached per source object (the generator and the stamp). */
export function parsedVariant(src: RoomTemplateSrc, rot: Rot, mirror: boolean): ParsedTemplate {
  let list = variantCache.get(src);
  if (!list) { list = []; variantCache.set(src, list); }
  const i = rot + (mirror ? 4 : 0);
  return list[i] ?? (list[i] = parseTemplate(src, rot, mirror));
}

/** The top-left tile of a 2 × 2 block of `S` tiles (stairs / the sealed gate), or null. */
export function stairsBlock(t: ParsedTemplate): Vec2 | null {
  const s = t.marks.stairs;
  if (s.length !== 4) return null;
  const x0 = Math.min(...s.map((p) => p.x)), y0 = Math.min(...s.map((p) => p.y));
  const block = s.every((p) => (p.x === x0 || p.x === x0 + 1) && (p.y === y0 || p.y === y0 + 1));
  return block ? { x: x0, y: y0 } : null;
}

/**
 * Ossuary role rules on top of the SPEC §6.4 lint (Inc 2, B): what each role's template must hold so the generator and
 * the director always find their sockets. entry: one `@`; exit (stairs or the sealed gate): one 2 × 2 `S` block, one
 * door; elite: an `E` anchor and ≥ 2 spawns; combat: ≥ 4 spawns; treasure: one `C`, one door, ≥ 2 spawns (the guard);
 * transit: ≥ 2 spawns (stragglers); font: one `F`; secret: no doors, one `C`, `A` and `L`; every role but the secret has
 * ≥ 1 door slot. 1 × 1 rooms with more than one door are door-capable on all four edges and 2 × 1 rooms on all six
 * slots, so any door set the graph asks for is met (coverage, SPEC §6.4).
 */
export function lintRoleMarks(t: ParsedTemplate): string[] {
  const out: string[] = [];
  const m = t.marks;
  for (const role of t.roles) {
    switch (role) {
      case 'entry': if (m.entry.length !== 1) out.push('an entry template needs exactly one @'); break;
      case 'exit':
        if (!stairsBlock(t)) out.push('an exit template needs one 2 x 2 block of S');
        if (t.slots.length !== 1) out.push('an exit template has exactly one door');
        break;
      case 'elite':
        if (m.elite.length < 1) out.push('an elite template needs an E anchor');
        if (t.spawns.length < 2) out.push('an elite template needs >= 2 spawns');
        break;
      case 'combat': if (t.spawns.length < 4) out.push('a combat template needs >= 4 spawns'); break;
      case 'treasure':
        if (m.chest.length !== 1) out.push('a treasure template needs exactly one C');
        if (t.slots.length !== 1) out.push('a treasure template has exactly one door');
        if (t.spawns.length < 2) out.push('a treasure template needs >= 2 spawns (the guard)');
        break;
      case 'transit': if (t.spawns.length < 2) out.push('a transit template needs >= 2 spawns'); break;
      case 'font': if (m.font.length !== 1) out.push('a font template needs exactly one F'); break;
      case 'secret':
        if (t.slots.length !== 0) out.push('a secret template has no doors');
        if (m.chest.length !== 1 || m.arrival.length !== 1 || m.ladder.length !== 1) out.push('a secret template needs one C, one A and one L');
        break;
      // Inc 3 (GEN_VERSION 2, SPEC §6.12): the antechamber holds the floor's last Ichor Font; the arena one door, the boss
      // start, three choir alcoves, six rim braziers (three opposite pairs: the ember lanes) and its far gate (a 2 × 2 S).
      case 'antechamber': if (m.font.length !== 1) out.push('an antechamber template needs exactly one F'); break;
      case 'boss':
        if (t.slots.length !== 1) out.push('a boss template has exactly one door');
        if (m.bossStart.length !== 1) out.push('a boss template needs exactly one K');
        if (m.choir.length !== 3) out.push('a boss template needs three Q');
        if (!stairsBlock(t)) out.push('a boss template needs one 2 x 2 block of S (its far gate)');
        {
          const b = t.props.filter((p) => p.kind === 'brazier');
          if (b.length !== 6) out.push('a boss template needs six braziers (B)');
          else if (!b.every((p) => b.some((q) => q.x === t.w - 1 - p.x && q.y === t.h - 1 - p.y))) out.push('the braziers of a boss template come in opposite pairs');
        }
        break;
      default: break;
    }
  }
  if (!t.roles.includes('secret') && t.slots.length === 0) out.push('no door slot');
  if (t.slots.length > 1 && !t.roles.includes('boss')) {
    const all = slotCandidates(t.w, t.h, t.cells).length;
    if (t.slots.length !== all) out.push(`a multi-door template must be door-capable on every slot (${t.slots.length} of ${all})`);
  }
  return out;
}

/** `lintTemplate` plus the Ossuary role rules, for every orientation (the registry lint of tests/dungeon-templates). */
export function lintOssuaryTemplate(src: RoomTemplateSrc): string[] {
  const out = lintTemplate(src);
  if (out.some((p) => !p.startsWith('['))) return out;
  for (const v of templateVariants(src)) {
    for (const p of lintRoleMarks(parsedVariant(src, v.rot, v.mirror))) out.push(`[rot ${v.rot}, mirror ${v.mirror ? 1 : 0}] ${p}`);
  }
  return out;
}

/** Every 1 × 1 door set of a door-shape class (the generator asks for exact edge sets). */
export function edgeSetsOf(shape: DoorShape): DoorEdge[][] {
  const out: DoorEdge[][] = [];
  for (let mask = 0; mask < 16; mask++) {
    const set = DOOR_EDGES.filter((_, i) => (mask & (1 << i)) !== 0);
    if (doorShape(set) === shape) out.push(set);
  }
  return out;
}

/** Orientations of `src` whose door-capable slots hold every required 1 × 1 edge (k = 0). */
export function eligibleOrientations(src: RoomTemplateSrc, edges: readonly DoorEdge[]): { rot: Rot; mirror: boolean }[] {
  return templateVariants(src).filter((v) => {
    const t = parsedVariant(src, v.rot, v.mirror);
    return edges.every((e) => t.slots.some((s) => s.edge === e && s.k === 0));
  });
}
