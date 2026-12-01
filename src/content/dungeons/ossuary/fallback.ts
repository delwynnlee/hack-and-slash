/**
 * The three AUTHORED Ossuary floors (Inc 2 W0, lead; owner after W0: stream B). SPEC §6.5 step 10 (the generator's
 * per-floor-index fallback after 20 failed retries) and M2_PLAN §1.3 / §3.4 (the layouts D, E and F build against
 * before B's generator lands). `generateFloor` returns them while it is the W0 stub; `tests/fixtures/layouts/
 * floor<N>.json` are byte-equal JSON copies (a drift test pins it), because render / app / ui code may not import
 * tests/** while tests may not want to import content.
 *
 * Each floor is a 5 × 4 grid (GEN_VERSION 1), written as a compact description and expanded by `buildFloor` into the
 * final DungeonLayout shape (sim/dungeon/types.ts; FLOOR frame, plan spawn indices, door id = edge id):
 *  - floor 1 "The Charnel Stair": R = 13 (entry, exit stairs, 1 elite on the main path at 71 % depth, 4 combat incl. 1
 *    unlit, 2 treasure leaves, 3 transits, a font at 43 % depth), 5 sealed encounters, the secret under a branch combat;
 *  - floor 2 "The Niche Galleries": R = 12 (2 elites: main path at 57 % + a branch, 4 combat incl. a 2 × 1 and 1
 *    unlit, 1 guarded treasure, 3 transits, no font), 6 sealed encounters, a loop that bypasses no elite;
 *  - floor 3 "The Ember Nave": R = 12, main path of 9 ending at the SEALED VIGIL GATE (role 'exit', marker 'gate',
 *    `gate` socket, exit runEnd 'cleared'), 1 elite at 75 %, a font at 50 %, 4 combat, 3 transits, 1 treasure.
 * Every floor: exactly 1 secret (reachable only through its trapdoor: a 'secretLink' edge, no doors), ≥ 1 chest,
 * stairs or the gate at the end of the main path, quotas per SPEC §6.2 and budgets per SPEC §6.7 (threat cost = the
 * room's budget; elite escorts 5 + (f − 1); tests/dungeon-inc2-w0-stubs.test.ts checks both — a review fix took one
 * husk out of floor 2's elite room 4, whose escorts were 7). Template ids are placeholders ('oss.fixture.<role>'): B
 * swaps in real templates and interiors later but keeps the cells, doors and roles, so D / E / F tests that read the
 * topology keep passing.
 *
 * Socket placement inside a footprint (offsets from its top-left floor tile, W0 rectangle stamp of sim/dungeon/stamp.ts:
 * rock ring at offset 0 / 15, wall ring at 1 / 14, a 12 × 12 interior per cell): spawn groups a–d in the interior
 * corners (≥ 4.4 u from every door), the elite anchor and the font / stairs / gate on the room centre, a chest below the
 * centre, the trapdoor left of it; door sockets are the two centre tiles of a cell edge on the wall ring.
 *
 * Pure; content imports only sim types. `genVersion` 1 and `contentHash` 'w0' are placeholders that `generateFloor`
 * overwrites with `dungeonVersions()`.
 *
 * Inc 3 W0 delta (lead): `OSSUARY_VIGIL_FALLBACK_FLOOR` — an authored GEN_VERSION 2 floor 3 (5 × 5, SPEC §6.1, §6.12) for
 * D (the 34 × 34 arena chamber, the antechamber), E (the floor map's boss marker) and F (the arena transition, the boss
 * flow) before B's generator change lands, and B's SPEC §6.5 step-10 fallback for floor 3 once GEN_VERSION is 2. R = 12:
 * main path of 8 ending at the ANTECHAMBER (role 'antechamber', marker 'font', an Ichor Font; `exit === antechamber`),
 * 1 elite at 71 % depth, 5 combat incl. 1 unlit, 3 transits, 1 treasure leaf; the secret under a branch combat; the
 * 2 × 2 Vigil ARENA (role 'boss', marker 'boss', not a regular room) south of the antechamber, its door sealable, its
 * `vigil` sockets (boss start, three choir alcoves) in the rectangle stamp's open 28 × 28 interior. Separate from
 * OSSUARY_FALLBACK_FLOORS (whose floor 3 stays the Inc 2 sealed-gate floor `generateFloor` falls back to under GEN_VERSION
 * 1); B wires it as floor 3's fallback with the GEN_VERSION bump. `tests/fixtures/layouts/floor3-vigil.json` is a
 * byte-equal copy (drift-pinned in tests/dungeon-inc3-w0-stubs.test.ts).
 */
import type { DungeonLayout, Edge, EliteModifierId, EncounterPlan, PlacedDoor, RoomInstance, SpawnSocket } from '../../../sim/dungeon/types';
import type { RoomRole, Vec2 } from '../../../sim/types';
import { FLOORS_PER_DESCENT, ossuaryArea } from './descents';
import { OSSUARY_GRID } from './recipe';
import { UNLIT_TAG } from './theme';

type Def = readonly [defId: string, socket: number, elite?: EliteModifierId];
type Trigger = EncounterPlan['packs'][number]['trigger'];

interface RoomDesc {
  id: number; role: RoomRole; cx: number; cy: number;
  /** Cells wide (2 × 1 rooms; default 1). */
  w?: 1 | 2;
  /** Cells tall (Inc 3 W0: the 2 × 2 Vigil arena; default 1). */
  h?: 1 | 2;
  unlit?: boolean;
  /** Pack defs in pack order (pack 2 rises when ≤ 2 foes remain or after 12 s, SPEC §6.7). */
  packs?: readonly (readonly Def[])[];
  motif?: string;
  budget?: number;
}

interface FloorDesc {
  floor: 1 | 2 | 3;
  rooms: readonly RoomDesc[];
  /** Door edges [a, b]; edge id = index. Main path edges first, then branches, then the loop. */
  doors: readonly (readonly [number, number])[];
  mainPath: readonly number[];
  /** [host room id, secret room id]: the trapdoor link (an Edge of kind 'secretLink'). */
  secretLink: readonly [number, number];
  /** Inc 3 W0: grid height in cells (default OSSUARY_GRID.cellsH) and the layout's genVersion (default 1). */
  cellsH?: number;
  genVersion?: number;
}

const PACK2: Trigger = { remainingAtMost: 2, orAfterSec: 12 };
/** Socket ids of the stamp's spawn layout: a–d corners 0–3, the elite anchor 4. */
const A = 0, B = 1, C = 2, D = 3, E = 4;

const FLOORS: readonly FloorDesc[] = [
  {
    floor: 1,
    rooms: [
      { id: 0, role: 'entry', cx: 0, cy: 0 },
      { id: 1, role: 'transit', cx: 1, cy: 0 },
      { id: 2, role: 'combat', cx: 2, cy: 0, motif: 'husk_choir', budget: 5,
        packs: [[['husk', A], ['husk', B], ['husk', C], ['husk', D], ['husk', A]]] },
      { id: 3, role: 'font', cx: 3, cy: 0 },
      { id: 4, role: 'combat', cx: 3, cy: 1, unlit: true, motif: 'knights_watch', budget: 7,
        packs: [[['husk', A], ['husk', B], ['husk', C], ['husk', D], ['grave_knight', E]]] },
      { id: 5, role: 'elite', cx: 3, cy: 2, motif: 'knights_watch', budget: 14,
        packs: [[['husk', A], ['husk', B], ['grave_knight', E, 'ironclad']], [['husk', C], ['husk', D], ['husk', A]]] },
      { id: 6, role: 'combat', cx: 2, cy: 2, motif: 'hound_run', budget: 5,
        packs: [[['husk', A], ['gorehound', B], ['gorehound', D]]] },
      { id: 7, role: 'exit', cx: 1, cy: 2 },
      { id: 8, role: 'combat', cx: 2, cy: 1, motif: 'pyre_cell', budget: 5,
        packs: [[['husk', A], ['husk', B], ['husk', C], ['ash_cultist', D]]] },
      { id: 9, role: 'transit', cx: 4, cy: 1, motif: 'stragglers', budget: 1, packs: [[['husk', B]]] },
      { id: 10, role: 'transit', cx: 4, cy: 2 },
      { id: 11, role: 'treasure', cx: 1, cy: 1 },
      { id: 12, role: 'treasure', cx: 4, cy: 0 },
      { id: 13, role: 'secret', cx: 0, cy: 2 },
    ],
    doors: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [2, 8], [8, 11], [4, 9], [9, 12], [5, 10]],
    mainPath: [0, 1, 2, 3, 4, 5, 6, 7],
    secretLink: [8, 13],
  },
  {
    floor: 2,
    rooms: [
      { id: 0, role: 'entry', cx: 0, cy: 1 },
      { id: 1, role: 'combat', cx: 1, cy: 1, motif: 'bone_rite', budget: 5,
        packs: [[['husk', A], ['husk', B], ['bone_caller', E]]] },
      { id: 2, role: 'transit', cx: 2, cy: 1 },
      { id: 3, role: 'combat', cx: 3, cy: 1, unlit: true, motif: 'pyre_cell', budget: 7,
        packs: [[['husk', A], ['husk', B], ['husk', C], ['ash_cultist', D], ['ash_cultist', B]]] },
      { id: 4, role: 'elite', cx: 3, cy: 2, motif: 'hound_run', budget: 14,
        packs: [[['husk', A], ['grave_knight', B], ['gorehound', E, 'frenzied']], [['husk', C], ['husk', D]]] },
      { id: 5, role: 'transit', cx: 2, cy: 2, motif: 'stragglers', budget: 2, packs: [[['husk', A], ['husk', D]]] },
      { id: 6, role: 'combat', cx: 1, cy: 2, motif: 'knights_watch', budget: 5,
        packs: [[['husk', A], ['husk', C], ['grave_knight', E]]] },
      { id: 7, role: 'exit', cx: 1, cy: 3 },
      { id: 8, role: 'combat', cx: 0, cy: 0, w: 2, motif: 'knights_watch', budget: 8,
        packs: [[['husk', A], ['husk', B], ['husk', C], ['ash_cultist', D], ['grave_knight', E]]] },
      { id: 9, role: 'transit', cx: 2, cy: 0 },
      { id: 10, role: 'elite', cx: 3, cy: 0, motif: 'pyre_cell', budget: 14,
        packs: [[['husk', A], ['gorehound', B], ['ash_cultist', E, 'ironclad']], [['gorehound', C], ['husk', D]]] },
      { id: 11, role: 'treasure', cx: 4, cy: 0, motif: 'treasure_guard', budget: 4,
        packs: [[['husk', A], ['husk', B], ['gorehound', D]]] },
      { id: 12, role: 'secret', cx: 4, cy: 3 },
    ],
    // Main path, branches, then the loop 10–3 (graph distance 3; it bypasses no elite).
    doors: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [1, 8], [2, 9], [9, 10], [10, 11], [10, 3]],
    mainPath: [0, 1, 2, 3, 4, 5, 6, 7],
    secretLink: [8, 12],
  },
  {
    floor: 3,
    rooms: [
      { id: 0, role: 'entry', cx: 0, cy: 0 },
      { id: 1, role: 'combat', cx: 1, cy: 0, motif: 'husk_choir', budget: 5,
        packs: [[['husk', A], ['husk', B], ['husk', C], ['husk', D], ['husk', B]]] },
      { id: 2, role: 'transit', cx: 2, cy: 0 },
      { id: 3, role: 'combat', cx: 3, cy: 0, motif: 'hound_run', budget: 5,
        packs: [[['husk', C], ['gorehound', A], ['gorehound', B]]] },
      { id: 4, role: 'font', cx: 3, cy: 1 },
      { id: 5, role: 'combat', cx: 2, cy: 1, unlit: true, motif: 'knights_watch', budget: 7,
        packs: [[['husk', A], ['husk', B], ['ash_cultist', C], ['grave_knight', E]]] },
      { id: 6, role: 'elite', cx: 2, cy: 2, motif: 'bone_rite', budget: 16,
        packs: [[['husk', A], ['bone_caller', B], ['grave_knight', E, 'frenzied']], [['ash_cultist', C], ['husk', D]]] },
      { id: 7, role: 'transit', cx: 2, cy: 3, motif: 'stragglers', budget: 1, packs: [[['husk', D]]] },
      { id: 8, role: 'exit', cx: 3, cy: 3 },
      { id: 9, role: 'combat', cx: 1, cy: 1, motif: 'bone_rite', budget: 5,
        packs: [[['husk', A], ['husk', D], ['bone_caller', E]]] },
      { id: 10, role: 'transit', cx: 4, cy: 1 },
      { id: 11, role: 'treasure', cx: 0, cy: 1 },
      { id: 12, role: 'secret', cx: 0, cy: 3 },
    ],
    doors: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [1, 9], [9, 11], [4, 10]],
    mainPath: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    secretLink: [10, 12],
  },
];

/**
 * Inc 3 W0: floor 3 under GEN_VERSION 2 (see the module doc). Ids: main path 0–7 (7 = the antechamber), branches 8–11,
 * the secret 12, the Vigil arena 13 (cells (3, 3)–(4, 4)).
 */
const VIGIL_FLOOR: FloorDesc = {
  floor: 3, cellsH: 5, genVersion: 2,
  rooms: [
    { id: 0, role: 'entry', cx: 0, cy: 0 },
    { id: 1, role: 'transit', cx: 1, cy: 0 },
    { id: 2, role: 'combat', cx: 1, cy: 1, motif: 'husk_choir', budget: 5,
      packs: [[['husk', A], ['husk', B], ['husk', C], ['husk', D], ['husk', B]]] },
    { id: 3, role: 'combat', cx: 1, cy: 2, unlit: true, motif: 'knights_watch', budget: 7,
      packs: [[['husk', A], ['husk', B], ['ash_cultist', C], ['grave_knight', E]]] },
    { id: 4, role: 'transit', cx: 2, cy: 2, motif: 'stragglers', budget: 1, packs: [[['husk', D]]] },
    { id: 5, role: 'elite', cx: 2, cy: 1, motif: 'bone_rite', budget: 16,
      packs: [[['husk', A], ['bone_caller', B], ['grave_knight', E, 'frenzied']], [['ash_cultist', C], ['husk', D]]] },
    { id: 6, role: 'combat', cx: 3, cy: 1, motif: 'hound_run', budget: 5,
      packs: [[['husk', C], ['gorehound', A], ['gorehound', B]]] },
    { id: 7, role: 'antechamber', cx: 3, cy: 2 },
    { id: 8, role: 'combat', cx: 0, cy: 2, motif: 'bone_rite', budget: 5,
      packs: [[['husk', A], ['husk', D], ['bone_caller', E]]] },
    { id: 9, role: 'treasure', cx: 0, cy: 3 },
    { id: 10, role: 'combat', cx: 4, cy: 1, motif: 'pyre_cell', budget: 5,
      packs: [[['husk', A], ['husk', B], ['husk', C], ['ash_cultist', D]]] },
    { id: 11, role: 'transit', cx: 2, cy: 0 },
    { id: 12, role: 'secret', cx: 1, cy: 4 },
    { id: 13, role: 'boss', cx: 3, cy: 3, w: 2, h: 2 },
  ],
  doors: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [3, 8], [8, 9], [6, 10], [1, 11], [7, 13]],
  mainPath: [0, 1, 2, 3, 4, 5, 6, 7],
  secretLink: [8, 12],
};

const T = OSSUARY_GRID.cellTiles;
const BORDER = OSSUARY_GRID.border;
const SEALED_ROLES: ReadonlySet<RoomRole> = new Set(['combat', 'elite']);

/** Floor tile of a footprint's top-left corner. */
const origin = (r: RoomDesc): Vec2 => ({ x: BORDER + T * r.cx, y: BORDER + T * r.cy });
const at = (r: RoomDesc, ox: number, oy: number): Vec2 => { const o = origin(r); return { x: o.x + ox, y: o.y + oy }; };
const widthOf = (r: RoomDesc): number => r.w ?? 1;
const heightOf = (r: RoomDesc): number => r.h ?? 1;

function marker(r: RoomDesc, floor: number): RoomInstance['marker'] {
  switch (r.role) {
    case 'elite': return 'elite';
    case 'treasure': return 'treasure';
    case 'font': case 'antechamber': return 'font';
    case 'boss': return 'boss';
    case 'exit': return floor === FLOORS_PER_DESCENT ? 'gate' : 'stairs';
    default: return 'unknown';
  }
}

function spawnSockets(r: RoomDesc): SpawnSocket[] {
  const w = widthOf(r);
  const far = T * w - 3.5;
  return [
    { id: A, pos: at(r, 3.5, 3.5), group: 'a' }, { id: B, pos: at(r, far, 3.5), group: 'b' },
    { id: C, pos: at(r, 3.5, 12.5), group: 'c' }, { id: D, pos: at(r, far, 12.5), group: 'd' },
    { id: E, pos: at(r, (T * w) / 2, T / 2), group: 'elite' },
  ];
}

function encounterOf(r: RoomDesc): EncounterPlan | null {
  if (!r.packs || r.packs.length === 0) return null;
  return {
    budget: r.budget ?? 0, motif: r.motif ?? 'fixture',
    packs: r.packs.map((defs, k) => ({
      defs: defs.map(([defId, socket, elite]) => (elite ? { defId, socket, elite } : { defId, socket })),
      trigger: k === 0 ? 'enter' : PACK2,
    })),
  };
}

/** The door of room `a` towards room `b` (edge id `id`): the two centre tiles of the shared cell edge, on a's wall ring. */
function doorBetween(a: RoomDesc, b: RoomDesc, id: number, sealable: boolean): PlacedDoor {
  for (let i = 0; i < widthOf(a); i++) {
    for (let j = 0; j < widthOf(b); j++) {
      const ax = a.cx + i, bx = b.cx + j;
      const dx = bx - ax, dy = b.cy - a.cy;
      if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
      const cellX = BORDER + T * ax, cellY = BORDER + T * a.cy;
      const o = origin(a);
      let edge: PlacedDoor['edge'];
      let tiles: [Vec2, Vec2];
      if (dy === -1) { edge = 'n'; tiles = [{ x: cellX + 7, y: o.y + 1 }, { x: cellX + 8, y: o.y + 1 }]; }
      else if (dy === 1) { edge = 's'; tiles = [{ x: cellX + 7, y: o.y + T - 2 }, { x: cellX + 8, y: o.y + T - 2 }]; }
      else if (dx === 1) { edge = 'e'; tiles = [{ x: o.x + T * widthOf(a) - 2, y: cellY + 7 }, { x: o.x + T * widthOf(a) - 2, y: cellY + 8 }]; }
      else { edge = 'w'; tiles = [{ x: o.x + 1, y: cellY + 7 }, { x: o.x + 1, y: cellY + 8 }]; }
      return { id, edge, tiles, to: b.id, sealable };
    }
  }
  throw new Error(`fallback floor: rooms ${a.id} and ${b.id} share no cell edge`);
}

/** Expand one floor description into a DungeonLayout (runSeed / descent / area substituted by `fallbackLayout`). */
function buildFloor(f: FloorDesc): DungeonLayout {
  const byId = new Map(f.rooms.map((r) => [r.id, r] as const));
  const get = (id: number): RoomDesc => {
    const r = byId.get(id);
    if (!r) throw new Error(`fallback floor ${f.floor}: no room ${id}`);
    return r;
  };
  const edges: Edge[] = f.doors.map(([a, b], id) => ({ id, a, b, kind: 'door' }));
  const [hostId, secretId] = f.secretLink;
  edges.push({ id: edges.length, a: hostId, b: secretId, kind: 'secretLink' });

  // Depth: BFS over doors from the entry; the secret is one deeper than its host.
  const depth = new Map<number, number>([[f.mainPath[0], 0]]);
  const queue = [f.mainPath[0]];
  while (queue.length > 0) {
    const id = queue.shift() as number;
    for (const e of edges) {
      if (e.kind !== 'door' || (e.a !== id && e.b !== id)) continue;
      const n = e.a === id ? e.b : e.a;
      if (!depth.has(n)) { depth.set(n, (depth.get(id) ?? 0) + 1); queue.push(n); }
    }
  }
  depth.set(secretId, (depth.get(hostId) ?? 0) + 1);

  let chestId = 0;
  const host = get(hostId), secretRoom = get(secretId);
  const trapdoor = at(host, 5.5, 9.5);
  const rooms: RoomInstance[] = f.rooms.map((r) => {
    const w = widthOf(r), h = heightOf(r);
    const sealed = SEALED_ROLES.has(r.role) || r.role === 'boss' || (r.role === 'treasure' && !!r.packs);
    const doors = edges.filter((e) => e.kind === 'door' && (e.a === r.id || e.b === r.id))
      .map((e) => doorBetween(r, get(e.a === r.id ? e.b : e.a), e.id, sealed));
    const centre = at(r, (T * w) / 2, (T * h) / 2);
    const room: RoomInstance = {
      id: r.id, templateId: `oss.fixture.${r.role === 'exit' && f.floor === FLOORS_PER_DESCENT ? 'gate' : r.role}${w === 2 ? (h === 2 ? '_2x2' : '_2x1') : ''}`,
      role: r.role, cell: { cx: r.cx, cy: r.cy }, cells: { w, h }, rot: 0, mirror: false,
      depth: depth.get(r.id) ?? 0, critical: f.mainPath.includes(r.id), tags: r.unlit ? [UNLIT_TAG] : [],
      doors, spawns: r.packs ? spawnSockets(r) : [], chests: [], encounter: encounterOf(r), marker: marker(r, f.floor),
    };
    if (r.role === 'elite') room.elite = centre;
    if (r.role === 'treasure' || r.role === 'secret') room.chests.push({ id: chestId++, pos: at(r, (T * w) / 2, 10.5) });
    if (r.role === 'font' || r.role === 'antechamber') room.font = centre;
    // Inc 3 W0: the arena's boss start (south of the centre, facing the door) and its three choir alcoves.
    if (r.role === 'boss') room.vigil = { start: at(r, (T * w) / 2, (T * h) / 2 + 2), choir: [at(r, 6.5, 8.5), at(r, T * w - 6.5, 8.5), at(r, (T * w) / 2, T * h - 4.5)] };
    if (r.role === 'exit' && f.floor === FLOORS_PER_DESCENT) room.gate = centre;
    else if (r.role === 'exit') room.stairs = centre;
    if (r.role === 'secret') room.tablet = at(r, 11.5, 7.5);
    return room;
  });
  const exit = f.mainPath[f.mainPath.length - 1];
  const antechamber = f.rooms.find((r) => r.role === 'antechamber')?.id ?? null;
  const boss = f.rooms.find((r) => r.role === 'boss')?.id ?? null;
  return {
    dungeonId: 'ossuary', runSeed: 0, descent: 1, floor: f.floor, areaLevel: ossuaryArea(1, f.floor),
    genVersion: f.genVersion ?? 1, contentHash: 'w0', hash: `fallback-f${f.floor}${boss !== null ? '-vigil' : ''}`,
    cellsW: OSSUARY_GRID.cellsW, cellsH: f.cellsH ?? OSSUARY_GRID.cellsH, rooms, edges,
    entry: f.mainPath[0], exit, antechamber, boss, mainPath: [...f.mainPath],
    secret: { roomId: secretId, hostId, trapdoor, arrival: at(secretRoom, T / 2, 6.5), ladder: at(secretRoom, T / 2, 3.5) },
  };
}

/** Floors 1–3 as authored (runSeed 0, Descent I). Deep-frozen: copy with `fallbackLayout`. */
export const OSSUARY_FALLBACK_FLOORS: readonly [DungeonLayout, DungeonLayout, DungeonLayout] = deepFreeze(
  FLOORS.map(buildFloor) as [DungeonLayout, DungeonLayout, DungeonLayout],
);

/** Inc 3 W0: the authored GEN_VERSION 2 floor 3 with the antechamber and the Vigil arena (runSeed 0, Descent I). Deep-frozen. */
export const OSSUARY_VIGIL_FALLBACK_FLOOR: DungeonLayout = deepFreeze(buildFloor(VIGIL_FLOOR));

/** Inc 3 W0: a fresh, mutable copy of the Vigil floor with `runSeed`, `descent` and that Descent's floor-3 area substituted. */
export function vigilFallbackLayout(runSeed: number, descent: number): DungeonLayout {
  const copy = JSON.parse(JSON.stringify(OSSUARY_VIGIL_FALLBACK_FLOOR)) as DungeonLayout;
  copy.runSeed = runSeed >>> 0;
  copy.descent = descent;
  copy.areaLevel = ossuaryArea(descent, FLOORS_PER_DESCENT);
  return copy;
}

/**
 * The authored floor for `floor` (clamped to 1..3) as a fresh, mutable copy with `runSeed`, `descent` and the area level
 * of that Descent substituted (SPEC §6.5 step 10). Pure.
 */
export function fallbackLayout(runSeed: number, descent: number, floor: number): DungeonLayout {
  const f = Math.min(FLOORS_PER_DESCENT, Math.max(1, Math.floor(floor)));
  const copy = JSON.parse(JSON.stringify(OSSUARY_FALLBACK_FLOORS[f - 1])) as DungeonLayout;
  copy.runSeed = runSeed >>> 0;
  copy.descent = descent;
  copy.areaLevel = ossuaryArea(descent, f);
  return copy;
}

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v as object)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
}
