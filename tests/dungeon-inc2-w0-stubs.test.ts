/**
 * Inc 2 W0 delta, stream B (M2_PLAN §3.4; SPEC §2.9 W0 stub rules; Inc 1 precedent 4a34088). Seeded by the lead;
 * OWNER: stream B. Pins every documented default B replaces in Inc 2 — when you replace a stub, edit only this file:
 *  - `generateFloor` STUB = the authored floor (OSSUARY_FALLBACK_FLOORS) with the inputs substituted, deep-equal to
 *    tests/fixtures/layouts/floor<N>.json (the drift guard stays after B's generator lands: the fallback is SPEC §6.5
 *    step 10); `dungeonVersions()` = { 1, 'w0', ENCOUNTER_VERSION };
 *  - the authored floors meet the SPEC §6.2 / §6.6 quotas and the §6.7 budgets (they ARE B's fallback, so this outlives
 *    the stub);
 *  - `roomMap` / `floorMap` W0 RECTANGLE STAMP (sizes, frames, open doors, side tables) — B's template stamp keeps the
 *    frames, sizes and side tables;
 *  - the director STUBS (`startDungeonRoom` HUD and views, `roomProgress` echo, `cancelExit`, `takeInWorldExit`);
 *  - FINAL helpers (`invalidateRoutes`, the Ossuary drop keys, `chamberSeed`, `exitTarget`, the area table) and the
 *    Ossuary HUD fixtures of tests/fixtures/dungeonHud.ts.
 * Since the Inc 2 integration these cases run against B's REAL generator, template stamp and director (the W0 stubs
 * are gone); the file name is kept for history. The full director rules live in tests/dungeon-director.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { hash32 } from '../src/core/rng';
import { ENEMIES } from '../src/content/enemies';
import {
  DESCENT_COUNT, FLOORS_PER_DESCENT, OSSUARY_DESCENTS, OSSUARY_FLOORS, SEALED_GATE_TEXT, SHIFTED_NOTICE, ossuaryArea, vigilArea,
} from '../src/content/dungeons/ossuary/descents';
import { ENCOUNTER_VERSION } from '../src/content/dungeons/ossuary/encounters';
import { OSSUARY_FALLBACK_FLOORS, fallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { OSSUARY_GRID } from '../src/content/dungeons/ossuary/recipe';
import { OSSUARY_ROOMS } from '../src/content/dungeons/ossuary/rooms';
import { OSSUARY_THEME, UNLIT_TAG } from '../src/content/dungeons/ossuary/theme';
import { createArenaMap, startLab } from '../src/sim/arena';
import { cancelExit, dungeonHud, interactables, roomProgress, startDungeonRoom, takeInWorldExit, updateDungeon } from '../src/sim/dungeon/director';
import { chamberSeed, exitTarget } from '../src/sim/dungeon/flow';
import { GEN_VERSION, dungeonVersions, generateFloor } from '../src/sim/dungeon/generate';
import { ossuaryChestKey, ossuarySecretKey, ossuarySpawnKey, ossuaryUrnKey, ossuaryVigilKey } from '../src/sim/dungeon/keys';
import { dungeonLayout, floorSize, mapDungeonInfo, roomFootprint, roomIdAt, roomOrigin } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import type { DungeonLayout, InteractableView, RoomInstance } from '../src/sim/dungeon/types';
import { invalidateRoutes, routeWaypoint } from '../src/sim/enemies/route';
import type { FxEvent, GameEvents, MapData } from '../src/sim/types';
import { World } from '../src/sim/world';
import { ossuaryHud, ossuaryHudGate, ossuaryHudSealed, ossuaryHudStairs } from './fixtures/dungeonHud';
import { FIXTURE_LAYOUTS, fixtureLayout } from './fixtures/layouts';
import { makeChamberWorld, makeDungeonWorld } from './helpers/dungeonWorld';
import { worldHash } from './helpers/simHash';

/** SPEC §6.7 threat costs (an elite adds 6); the authored floors must match them exactly (review fix). */
const SPEC_THREAT: Readonly<Record<string, number>> = { husk: 1, gorehound: 2, ash_cultist: 2, bone_caller: 3, grave_knight: 3 };
const SPEC_ELITE_THREAT = 6;

const regular = (l: DungeonLayout): RoomInstance[] => l.rooms.filter((r) => r.role !== 'secret');
const room = (l: DungeonLayout, id: number): RoomInstance => l.rooms.find((r) => r.id === id)!;
const walkable = (m: MapData, x: number, y: number): boolean => x >= 0 && y >= 0 && x < m.width && y < m.height && m.solid[y * m.width + x] === 0;

/** Rooms reachable from the entry over door edges (the trapdoor link closed). */
function reachable(l: DungeonLayout): Set<number> {
  const seen = new Set([l.entry]);
  const queue = [l.entry];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const e of l.edges) {
      if (e.kind !== 'door' || (e.a !== id && e.b !== id)) continue;
      const n = e.a === id ? e.b : e.a;
      if (!seen.has(n)) { seen.add(n); queue.push(n); }
    }
  }
  return seen;
}

/** Walkable tiles reachable from a start tile (4-connected). */
function flood(m: MapData, sx: number, sy: number): Set<number> {
  const out = new Set<number>([sy * m.width + sx]);
  const queue = [[sx, sy]];
  while (queue.length > 0) {
    const [x, y] = queue.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!walkable(m, nx, ny) || out.has(ny * m.width + nx)) continue;
      out.add(ny * m.width + nx);
      queue.push([nx, ny]);
    }
  }
  return out;
}

describe('the authored fallback floors and the layout fixtures (B; SPEC §6.5 step 10)', () => {
  // B, Inc 2: generateFloor is the real generator (tests/dungeon-gen.test.ts); the authored floors stay its step-10
  // fallback, and the fixtures stay byte-equal to them (the drift guard).
  it('fallbackLayout(0, 1, n) deep-equals the authored floor and tests/fixtures/layouts/floor<n>.json', () => {
    for (const n of [1, 2, 3] as const) {
      expect(fallbackLayout(0, 1, n)).toEqual(OSSUARY_FALLBACK_FLOORS[n - 1]);
      expect(fixtureLayout(n)).toEqual(OSSUARY_FALLBACK_FLOORS[n - 1]);
    }
    expect(FIXTURE_LAYOUTS).toHaveLength(3);
  });

  it('the generator substitutes runSeed, descent and the area; stamps this build\'s versions; pure (fresh copies)', () => {
    const l = generateFloor(77, 5, 3);
    expect([l.runSeed, l.descent, l.floor, l.areaLevel]).toEqual([77, 5, 3, 16]);
    expect([l.genVersion, l.contentHash]).toEqual([GEN_VERSION, dungeonVersions().contentHash]);
    expect(l.contentHash).not.toBe('w0');
    expect(l.hash).not.toMatch(/^fallback/);
    expect(generateFloor(77, 5, 3)).toEqual(l);
    expect(generateFloor(77, 5, 3)).not.toBe(l);
    expect(generateFloor(1, 1, 9).floor).toBe(3);
    expect(fallbackLayout(3, 2, 1).areaLevel).toBe(5);
    expect(dungeonVersions()).toEqual({ genVersion: 2, contentHash: l.contentHash, encounterVersion: ENCOUNTER_VERSION }); // Inc 3: GEN_VERSION 2 (R1)
    expect(ENCOUNTER_VERSION).toBe(2); // Inc 3: the ossuary keepers (B)
  });
});

describe('the authored floors meet the SPEC §6.2 / §6.6 quotas (B fallback)', () => {
  for (const n of [1, 2, 3] as const) {
    const l = fixtureLayout(n);
    it(`floor ${n}: 12–13 regular rooms, 5–6 sealed encounters, ≥ 1 chest, exactly 1 secret behind its trapdoor`, () => {
      const reg = regular(l);
      expect(reg.length).toBeGreaterThanOrEqual(12);
      expect(reg.length).toBeLessThanOrEqual(13);
      const enc = reg.filter((r) => r.role === 'combat' || r.role === 'elite');
      expect(enc.length).toBeGreaterThanOrEqual(5);
      expect(enc.length).toBeLessThanOrEqual(6);
      for (const r of enc) expect(r.encounter, `room ${r.id}`).not.toBeNull();
      expect(l.rooms.reduce((k, r) => k + r.chests.length, 0)).toBeGreaterThanOrEqual(1);
      expect(l.rooms.filter((r) => r.role === 'secret')).toHaveLength(1);
      expect(l.secret.roomId).toBe(l.rooms.find((r) => r.role === 'secret')!.id);
      const reach = reachable(l);
      for (const r of reg) expect(reach.has(r.id), `room ${r.id} reachable`).toBe(true);
      expect(reach.has(l.secret.roomId)).toBe(false);
      expect(l.edges.filter((e) => e.kind === 'secretLink')).toEqual([expect.objectContaining({ a: l.secret.hostId, b: l.secret.roomId })]);
      expect(room(l, l.secret.roomId).doors).toEqual([]);
      expect(['combat', 'transit', 'treasure']).toContain(room(l, l.secret.hostId).role);
      expect(l.mainPath.slice(0, 2)).not.toContain(l.secret.hostId);
      expect(reg.filter((r) => r.tags.includes(UNLIT_TAG) && r.role === 'combat')).toHaveLength(1);
    });

    it(`floor ${n}: main path, role placement and the exit`, () => {
      const main = l.mainPath;
      expect(main.length).toBeGreaterThanOrEqual(7);
      expect(main.length).toBeLessThanOrEqual(9);
      expect(main[0]).toBe(l.entry);
      expect(main[main.length - 1]).toBe(l.exit);
      expect(room(l, l.entry).role).toBe('entry');
      const exit = room(l, l.exit);
      expect(exit.role).toBe('exit');
      if (n === 3) {
        expect(exit.marker).toBe('gate');
        expect(exit.gate).toBeDefined();
        expect(exit.stairs).toBeUndefined();
      } else {
        expect(exit.marker).toBe('stairs');
        expect(exit.stairs).toBeDefined();
      }
      const depth = (id: number): number => main.indexOf(id) / (main.length - 1);
      const mainElites = main.filter((id) => room(l, id).role === 'elite');
      expect(mainElites).toHaveLength(1);
      if (n === 1) expect(depth(mainElites[0])).toBeGreaterThanOrEqual(0.6);
      else { expect(depth(mainElites[0])).toBeGreaterThanOrEqual(0.55); expect(depth(mainElites[0])).toBeLessThanOrEqual(0.8); }
      for (let i = 1; i < main.length; i++) expect(room(l, main[i]).role === 'transit' && room(l, main[i - 1]).role === 'transit').toBe(false);
      for (const f of regular(l).filter((r) => r.role === 'font')) { expect(depth(f.id)).toBeGreaterThanOrEqual(0.4); expect(depth(f.id)).toBeLessThanOrEqual(0.6); }
      for (const t of regular(l).filter((r) => r.role === 'treasure')) {
        expect(t.critical).toBe(false);
        expect(t.doors).toHaveLength(1);
        expect(t.chests).toHaveLength(1);
      }
      expect(reg2x1(l) <= 2).toBe(true);
    });

    it(`floor ${n}: encounter budgets follow SPEC §6.7 — threat cost = budget, elite escorts 5 + (f − 1), packs by budget`, () => {
      for (const r of l.rooms) {
        if (!r.encounter) continue;
        const defs = r.encounter.packs.flatMap((p) => p.defs);
        const cost = (d: (typeof defs)[number]): number => SPEC_THREAT[d.defId] + (d.elite ? SPEC_ELITE_THREAT : 0);
        expect(defs.reduce((s, d) => s + cost(d), 0), `room ${r.id} threat`).toBe(r.encounter.budget);
        expect(r.encounter.packs.length, `room ${r.id} packs`).toBe(r.encounter.budget > 8 ? 2 : 1);
        if (r.role === 'elite') expect(defs.filter((d) => !d.elite).reduce((s, d) => s + cost(d), 0), `room ${r.id} escorts`).toBe(5 + (n - 1));
        else if (r.role === 'combat') expect(r.encounter.budget, `room ${r.id}`).toBe((r.cells.w === 2 ? 8 : 5) + (r.tags.includes(UNLIT_TAG) ? 2 : 0));
        else if (r.role === 'treasure') expect(r.encounter.budget, `room ${r.id}`).toBe(4);
        else if (r.role === 'transit') expect(defs.length <= 2 && defs.every((d) => d.defId === 'husk'), `room ${r.id} stragglers`).toBe(true);
        else expect.fail(`room ${r.id}: a ${r.role} room has an encounter`);
      }
    });

    it(`floor ${n}: doors pair up across shared cell edges; sockets clear of doors; plans name real foes and sockets`, () => {
      for (const e of l.edges.filter((x) => x.kind === 'door')) {
        const da = room(l, e.a).doors.find((d) => d.id === e.id)!, db = room(l, e.b).doors.find((d) => d.id === e.id)!;
        expect(da.to).toBe(e.b);
        expect(db.to).toBe(e.a);
        const opposite: Record<string, string> = { n: 's', s: 'n', e: 'w', w: 'e' };
        expect(opposite[da.edge]).toBe(db.edge);
        // The two socket rows face each other across the two lane tiles (3 tiles apart).
        const dist = Math.abs(da.tiles[0].x - db.tiles[0].x) + Math.abs(da.tiles[0].y - db.tiles[0].y);
        expect(dist).toBe(3);
      }
      for (const r of l.rooms) {
        for (const s of r.spawns) {
          for (const d of r.doors) for (const t of d.tiles) expect(Math.hypot(s.pos.x - (t.x + 0.5), s.pos.y - (t.y + 0.5)), `room ${r.id} socket ${s.id}`).toBeGreaterThanOrEqual(4);
        }
        if (!r.encounter) continue;
        const defs = r.encounter.packs.flatMap((p) => p.defs);
        for (const d of defs) {
          expect(ENEMIES[d.defId], d.defId).toBeDefined();
          expect(r.spawns.some((s) => s.id === d.socket), `room ${r.id} socket ${d.socket}`).toBe(true);
        }
        expect(r.encounter.packs[0].trigger).toBe('enter');
        if (r.role === 'elite') expect(defs.filter((d) => d.elite)).toHaveLength(1);
        else expect(defs.some((d) => d.elite)).toBe(false);
      }
    });
  }

  it('one 2 × 1 room exists across the fixtures (D: the 34 × 18 chamber), off the main path', () => {
    const wide = FIXTURE_LAYOUTS.flatMap((l) => l.rooms.filter((r) => r.cells.w === 2));
    expect(wide.length).toBeGreaterThanOrEqual(1);
    for (const r of wide) expect(r.critical).toBe(false);
  });
});

function reg2x1(l: DungeonLayout): number {
  return l.rooms.filter((r) => r.cells.w * r.cells.h > 1).length;
}

describe('roomMap / floorMap on the fixture layouts (B\'s template stamp: frames, sizes, side tables)', () => {
  const l = fixtureLayout(2);

  it('chamber sizes 18 × 18 and 34 × 18; open doors; lanes to the map edge; theme, ambient, wallMask = solid', () => {
    const m = roomMap(l, 1);
    expect([m.width, m.height]).toEqual([18, 18]);
    expect(m.theme).toBe('ossuary');
    expect(m.ambientColor).toBe(OSSUARY_THEME.ambient);
    expect(m.wallMask).toBeDefined();
    expect([...m.solid]).toEqual([...m.wallMask!]);
    const wide = roomMap(l, 8);
    expect([wide.width, wide.height]).toEqual([34, 18]);
    const o = mapDungeonInfo(m)!.origin;
    expect(o).toEqual(roomOrigin(l, 1));
    for (const d of room(l, 1).doors) {
      for (const t of d.tiles) expect(walkable(m, t.x - o.x, t.y - o.y), `door ${d.id}`).toBe(true);
    }
    // Every door lane reaches the map edge; the interior is one walkable region holding the room centre.
    const centre = flood(m, Math.floor(m.playerSpawn.x), Math.floor(m.playerSpawn.y));
    const edgeTiles = [...centre].filter((i) => { const x = i % m.width, y = Math.floor(i / m.width); return x === 0 || y === 0 || x === m.width - 1 || y === m.height - 1; });
    expect(edgeTiles.length).toBe(2 * room(l, 1).doors.length);
    expect(m.enemySpawns).toHaveLength(room(l, 1).spawns.length);
  });

  it('side tables: dungeonLayout, mapDungeonInfo (chamber / floor), roomIdAt; unregistered maps answer undefined / -1', () => {
    const m = roomMap(l, 3);
    expect(dungeonLayout(m)).toBe(l);
    expect(mapDungeonInfo(m)).toMatchObject({ presentation: 'chamber', roomId: 3, rooms: [{ roomId: 3, x: 1, y: 1, w: 16, h: 16 }] });
    expect(roomIdAt(m, 9, 9)).toBe(3);
    expect(roomIdAt(m, 0, 0)).toBe(-1);
    const f = floorMap(l);
    expect([f.width, f.height]).toEqual([OSSUARY_GRID.cellTiles * 5 + 2, OSSUARY_GRID.cellTiles * 4 + 2]);
    expect([f.width, f.height]).toEqual([floorSize(l).width, floorSize(l).height]);
    expect(mapDungeonInfo(f)).toMatchObject({ presentation: 'floor', roomId: null, origin: { x: 0, y: 0 } });
    expect(mapDungeonInfo(f)!.rooms).toHaveLength(l.rooms.length);
    const fp = roomFootprint(l, 8);
    expect(roomIdAt(f, fp.x0 + 20, fp.y0 + 5)).toBe(8);
    const arena = createArenaMap();
    expect(dungeonLayout(arena)).toBeUndefined();
    expect(mapDungeonInfo(arena)).toBeUndefined();
    expect(roomIdAt(arena, 5, 5)).toBe(-1);
    expect(() => roomMap(l, 99)).toThrow(RangeError);
  });

  it('deterministic: a new MapData per call with identical content; chamber and floor paint a tile alike', () => {
    const a = roomMap(l, 4), b = roomMap(l, 4);
    expect(a).not.toBe(b);
    expect([...a.floor]).toEqual([...b.floor]);
    expect([...a.wallMask!]).toEqual([...b.wallMask!]);
    const f = floorMap(l);
    const o = roomOrigin(l, 4);
    for (let y = 0; y < a.height; y++) for (let x = 2; x < a.width - 2; x++) {
      if (a.wallMask![y * a.width + x] === 0) expect(f.floor[(y + o.y) * f.width + x + o.x]).toBe(a.floor[y * a.width + x]);
    }
  });

  it('floor map: the corridors join every regular room to the entry; the secret is walled off', () => {
    const f = floorMap(l);
    const entry = roomFootprint(l, l.entry);
    const reach = flood(f, entry.x0 + 8, entry.y0 + 8);
    for (const r of regular(l)) {
      const fp = roomFootprint(l, r.id);
      expect(reach.has((fp.y0 + 8) * f.width + fp.x0 + 8), `room ${r.id}`).toBe(true);
    }
    const s = roomFootprint(l, l.secret.roomId);
    expect(reach.has((s.y0 + 8) * f.width + s.x0 + 8)).toBe(false);
  });
});

describe('invalidateRoutes (B; final): door changes reach the route fields', () => {
  it('a sealed door makes the next room unreachable only after invalidateRoutes; reopening restores it', () => {
    const l = fixtureLayout(1);
    const map = floorMap(l);
    const w = new World(map, 1);
    const a = roomFootprint(l, 0), b = roomFootprint(l, 1);
    const from = { x: a.x0 + 8.5, y: a.y0 + 3.5 }, goal = { x: b.x0 + 8.5, y: b.y0 + 3.5 };
    const out = { x: 0, y: 0 };
    expect(routeWaypoint(w, from, goal, out)).not.toBeNull();
    const door = room(l, 0).doors[0];
    for (const t of door.tiles) map.solid[t.y * map.width + t.x] = 1;
    invalidateRoutes(map);
    expect(routeWaypoint(w, from, goal, out)).toBeNull();
    for (const t of door.tiles) map.solid[t.y * map.width + t.x] = 0;
    invalidateRoutes(map);
    expect(routeWaypoint(w, from, goal, out)).not.toBeNull();
    expect(() => invalidateRoutes(createArenaMap())).not.toThrow();
  });
});

describe('Ossuary drop keys, flow helpers and the area table (B; final)', () => {
  it('drop keys follow SPEC §2.7 (no attempt in any key)', () => {
    expect(ossuarySpawnKey(7, 1, 2, 9, 3)).toBe('o:7:d1:f2:r9:s3');
    expect(ossuaryChestKey(7, 1, 2, 9, 1)).toBe('o:7:d1:f2:r9:chest1');
    expect(ossuaryUrnKey(7, 1)).toBe('o:7:d1:f1:urn');
    expect(ossuarySecretKey(7, 1, 2)).toBe('o:7:d1:f2:secret');
    expect(ossuaryVigilKey(7, 1)).toBe('o:7:d1:f3:vigil');
  });

  it('chamberSeed = hash32(runSeed, descent, floor, roomId, visit, attempt); exitTarget maps every exit kind', () => {
    const l = generateFloor(99, 2, 1);
    expect(chamberSeed(l, 4, 2, 1)).toBe(hash32(99, 2, 1, 4, 2, 1));
    expect(chamberSeed(l, 4, 2, 2)).not.toBe(chamberSeed(l, 4, 2, 1));
    expect(exitTarget({ kind: 'door', doorId: 3, to: 4 })).toEqual({ kind: 'room', roomId: 4, fromDoor: 3, arrival: 'door' });
    expect(exitTarget({ kind: 'trapdoor', to: 13 })).toEqual({ kind: 'room', roomId: 13, fromDoor: null, arrival: 'trapdoor' });
    expect(exitTarget({ kind: 'ladder', to: 8 })).toEqual({ kind: 'room', roomId: 8, fromDoor: null, arrival: 'ladder' });
    expect(exitTarget({ kind: 'stairs' })).toEqual({ kind: 'floorDone' });
    expect(exitTarget({ kind: 'runEnd', result: 'cleared' })).toEqual({ kind: 'runEnd', result: 'cleared' });
  });

  it('area(d, f) = 3 (d − 1) + f + 1 and the Vigil min(16, area(d, 3) + 1) (SPEC §5.5 table); floor names', () => {
    expect([DESCENT_COUNT, FLOORS_PER_DESCENT]).toEqual([5, 3]);
    expect(OSSUARY_DESCENTS.map((d) => [d.roman, ...d.areas, d.vigilArea])).toEqual([
      ['I', 2, 3, 4, 5], ['II', 5, 6, 7, 8], ['III', 8, 9, 10, 11], ['IV', 11, 12, 13, 14], ['V', 14, 15, 16, 16],
    ]);
    expect(ossuaryArea(0, 0)).toBe(2);
    expect(vigilArea(9)).toBe(16);
    expect(OSSUARY_FLOORS.map((f) => f.name)).toEqual(['The Charnel Stair', 'The Niche Galleries', 'The Ember Nave']);
    expect(SEALED_GATE_TEXT).toBe('The Vigil sleeps. Its door opens in a later build.');
    expect(SHIFTED_NOTICE).toBe('The Ossuary shifted while you were away');
    expect(OSSUARY_ROOMS).toHaveLength(32); // B, Inc 2: 30 templates; Inc 3: + the antechamber and the arena (dungeon-templates lints them)
  });
});

describe('room director on Ossuary worlds: HUD, views, identity, roomProgress (B; full rules in dungeon-director)', () => {
  it('startDungeonRoom: dungeon mode, the Ossuary HUD (R regular rooms, the secret excluded), no spawns', () => {
    const { w, layout } = makeChamberWorld({ roomId: 2, start: { clearedRooms: [2, 1, 13], cleared: true, visit: 2 } });
    expect(w.director.mode).toBe('dungeon');
    expect(dungeonHud(w)).toMatchObject({
      areaId: 'ossuary', descent: 1, floor: 1, floors: 3, roomId: 2, roomRole: 'combat', roomsCleared: 2,
      roomsTotal: regular(layout).length, sealed: false, remaining: 0, areaLevel: 2, checkpointSeq: 0, exit: null,
    });
    // B, Inc 2: the real director; a cleared room re-entered starts calm and spawns nothing (tests/dungeon-director).
    expect(w.entities.filter((e) => e.kind === 'enemy')).toEqual([]);
    const solid = w.map.solid.slice();
    for (let i = 0; i < 120; i++) updateDungeon(w, 1 / 60);
    expect(w.entities.filter((e) => e.kind === 'enemy')).toEqual([]);
    // Calm: no seal (map untouched, doors open), no phase change, and deterministic (a twin world hashes the same).
    expect(Array.from(w.map.solid)).toEqual(Array.from(solid));
    expect(interactables(w).filter((v) => v.kind === 'door').every((v) => v.state === 'open')).toBe(true);
    expect(w.director.phase).toBe('intermission');
    const twin = makeChamberWorld({ roomId: 2, start: { clearedRooms: [2, 1, 13], cleared: true, visit: 2 } }).w;
    for (let i = 0; i < 120; i++) updateDungeon(twin, 1 / 60);
    expect(worldHash(twin)).toBe(worldHash(w));
  });

  it('interactable views from the room sockets in the map frame: open doors with edge / to; trapdoor hidden with its tell', () => {
    const { w, layout } = makeChamberWorld({ roomId: 8 });
    const o = mapDungeonInfo(w.map)!.origin;
    const views = interactables(w);
    const doors = views.filter((v) => v.kind === 'door');
    expect(doors.map((d) => [d.id, d.state, d.edge, d.to])).toEqual(room(layout, 8).doors.map((d) => [d.id, 'open', d.edge, d.to]));
    const trap = views.find((v) => v.kind === 'trapdoor')!;
    expect(trap).toMatchObject({ id: 8, state: 'hidden', tell: true, to: layout.secret.roomId, roomId: 8 });
    expect(trap.pos).toEqual({ x: layout.secret.trapdoor.x - o.x, y: layout.secret.trapdoor.y - o.y });
    const revealed = makeChamberWorld({ roomId: 8, start: { secretRevealed: true } });
    expect(interactables(revealed.w).find((v) => v.kind === 'trapdoor')).toMatchObject({ state: 'idle' });
    expect(interactables(revealed.w).find((v) => v.kind === 'trapdoor')?.tell).toBeUndefined();
  });

  it('chests locked until calm, then idle, open once opened; font, stairs, ladder and the floor-3 gate', () => {
    const l1 = fixtureLayout(1);
    const treasure = makeChamberWorld({ layout: l1, roomId: 11 });
    expect(interactables(treasure.w).find((v) => v.kind === 'chest')).toMatchObject({ state: 'idle', id: room(l1, 11).chests[0].id });
    const opened = makeChamberWorld({ layout: l1, roomId: 11, start: { chestsOpened: [room(l1, 11).chests[0].id] } });
    expect(interactables(opened.w).find((v) => v.kind === 'chest')?.state).toBe('open');
    const guarded = makeChamberWorld({ layout: fixtureLayout(2), roomId: 11 });
    expect(interactables(guarded.w).find((v) => v.kind === 'chest')?.state).toBe('locked');
    expect(interactables(makeChamberWorld({ layout: l1, roomId: 3 }).w).find((v) => v.kind === 'font')).toMatchObject({ id: 3, state: 'idle' });
    expect(interactables(makeChamberWorld({ layout: l1, roomId: 3, start: { fontsUsed: [3] } }).w).find((v) => v.kind === 'font')?.state).toBe('used');
    expect(interactables(makeChamberWorld({ layout: l1, roomId: 7 }).w).find((v) => v.kind === 'stairs')).toMatchObject({ id: 7, state: 'idle' });
    expect(interactables(makeChamberWorld({ layout: l1, roomId: 13 }).w).find((v) => v.kind === 'ladder')).toMatchObject({ id: 13, to: 8 });
    const gate = makeChamberWorld({ layout: fixtureLayout(3), roomId: 8 });
    expect(interactables(gate.w).find((v) => v.kind === 'gate')).toMatchObject({ id: 8, state: 'locked' });
    expect(interactables(gate.w).some((v) => v.kind === 'stairs')).toBe(false);
  });

  it('floor presentation: one world lists every room\'s interactables in the floor frame, a door once per side', () => {
    const { w, layout } = makeChamberWorld({ presentation: 'floor' });
    expect(mapDungeonInfo(w.map)?.presentation).toBe('floor');
    const views = interactables(w);
    const doors = views.filter((v) => v.kind === 'door');
    const doorEdges = layout.edges.filter((e) => e.kind === 'door');
    expect(doors).toHaveLength(2 * doorEdges.length);
    expect(new Set(views.map((v) => v.roomId)).size).toBeGreaterThan(5);
    // Both sides of a door share the edge id (R2) and are separate portcullises: each names its own room, faces the other.
    for (const e of doorEdges) {
      const sides = doors.filter((d) => d.id === e.id);
      expect(sides.map((d) => d.roomId).sort((x, y) => x - y), `edge ${e.id}`).toEqual([Math.min(e.a, e.b), Math.max(e.a, e.b)]);
      for (const d of sides) expect(d.to).toBe(d.roomId === e.a ? e.b : e.a);
      expect(sides[0].pos).not.toEqual(sides[1].pos);
    }
  });

  it('identity (R2): (kind, id, roomId) is unique in a floor world, where (kind, id) collides for doors only; a chamber world needs no roomId', () => {
    const key3 = (v: InteractableView): string => `${v.kind}:${v.id}:${v.roomId}`;
    const key2 = (v: InteractableView): string => `${v.kind}:${v.id}`;
    for (const n of [1, 2, 3] as const) {
      const views = interactables(makeChamberWorld({ layout: fixtureLayout(n), presentation: 'floor', start: { secretRevealed: n === 2 } }).w);
      expect(new Set(views.map(key3)).size, `floor ${n}`).toBe(views.length);
      const others = views.filter((v) => v.kind !== 'door');
      expect(new Set(others.map(key2)).size, `floor ${n}`).toBe(others.length);
      expect(new Set(views.filter((v) => v.kind === 'door').map(key2)).size).toBeLessThan(views.filter((v) => v.kind === 'door').length);
    }
    for (const id of [0, 3, 8, 13]) {
      const views = interactables(makeChamberWorld({ roomId: id }).w);
      expect(new Set(views.map(key2)).size, `room ${id}`).toBe(views.length);
    }
    // The 'interact' FX (and `interacted`) carry the side's room (additive optional field; B's Ossuary director always sets it).
    const side = interactables(makeChamberWorld({ presentation: 'floor' }).w).find((v) => v.kind === 'door')!;
    const seal: Extract<FxEvent, { type: 'interact' }> = { type: 'interact', kind: 'door', phase: 'seal', id: side.id, pos: { ...side.pos }, roomId: side.roomId };
    const used: GameEvents['interacted'] = { entity: makeChamberWorld().hero!, kind: 'door', id: side.id, roomId: side.roomId };
    expect([seal.roomId, used.roomId]).toEqual([side.roomId, side.roomId]);
  });

  it('roomProgress echoes the RoomStart (null in the lab and the courtyard); cancelExit; takeInWorldExit false', () => {
    const { w } = makeChamberWorld({ roomId: 4, start: { killedSpawns: [1, 3], chestsOpened: [0], fontsUsed: [3], visit: 3 } });
    expect(roomProgress(w)).toEqual({ roomId: 4, arrival: 'entry', fromDoor: null, cleared: false, killedSpawns: [1, 3], chestsOpened: [0], fontsUsed: [3], secretRevealed: false, visit: 3 });
    // A floor world says so (C's recordRoom then replaces the ground and lets `current` follow the hero) and lists the
    // rooms it entered — the stub: its start room, entered as the RoomStart says.
    const fw = makeChamberWorld({ presentation: 'floor', roomId: 2, start: { arrival: 'door', fromDoor: 1, killedSpawns: [0] } });
    expect(roomProgress(fw.w)).toMatchObject({ roomId: 2, arrival: 'door', fromDoor: 1, presentation: 'floor', killedSpawns: [0], rooms: [{ roomId: 2, cleared: false, killedSpawns: [0] }] });
    w.director.dungeon!.exit = { kind: 'stairs' };
    cancelExit(w);
    expect(dungeonHud(w)?.exit).toBeNull();
    expect(takeInWorldExit(w)).toBe(false);
    const lab = new World(createArenaMap(), 3);
    startLab(lab, { tier: 'hollow', seed: 3 });
    expect(roomProgress(lab)).toBeNull();
    expect(interactables(lab)).toEqual([]);
    cancelExit(lab);
    expect(roomProgress(makeDungeonWorld().w)).toBeNull();
  });
});

describe('tests/fixtures/dungeonHud.ts Ossuary states (B after W0)', () => {
  it('"Ossuary · II · Floor 2 · 7/13" sealed with 5 left at area 6; stairs; the floor-3 gate', () => {
    expect(ossuaryHudSealed()).toMatchObject({ areaId: 'ossuary', descent: 2, floor: 2, floors: 3, roomsCleared: 7, roomsTotal: 13, sealed: true, remaining: 5, areaLevel: 6, exit: null });
    expect(ossuaryHudStairs().exit).toEqual({ kind: 'stairs' });
    expect(ossuaryHudGate()).toMatchObject({ floor: 3, areaLevel: 4, exit: { kind: 'runEnd', result: 'cleared' } });
    expect(ossuaryHud()).toMatchObject({ descent: 1, floor: 1, areaLevel: 2, sealed: false, remaining: 0 });
    expect(ossuaryHud()).not.toBe(ossuaryHud());
  });
});
