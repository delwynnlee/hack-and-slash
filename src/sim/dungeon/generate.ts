/**
 * Floor generation (SPEC §6.5, §6.6, §14). Owner: stream B. Pure and deterministic; never touches world.rng.
 *
 * `generateFloor(runSeed, descent, floor)` builds one 5 × 4 floor (GEN_VERSION 1) from the floor stream
 * `hashString('oss:' + GEN_VERSION + ':' + runSeed + ':' + descent + ':' + floor)` (SPEC §2.7):
 *  1. main path: a self-avoiding walk of L = int(7, 9) rooms from an edge cell (straight 40 %, turn 60 %, depth-first
 *     backtracking, ≤ 64 starts);
 *  2. branches from main-path indices 1..L−2 (middle third weighted × 2), 1–3 rooms each, until R = int(12, 13) regular
 *     rooms exist; a non-critical room merges into 2 cells as it is placed with p 0.3 (≤ 2 per floor);
 *  3. a loop edge with p 0.3 between adjacent rooms ≥ 3 apart in the graph, never touching entry or exit;
 *  4. roles in the SPEC §6.2 order (entry, exit, elites, treasure, transit, combat 5 − E; then font p 0.6, a second
 *     treasure p 0.4, transits up to 3, combat), one draw per optional role; the unlit combat room;
 *  5. the secret: a combat / transit / treasure host off main-path indices 0–1 (a branch room with p 0.7) and a free cell
 *     for the reliquary (no doors; a 'secretLink' edge);
 *  6. templates: a (template, orientation) per room whose door slots hold every required door, by role, size and
 *     weight, ≤ 2 uses per floor, never the template of a graph neighbour; the host's trapdoor is one of its `H`;
 *  7. encounters per room from `fork('enc:' + roomId)` of the floor stream (planOssuaryRoom, ENCOUNTER_VERSION);
 *  8. validation (`validateLayout`, SPEC §6.6, incl. a tile flood fill of `floorMap`); on failure the next attempt runs on
 *     `fork('retry:' + k)` (k = 1..20), then the authored fallback floor (content/dungeons/ossuary/fallback.ts).
 *
 * `hash` (the golden layout hash) covers the layout WITHOUT encounter data — the plans and `PlacedDoor.sealable`, which
 * follows them — (SPEC §6.6: encounter tables are versioned apart), so an ENCOUNTER_VERSION bump never changes it, nor
 * the stamp seeded from it (floor variants, props). `contentHash` covers the generator inputs that change layouts
 * (templates, recipe, grid, GEN_VERSION), computed once, lazily.
 */
import { Rng, hashString, hashString64 } from '../../core/rng';
import { FLOORS_PER_DESCENT, ossuaryArea } from '../../content/dungeons/ossuary/descents';
import { ENCOUNTER_VERSION } from '../../content/dungeons/ossuary/encounters';
import { fallbackLayout } from '../../content/dungeons/ossuary/fallback';
import { OSSUARY_GRID, OSSUARY_RECIPE } from '../../content/dungeons/ossuary/recipe';
import { OSSUARY_ROOMS } from '../../content/dungeons/ossuary/rooms';
import { UNLIT_TAG } from '../../content/dungeons/ossuary/theme';
import type { RoomRole, Vec2 } from '../types';
import { planOssuaryRoom, sealsDoors } from './encounters';
import { floorMap } from './stamp';
import { parsedVariant, stairsBlock, templateVariants } from './template';
import type { DoorEdge, ParsedTemplate, Rot } from './template';
import type { DungeonLayout, DungeonVersions, Edge, PlacedDoor, RoomInstance, RoomTemplateSrc, SpawnSocket } from './types';

/**
 * Revision-controlled (SPEC §14): 1 = Inc 2 (5 × 4 floors, floor 3 ends at the sealed Vigil gate); 2 in Inc 3.
 *
 * Inc 3 W0 decision (lead, docs/M2_INC3_HANDOFF.md R1): the constant stays 1 at the W0 tag and B bumps it to
 * `VIGIL_GEN_VERSION` IN THE SAME COMMIT as the 5 × 5 floor-3 generator (the reserved 2 × 2 Vigil block + antechamber,
 * SPEC §6.5 step 1). Bumping it alone would re-seed EVERY floor (`floorSeed` hashes GEN_VERSION) and change `contentHash`
 * and the golden layout hashes while the generator still builds the Inc 2 floors — a version label that lies, and a second
 * re-baseline of dungeon-gen, dungeon-dump and the loot-ci layouts when the real change lands. What the bump does to saves
 * is already pinned (tests/meta-inc3-w0-stubs.test.ts): a RunDoc stamped genVersion 1 — any floor, the frozen Inc 2
 * floor-3 save included — resumes 'shifted': regenerated at its floor's entry, ground to `recovered`, hero, items, ledger
 * and wallet untouched ("restarts at its entry; nothing you carry is lost", SPEC §8.5).
 */
export const GEN_VERSION = 1;
/** Inc 3 W0: the GEN_VERSION of the 5 × 5 floor 3 with the Vigil (SPEC §6.1). B sets GEN_VERSION to it (see above). */
export const VIGIL_GEN_VERSION = 2;

let contentHashCache: string | null = null;

/** Hash of the generator inputs that change layouts (SPEC §6.6): templates, recipe, grid, GEN_VERSION. Lazy, cached. */
export function layoutContentHash(): string {
  if (contentHashCache === null) {
    const templates = OSSUARY_ROOMS.map((t) => ({
      id: t.id, roles: t.roles, cells: t.cells, rows: t.rows, weight: t.weight, minFloor: t.minFloor, rotate: t.rotate,
      mirror: t.mirror, tags: t.tags ?? [], gate: !!t.gate,
    }));
    contentHashCache = hashString64(JSON.stringify({ gen: GEN_VERSION, grid: OSSUARY_GRID, recipe: OSSUARY_RECIPE, templates }));
  }
  return contentHashCache;
}

/** This build's versions (RunDoc stamps them; resume compares them, SPEC §8.5). */
export function dungeonVersions(): DungeonVersions {
  return { genVersion: GEN_VERSION, contentHash: layoutContentHash(), encounterVersion: ENCOUNTER_VERSION };
}

/** Generator counters since load (dungeon-gen.sim's retry histogram and fallback count; report v3). */
export interface GeneratorStats { floors: number; retries: number; fallbacks: number; lastAttempts: number; lastFallback: boolean }
const stats: GeneratorStats = { floors: 0, retries: 0, fallbacks: 0, lastAttempts: 0, lastFallback: false };
export function generatorStats(): Readonly<GeneratorStats> { return stats; }

/** The floor stream seed (SPEC §2.7). */
export function floorSeed(runSeed: number, descent: number, floor: number): number {
  return hashString(`oss:${GEN_VERSION}:${runSeed >>> 0}:${descent}:${floor}`);
}

/**
 * The layout of Descent `descent`, floor `floor` (1..3) of the expedition seeded `runSeed` (SPEC §6.5). Pure: the same
 * inputs give identical JSON. After 1 + 20 failed attempts it returns the authored fallback floor (logged in
 * `generatorStats()`; the sweeps assert 0).
 */
export function generateFloor(runSeed: number, descent: number, floor: number): DungeonLayout {
  const f = Math.min(FLOORS_PER_DESCENT, Math.max(1, Math.floor(floor)));
  const seed = floorSeed(runSeed, descent, f);
  const root = new Rng(seed);
  stats.floors++;
  // R (SPEC §6.2 `int(12, 13)`) is a per-FLOOR draw: the first attempt that reaches it draws it and every retry keeps it.
  // Redrawing it per attempt biased the realised split toward 12 (R = 13 attempts fail validation more often).
  const keep: { R: number | null } = { R: null };
  for (let k = 0; k <= OSSUARY_RECIPE.retries; k++) {
    const rng = k === 0 ? new Rng(seed) : root.fork(`retry:${k}`);
    const layout = attempt(rng, seed, runSeed >>> 0, descent, f, keep);
    if (layout && validateLayout(layout).length === 0) {
      stats.retries += k;
      stats.lastAttempts = k + 1;
      stats.lastFallback = false;
      return layout;
    }
  }
  stats.retries += OSSUARY_RECIPE.retries;
  stats.fallbacks++;
  stats.lastAttempts = OSSUARY_RECIPE.retries + 1;
  stats.lastFallback = true;
  const fb = fallbackLayout(runSeed, descent, f);
  const v = dungeonVersions();
  fb.genVersion = v.genVersion;
  fb.contentHash = v.contentHash;
  return fb;
}

// ───────────────────────────── graph building ─────────────────────────────

interface Cell { cx: number; cy: number }
interface GRoom {
  id: number;
  cells: Cell[];
  /** Main-path index, or -1 for a branch room. */
  main: number;
  role: RoomRole | null;
  unlit: boolean;
}
interface GEdge { a: number; b: number; ca: Cell; cb: Cell }

const DIRS: readonly { e: DoorEdge; dx: number; dy: number }[] = [
  { e: 'n', dx: 0, dy: -1 }, { e: 'e', dx: 1, dy: 0 }, { e: 's', dx: 0, dy: 1 }, { e: 'w', dx: -1, dy: 0 },
];

class Grid {
  readonly W = OSSUARY_GRID.cellsW;
  readonly H = OSSUARY_GRID.cellsH;
  readonly owner = new Int16Array(this.W * this.H).fill(-1);
  inside(cx: number, cy: number): boolean { return cx >= 0 && cy >= 0 && cx < this.W && cy < this.H; }
  free(cx: number, cy: number): boolean { return this.inside(cx, cy) && this.owner[cy * this.W + cx] === -1; }
  at(cx: number, cy: number): number { return this.inside(cx, cy) ? this.owner[cy * this.W + cx] : -1; }
  set(c: Cell, id: number): void { this.owner[c.cy * this.W + c.cx] = id; }
  freeNeighbours(cells: readonly Cell[]): { from: Cell; to: Cell }[] {
    const out: { from: Cell; to: Cell }[] = [];
    for (const c of cells) for (const d of DIRS) if (this.free(c.cx + d.dx, c.cy + d.dy)) out.push({ from: c, to: { cx: c.cx + d.dx, cy: c.cy + d.dy } });
    return out;
  }
}

/** Main path (SPEC §6.5 step 2): a self-avoiding walk of `len` cells from an edge cell, depth-first with backtracking. */
function mainPath(rng: Rng, grid: Grid, len: number): Cell[] | null {
  const R = OSSUARY_RECIPE.mainPath;
  const edgeCells: Cell[] = [];
  for (let cy = 0; cy < grid.H; cy++) for (let cx = 0; cx < grid.W; cx++) {
    if (cx === 0 || cy === 0 || cx === grid.W - 1 || cy === grid.H - 1) edgeCells.push({ cx, cy });
  }
  for (let a = 0; a < R.attempts; a++) {
    const start = rng.pick(edgeCells);
    const used = new Set<number>([start.cy * grid.W + start.cx]);
    const path: Cell[] = [start];
    let budget = R.maxExpansions;
    const extend = (dir: number): boolean => {
      if (path.length === len) return true;
      if (--budget < 0) return false;
      const c = path[path.length - 1];
      let order: number[];
      if (dir < 0) order = rng.shuffle([0, 1, 2, 3]);
      else {
        const turns = rng.shuffle([(dir + 1) % 4, (dir + 3) % 4]);
        order = rng.chance(R.straightChance) ? [dir, ...turns] : [...turns, dir];
      }
      for (const k of order) {
        const nx = c.cx + DIRS[k].dx, ny = c.cy + DIRS[k].dy;
        if (!grid.inside(nx, ny) || used.has(ny * grid.W + nx)) continue;
        used.add(ny * grid.W + nx);
        path.push({ cx: nx, cy: ny });
        if (extend(k)) return true;
        path.pop();
        used.delete(ny * grid.W + nx);
      }
      return false;
    };
    if (extend(-1)) return path;
  }
  return null;
}

function adjacentCells(a: readonly Cell[], b: readonly Cell[]): { ca: Cell; cb: Cell } | null {
  for (const x of a) for (const y of b) if (Math.abs(x.cx - y.cx) + Math.abs(x.cy - y.cy) === 1) return { ca: x, cb: y };
  return null;
}

/** Graph distances (BFS over `edges`) from `from`. */
function distances(n: number, edges: readonly GEdge[], from: number): Int16Array {
  const d = new Int16Array(n).fill(-1);
  d[from] = 0;
  const q = [from];
  while (q.length > 0) {
    const id = q.shift() as number;
    for (const e of edges) {
      const o = e.a === id ? e.b : e.b === id ? e.a : -1;
      if (o >= 0 && d[o] < 0) { d[o] = d[id] + 1; q.push(o); }
    }
  }
  return d;
}

// ───────────────────────────── one attempt ─────────────────────────────

function attempt(rng: Rng, seed: number, runSeed: number, descent: number, floor: number, keep: { R: number | null }): DungeonLayout | null {
  const RC = OSSUARY_RECIPE;
  const grid = new Grid();
  const L = rng.int(RC.mainPath.min, RC.mainPath.max);
  const path = mainPath(rng, grid, L);
  if (!path) return null;
  const rooms: GRoom[] = [];
  const edges: GEdge[] = [];
  const addRoom = (cells: Cell[], main: number): GRoom => {
    const r: GRoom = { id: rooms.length, cells, main, role: null, unlit: false };
    rooms.push(r);
    for (const c of cells) grid.set(c, r.id);
    return r;
  };
  path.forEach((c, i) => addRoom([c], i));
  for (let i = 1; i < L; i++) edges.push({ a: i - 1, b: i, ca: path[i - 1], cb: path[i] });

  // Step 3: branches (+ merges) until R regular rooms.
  // Every attempt consumes its draw (the stream stays aligned); a retry builds to the floor's first R.
  const drawnR = rng.int(RC.regularRooms.min, RC.regularRooms.max);
  if (keep.R === null) keep.R = drawnR;
  const R = keep.R;
  let merges = 0, branches = 0;
  for (let guard = 0; rooms.length < R && guard < RC.branch.attempts; guard++) {
    const parents = rooms.filter((r) => r.main >= 1 && r.main <= L - 2 && grid.freeNeighbours(r.cells).length > 0);
    if (parents.length === 0) return null;
    const parent = rng.weighted(parents, (r) => {
      const t = r.main / (L - 1);
      return t >= 1 / 3 && t <= 2 / 3 ? RC.branch.middleWeight : RC.branch.otherWeight;
    });
    // The first branch leaves at least one room for a second one, so every floor has ≥ 2 leaves (treasure, SPEC §6.2).
    const len = Math.min(rng.int(RC.branch.lengthMin, RC.branch.lengthMax), branches === 0 ? R - rooms.length - 1 : Infinity);
    branches++;
    let cur = parent;
    for (let s = 0; s < len && rooms.length < R; s++) {
      const opts = grid.freeNeighbours(cur.cells);
      if (opts.length === 0) break;
      const step = rng.pick(opts);
      const cells: Cell[] = [step.to];
      grid.set(step.to, rooms.length); // reserve while looking for a merge partner
      // A branch's last room never merges: every branch ends in a 1 × 1 leaf a treasure room can take (SPEC §6.2).
      const last = s === len - 1 || rooms.length + 1 >= R;
      if (!last && merges < RC.merge.maxPerFloor) {
        const partners = grid.freeNeighbours([step.to]);
        if (partners.length > 0 && rng.chance(RC.merge.chance)) {
          const p = rng.pick(partners);
          cells.push(p.to);
          merges++;
        }
      }
      cells.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
      const room = addRoom(cells, -1);
      edges.push({ a: cur.id, b: room.id, ca: step.from, cb: step.to });
      cur = room;
    }
  }
  if (rooms.length !== R) return null;
  const entry = 0, exit = L - 1;

  // Step 5: a loop.
  if (rng.chance(RC.loop.chance)) {
    const cands: GEdge[] = [];
    for (const a of rooms) {
      if (a.id === entry || a.id === exit) continue;
      const d = distances(rooms.length, edges, a.id);
      for (const b of rooms) {
        if (b.id <= a.id || b.id === entry || b.id === exit || d[b.id] < RC.loop.minGraphDistance) continue;
        const adj = adjacentCells(a.cells, b.cells);
        if (adj) cands.push({ a: a.id, b: b.id, ...adj });
      }
    }
    if (cands.length > 0) edges.push(rng.pick(cands));
  }

  // Step 6: roles.
  const degree = (id: number): number => edges.reduce((k, e) => k + (e.a === id || e.b === id ? 1 : 0), 0);
  const leafOk = (r: GRoom): boolean => r.main < 0 && r.cells.length === 1 && degree(r.id) === 1 && r.role === null;
  const free1 = (r: GRoom): boolean => r.role === null && r.cells.length === 1;
  const depth = (r: GRoom): number => r.main / (L - 1);
  const inBand = (r: GRoom, band: readonly [number, number]): boolean => r.main > 0 && r.main < L - 1 && depth(r) >= band[0] - 1e-9 && depth(r) <= band[1] + 1e-9;
  const take = (pool: GRoom[], role: RoomRole): boolean => {
    if (pool.length === 0) return false;
    rng.pick(pool).role = role;
    return true;
  };
  /** Prefer rooms no later role needs (not a treasure leaf, not in the font band), else any of `pool`. */
  const spareFirst = (pool: GRoom[]): GRoom[] => {
    const keep = pool.filter((r) => !leafOk(r) && !inBand(r, RC.roles.fontDepth));
    return keep.length > 0 ? keep : pool;
  };
  rooms[entry].role = 'entry';
  rooms[exit].role = 'exit';
  const E = floor === 1 ? 1 : 1 + (rng.chance(RC.roles.secondEliteChance) ? 1 : 0);
  const band = floor === 1 ? RC.roles.eliteDepthFloor1 : RC.roles.eliteDepthLater;
  if (!take(spareFirst(rooms.filter((r) => free1(r) && inBand(r, band))), 'elite')) return null;
  if (!take(rooms.filter(leafOk), 'treasure')) return null;
  if (E === 2 && !take(spareFirst(rooms.filter((r) => free1(r) && r.main < 0)), 'elite')) return null;
  const transitOk = (r: GRoom): boolean => {
    if (!free1(r)) return false;
    if (r.main < 0) return true;
    const nb = [rooms[r.main - 1], rooms[r.main + 1]].filter((x): x is GRoom => !!x);
    return nb.every((x) => x.role !== 'transit');
  };
  if (!take(spareFirst(rooms.filter(transitOk)), 'transit')) return null;
  // Combat 5 − E: after the spare roles (they need the constrained rooms); counted here.
  let spare = R - RC.roles.fixedRooms;
  if (rng.chance(RC.roles.fontChance)) {
    if (!take(rooms.filter((r) => free1(r) && inBand(r, RC.roles.fontDepth)), 'font')) return null;
    spare--;
  }
  if (spare > 0 && rng.chance(RC.roles.secondTreasureChance)) {
    if (!take(rooms.filter(leafOk), 'treasure')) return null;
    spare--;
  }
  let transits = 1;
  while (spare > 0 && transits < RC.roles.transitMax) {
    if (!take(spareFirst(rooms.filter(transitOk)), 'transit')) return null;
    transits++;
    spare--;
  }
  for (const r of rooms) if (r.role === null) r.role = 'combat';
  const combat = rooms.filter((r) => r.role === 'combat');
  if (combat.length !== RC.roles.sealedEncounters - E + spare) return null;
  rng.pick(combat).unlit = true;

  // Step 7: the secret.
  const hostOk = (r: GRoom): boolean => (r.role === 'combat' || r.role === 'transit' || r.role === 'treasure') && (r.main < 0 || r.main >= RC.secret.minMainIndex);
  const branchHosts = rooms.filter((r) => hostOk(r) && r.main < 0);
  const mainHosts = rooms.filter((r) => hostOk(r) && r.main >= 0);
  const wantBranch = rng.chance(RC.secret.branchChance);
  const hostPool = wantBranch ? (branchHosts.length > 0 ? branchHosts : mainHosts) : (mainHosts.length > 0 ? mainHosts : branchHosts);
  if (hostPool.length === 0) return null;
  const host = rng.pick(hostPool);
  const freeCells: Cell[] = [];
  for (let cy = 0; cy < grid.H; cy++) for (let cx = 0; cx < grid.W; cx++) if (grid.free(cx, cy)) freeCells.push({ cx, cy });
  if (freeCells.length === 0) return null;
  const secret = addRoom([rng.pick(freeCells)], -1);
  secret.role = 'secret';

  // Step 8: templates.
  const neighbours = (id: number): number[] => edges.filter((e) => e.a === id || e.b === id).map((e) => (e.a === id ? e.b : e.a));
  const chosen: ({ src: RoomTemplateSrc; rot: Rot; mirror: boolean } | null)[] = rooms.map(() => null);
  const uses = new Map<string, number>();
  for (const r of rooms) {
    const shape = roomShape(r);
    const need = edges.filter((e) => e.a === r.id || e.b === r.id).map((e) => slotOf(r, e.a === r.id ? e.ca : e.cb, e.a === r.id ? e.cb : e.ca));
    const avoid = new Set(neighbours(r.id).map((n) => chosen[n]?.src.id).filter((x): x is string => !!x));
    const pool: { src: RoomTemplateSrc; orients: { rot: Rot; mirror: boolean }[] }[] = [];
    for (const src of OSSUARY_ROOMS) {
      if (!src.roles.includes(r.role as RoomRole) || src.minFloor > floor) continue;
      if (r.role === 'exit' && !!src.gate !== (floor === FLOORS_PER_DESCENT)) continue;
      if ((uses.get(src.id) ?? 0) >= RC.templateMaxUses || avoid.has(src.id)) continue;
      const orients = templateVariants(src).filter((v) => {
        const t = parsedVariant(src, v.rot, v.mirror);
        return t.cells.w === shape.w && t.cells.h === shape.h && need.every((n) => t.slots.some((s) => s.edge === n.edge && s.k === n.k));
      });
      if (orients.length > 0) pool.push({ src, orients });
    }
    if (pool.length === 0) return null;
    const pick = rng.weighted(pool, (p) => p.src.weight);
    const o = rng.pick(pick.orients);
    chosen[r.id] = { src: pick.src, rot: o.rot, mirror: o.mirror };
    uses.set(pick.src.id, (uses.get(pick.src.id) ?? 0) + 1);
  }

  // Build the layout (FLOOR frame).
  const T = OSSUARY_GRID.cellTiles, BORDER = OSSUARY_GRID.border;
  const outEdges: Edge[] = edges.map((e, id) => ({ id, a: e.a, b: e.b, kind: 'door' }));
  outEdges.push({ id: outEdges.length, a: host.id, b: secret.id, kind: 'secretLink' });
  const dist = distances(rooms.length, edges, entry);
  const mainIds = path.map((_, i) => i);
  let chestId = 0;
  const parsedOf = (r: GRoom): { t: ParsedTemplate; ox: number; oy: number } => {
    const c = chosen[r.id] as { src: RoomTemplateSrc; rot: Rot; mirror: boolean };
    const t = parsedVariant(c.src, c.rot, c.mirror);
    const shape = roomShape(r);
    const fx = BORDER + T * shape.cx + (T * shape.w - t.w) / 2, fy = BORDER + T * shape.cy + (T * shape.h - t.h) / 2;
    return { t, ox: fx, oy: fy };
  };
  const centre = (p: Vec2, ox: number, oy: number): Vec2 => ({ x: ox + p.x + 0.5, y: oy + p.y + 0.5 });
  const out: RoomInstance[] = rooms.map((r) => {
    const { t, ox, oy } = parsedOf(r);
    const shape = roomShape(r);
    const c = chosen[r.id] as { src: RoomTemplateSrc; rot: Rot; mirror: boolean };
    const role = r.role as RoomRole;
    const doors: PlacedDoor[] = [];
    edges.forEach((e, id) => {
      if (e.a !== r.id && e.b !== r.id) return;
      const mine = e.a === r.id ? e.ca : e.cb, theirs = e.a === r.id ? e.cb : e.ca;
      const need = slotOf(r, mine, theirs);
      const slot = t.slots.find((s) => s.edge === need.edge && s.k === need.k);
      if (!slot) throw new Error('generator: a chosen template lost its slot');
      doors.push({
        id, edge: need.edge, to: e.a === r.id ? e.b : e.a, sealable: false,
        tiles: [{ x: ox + slot.tiles[0].x, y: oy + slot.tiles[0].y }, { x: ox + slot.tiles[1].x, y: oy + slot.tiles[1].y }],
      });
    });
    doors.sort((a, b) => a.id - b.id);
    const spawns: SpawnSocket[] = t.spawns.map((s, i) => ({ id: i, pos: centre(s, ox, oy), group: s.group }));
    for (const m of t.marks.elite) spawns.push({ id: spawns.length, pos: centre(m, ox, oy), group: 'elite' });
    const tags: string[] = [...(c.src.tags ?? [])];
    if (r.unlit) tags.unshift(UNLIT_TAG);
    const room: RoomInstance = {
      id: r.id, templateId: c.src.id, role, cell: { cx: shape.cx, cy: shape.cy }, cells: { w: shape.w, h: shape.h }, rot: c.rot,
      mirror: c.mirror, depth: role === 'secret' ? Math.max(0, dist[host.id]) + 1 : Math.max(0, dist[r.id]), critical: r.main >= 0, tags,
      doors, spawns, chests: [], encounter: null, marker: markerOf(role, floor),
    };
    if (t.marks.elite.length > 0 && role === 'elite') room.elite = centre(t.marks.elite[0], ox, oy);
    for (const m of t.marks.chest) room.chests.push({ id: chestId++, pos: centre(m, ox, oy) });
    if (t.marks.font.length > 0) room.font = centre(t.marks.font[0], ox, oy);
    const sb = stairsBlock(t);
    if (sb && role === 'exit') {
      const p = { x: ox + sb.x + 1, y: oy + sb.y + 1 };
      if (floor === FLOORS_PER_DESCENT) room.gate = p; else room.stairs = p;
    }
    if (t.marks.tablet.length > 0) room.tablet = centre(t.marks.tablet[0], ox, oy);
    if (t.marks.entry.length > 0 && role === 'entry') room.entryPoint = centre(t.marks.entry[0], ox, oy);
    return room;
  });
  // Encounters (step 9): keyed streams of the floor seed, independent of the retry.
  const encRoot = new Rng(seed);
  for (const room of out) {
    room.encounter = planOssuaryRoom(encRoot.fork(`enc:${room.id}`), room, floor);
    const seals = sealsDoors(room.role, room.encounter);
    for (const d of room.doors) d.sealable = seals;
  }
  // The secret link: the host's trapdoor (one of its H), the reliquary's arrival and ladder.
  const hostT = parsedOf(host);
  if (hostT.t.marks.trapdoor.length === 0) return null;
  const trap = rng.pick(hostT.t.marks.trapdoor);
  const secT = parsedOf(secret);
  const layout: DungeonLayout = {
    dungeonId: 'ossuary', runSeed, descent, floor, areaLevel: ossuaryArea(descent, floor),
    genVersion: GEN_VERSION, contentHash: layoutContentHash(), hash: '',
    cellsW: OSSUARY_GRID.cellsW, cellsH: OSSUARY_GRID.cellsH, rooms: out, edges: outEdges,
    entry, exit, antechamber: null, boss: null, mainPath: mainIds,
    secret: {
      roomId: secret.id, hostId: host.id, trapdoor: centre(trap, hostT.ox, hostT.oy),
      arrival: centre(secT.t.marks.arrival[0], secT.ox, secT.oy), ladder: centre(secT.t.marks.ladder[0], secT.ox, secT.oy),
    },
  };
  layout.hash = layoutHash(layout);
  return layout;
}

/** The room's top-left cell and size in cells. */
function roomShape(r: GRoom): { cx: number; cy: number; w: number; h: number } {
  const cx = Math.min(...r.cells.map((c) => c.cx)), cy = Math.min(...r.cells.map((c) => c.cy));
  const w = Math.max(...r.cells.map((c) => c.cx)) - cx + 1, h = Math.max(...r.cells.map((c) => c.cy)) - cy + 1;
  return { cx, cy, w, h };
}

/** The door slot of room `r` for a door from its cell `mine` to the neighbouring cell `theirs`. */
function slotOf(r: GRoom, mine: Cell, theirs: Cell): { edge: DoorEdge; k: number } {
  const s = roomShape(r);
  const dx = theirs.cx - mine.cx, dy = theirs.cy - mine.cy;
  const edge: DoorEdge = dy < 0 ? 'n' : dy > 0 ? 's' : dx > 0 ? 'e' : 'w';
  const k = edge === 'n' || edge === 's' ? mine.cx - s.cx : mine.cy - s.cy;
  return { edge, k };
}

function markerOf(role: RoomRole, floor: number): RoomInstance['marker'] {
  switch (role) {
    case 'elite': return 'elite';
    case 'treasure': return 'treasure';
    case 'font': return 'font';
    case 'exit': return floor === FLOORS_PER_DESCENT ? 'gate' : 'stairs';
    default: return 'unknown';
  }
}

/**
 * Golden layout hash (SPEC §6.6): the layout without encounter data — the plans AND `PlacedDoor.sealable`, which follows
 * the plans (`sealsDoors(role, encounter)`: a guarded treasure room seals, an unguarded one does not) — and without
 * `hash` / `contentHash`. The stamp seeds its floor variants and props from this hash, so an encounter-only tuning change
 * (ENCOUNTER_VERSION) never changes a saved floor's hash or its look (review fix B-2).
 */
export function layoutHash(layout: DungeonLayout): string {
  const rooms = layout.rooms.map((r) => ({ ...r, encounter: null, doors: r.doors.map(({ sealable: _encounterData, ...d }) => d) }));
  return hashString64(JSON.stringify({ ...layout, rooms, hash: '', contentHash: '' }));
}

// ───────────────────────────── validation (SPEC §6.6) ─────────────────────────────

const REGULAR = (r: RoomInstance): boolean => r.role !== 'secret' && r.role !== 'boss';

/** Every §6.6 / §6.2 problem of a layout (empty = valid). Pure; stamps `floorMap` for the tile flood fill. */
export function validateLayout(l: DungeonLayout): string[] {
  const RC = OSSUARY_RECIPE;
  const out: string[] = [];
  const reg = l.rooms.filter(REGULAR);
  const byId = new Map(l.rooms.map((r) => [r.id, r] as const));
  const count = (role: RoomRole): number => reg.filter((r) => r.role === role).length;
  if (reg.length < RC.regularRooms.min || reg.length > RC.regularRooms.max) out.push(`regular rooms ${reg.length}`);
  const secrets = l.rooms.filter((r) => r.role === 'secret');
  if (secrets.length !== 1 || secrets[0].id !== l.secret.roomId) out.push('exactly one secret');
  if (l.mainPath.length < RC.mainPath.min || l.mainPath.length > RC.mainPath.max) out.push(`main path ${l.mainPath.length}`);
  if (l.mainPath[0] !== l.entry || l.mainPath[l.mainPath.length - 1] !== l.exit) out.push('main path ends');
  if (byId.get(l.entry)?.role !== 'entry' || byId.get(l.exit)?.role !== 'exit' || count('entry') !== 1 || count('exit') !== 1) out.push('entry / exit');
  const sealed = reg.filter((r) => (r.role === 'combat' || r.role === 'elite') && r.encounter !== null);
  if (sealed.length < RC.roles.sealedEncounters) out.push(`sealed encounters ${sealed.length}`);
  const depth = (id: number): number => l.mainPath.indexOf(id) / (l.mainPath.length - 1);
  const mainElites = l.mainPath.filter((id) => byId.get(id)?.role === 'elite');
  if (mainElites.length !== 1) out.push(`main-path elites ${mainElites.length}`);
  else {
    const b = l.floor === 1 ? RC.roles.eliteDepthFloor1 : RC.roles.eliteDepthLater;
    const d = depth(mainElites[0]);
    if (d < b[0] - 1e-9 || d > b[1] + 1e-9) out.push(`elite depth ${d.toFixed(2)}`);
  }
  if (count('elite') > (l.floor === 1 ? 1 : 2)) out.push('too many elites');
  if (l.rooms.reduce((k, r) => k + (r.role === 'secret' ? 0 : r.chests.length), 0) < 1) out.push('no chest');
  for (const t of reg.filter((r) => r.role === 'treasure')) if (t.critical || t.doors.length !== 1 || t.chests.length !== 1) out.push(`treasure ${t.id} not a leaf`);
  const transits = count('transit');
  if (transits < 1 || transits > RC.roles.transitMax) out.push(`transits ${transits}`);
  for (let i = 1; i < l.mainPath.length; i++) {
    if (byId.get(l.mainPath[i])?.role === 'transit' && byId.get(l.mainPath[i - 1])?.role === 'transit') out.push('adjacent transits');
  }
  for (const f of reg.filter((r) => r.role === 'font')) {
    const d = depth(f.id);
    if (d < RC.roles.fontDepth[0] - 1e-9 || d > RC.roles.fontDepth[1] + 1e-9) out.push(`font depth ${d}`);
  }
  if (reg.filter((r) => r.cells.w * r.cells.h > 1).length > RC.merge.maxPerFloor) out.push('merges');
  if (reg.filter((r) => r.tags.includes(UNLIT_TAG)).length !== 1) out.push('unlit');
  const host = byId.get(l.secret.hostId);
  if (!host || !['combat', 'transit', 'treasure'].includes(host.role) || l.mainPath.slice(0, RC.secret.minMainIndex).includes(host.id)) out.push('secret host');
  const link = l.edges.filter((e) => e.kind === 'secretLink');
  if (link.length !== 1 || link[0].a !== l.secret.hostId || link[0].b !== l.secret.roomId) out.push('secret link');
  if ((byId.get(l.secret.roomId)?.doors.length ?? 1) !== 0) out.push('secret has doors');
  if (out.length > 0) return out;
  // Tile flood fill of the floor map from the entry (the trapdoor link is not a tile connection).
  const m = floorMap(l);
  const entry = byId.get(l.entry) as RoomInstance;
  const start = entry.entryPoint ?? { x: m.playerSpawn.x, y: m.playerSpawn.y };
  const seen = new Uint8Array(m.width * m.height);
  const sx = Math.floor(start.x), sy = Math.floor(start.y);
  if (m.solid[sy * m.width + sx] !== 0) return ['entry point solid'];
  const q = [sy * m.width + sx];
  seen[q[0]] = 1;
  while (q.length > 0) {
    const i = q.pop() as number;
    const x = i % m.width, y = (i - x) / m.width;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) continue;
      const j = ny * m.width + nx;
      if (seen[j] || m.solid[j] !== 0) continue;
      seen[j] = 1;
      q.push(j);
    }
  }
  const reached = (p: Vec2): boolean => seen[Math.floor(p.y) * m.width + Math.floor(p.x)] === 1;
  for (const r of l.rooms) {
    const pts: Vec2[] = [...r.spawns.map((s) => s.pos), ...r.chests.map((c) => c.pos)];
    for (const d of r.doors) for (const t of d.tiles) pts.push({ x: t.x + 0.5, y: t.y + 0.5 });
    if (r.font) pts.push(r.font);
    if (r.stairs) pts.push({ x: r.stairs.x - 0.5, y: r.stairs.y - 0.5 });
    if (r.gate) pts.push({ x: r.gate.x - 0.5, y: r.gate.y - 0.5 });
    if (r.id === l.secret.hostId) pts.push(l.secret.trapdoor);
    if (r.role === 'secret') {
      if (pts.some(reached) || reached(l.secret.arrival) || reached(l.secret.ladder)) out.push('secret reachable without its trapdoor');
    } else if (!pts.every(reached) || pts.length === 0 && r.role !== 'entry') out.push(`room ${r.id} not reached`);
  }
  return out;
}

/** Test hook: the template choice pool sizes are content-driven; exported for dungeon-gen's "every template used" sweep. */
export function templateIds(): string[] { return OSSUARY_ROOMS.map((t) => t.id); }

/** Re-exported for tests that build plans for a room by hand. */
export { planOssuaryRoom };
