/**
 * A dungeon-mode test world (SPEC §6.8, §6.11): the M1 arena map (the Courtyard Spoils room) or any MapData,
 * `director.mode = 'dungeon'` with a courtyard HUD state (via the W0 `startCourtyard` stub, or B's real one once
 * it lands), and optionally the hero (`createHero`). Never runs the lab director. For B's director tests, A's
 * loot-runtime / loot-combat-isolation tests, C's hero tests and E's HUD tests.
 */
import { fallbackLayout } from '../../src/content/dungeons/ossuary/fallback';
import { createArenaMap } from '../../src/sim/arena';
import { courtyardRoom, startCourtyard, startDungeonRoom } from '../../src/sim/dungeon/director';
import { chamberSeed } from '../../src/sim/dungeon/flow';
import { mapDungeonInfo, roomOf } from '../../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../../src/sim/dungeon/stamp';
import type { DungeonLayout, PresentationMode, RoomInstance, RoomStart } from '../../src/sim/dungeon/types';
import { createHero } from '../../src/sim/hero/create';
import type { HeroSpec } from '../../src/sim/hero/types';
import { starterWeapon } from '../../src/sim/items/roll';
import type { Entity, MapData } from '../../src/sim/types';
import { World } from '../../src/sim/world';

export interface DungeonWorldOptions {
  /** world.rng seed (default 1). */
  seed?: number;
  /** Default: createArenaMap() (the courtyard). */
  map?: MapData;
  /** Courtyard area level (default 2). */
  areaLevel?: number;
  heroLevel?: number;
  /** Spawn the hero at map.playerSpawn (default true). */
  hero?: boolean;
  /** Hero spec overrides (equipped items, carry …). */
  heroSpec?: Partial<HeroSpec>;
  /** Run number for drop keys (default 1). */
  run?: number;
}

export interface DungeonWorld { w: World; hero: Entity | null; room: RoomInstance }

export function makeDungeonWorld(opts: DungeonWorldOptions = {}): DungeonWorld {
  const map = opts.map ?? createArenaMap();
  const w = new World(map, opts.seed ?? 1);
  const heroLevel = opts.heroLevel ?? 1;
  let hero: Entity | null = null;
  if (opts.hero !== false) {
    // The weapon slot is never empty (SPEC §3.2): the default hero wears the starter Rusted Greatsword (integration,
    // A request 1 / C request 6). Pass `heroSpec.equipped` to override.
    const spec: HeroSpec = { heroId: 'hero-test', level: heroLevel, xp: 0, equipped: { weapon: starterWeapon('hero-test:w0') }, carry: null, ...opts.heroSpec };
    hero = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, spec);
  }
  startCourtyard(w, { runSeed: opts.seed ?? 1, run: opts.run ?? 1, heroLevel, areaLevel: opts.areaLevel ?? 2 });
  return { w, hero, room: courtyardRoom(map) };
}

// ───────────────────────────── Ossuary chamber worlds (Inc 2 W0, lead) ─────────────────────────────

export interface ChamberWorldOptions {
  /** Default: the authored floor 1 (`fallbackLayout(7, 1, 1)`, Descent I). */
  layout?: DungeonLayout;
  /** Default: the layout's entry room. */
  roomId?: number;
  /** 'chamber' (default): `roomMap(layout, roomId)`; 'floor': `floorMap(layout)` (floor view). */
  presentation?: PresentationMode;
  /** RoomStart overrides (cleared, killedSpawns, arrival, fromDoor, visit …). */
  start?: Partial<RoomStart>;
  /** Default: `chamberSeed(layout, roomId, visit, 0)` (SPEC §2.7). */
  seed?: number;
  heroLevel?: number;
  /** Spawn the hero at `map.playerSpawn` before startDungeonRoom (default true; the director places it, ruling 1). */
  hero?: boolean;
  heroSpec?: Partial<HeroSpec>;
  /** HeroDoc.ledger.run of the drop keys (default 1). */
  run?: number;
  /**
   * Seal the room's doors the way the director does (`map.solid = 1` on every door-socket tile; `wallMask` untouched), e.g.
   * for D's render-mapkey case "a rebake during a sealed fight keeps the same key, outer plan and camera bounds". Chamber only.
   */
  sealed?: boolean;
}

export interface ChamberWorld { w: World; hero: Entity | null; room: RoomInstance; layout: DungeonLayout; start: RoomStart }

/**
 * An Ossuary dungeon world built the way F's ExpeditionSession builds one (SPEC §6.1, §6.8): the map (`roomMap` or
 * `floorMap`), the world seeded by `chamberSeed`, the hero from a HeroSpec (starter Rusted Greatsword) at
 * `map.playerSpawn`, then `startDungeonRoom` with a RoomStart (defaults: arrival 'entry', nothing cleared or killed,
 * the urn pending, visit 1). No loot runtime: install it with `installLoot` when a test needs drops. Works against the
 * W0 stubs (rectangle stamp, stub director) and against B's real stamp / director once they land.
 */
export function makeChamberWorld(opts: ChamberWorldOptions = {}): ChamberWorld {
  const layout = opts.layout ?? fallbackLayout(7, 1, 1);
  const roomId = opts.roomId ?? layout.entry;
  const room = roomOf(layout, roomId);
  const presentation = opts.presentation ?? 'chamber';
  const start: RoomStart = {
    layout, room, run: opts.run ?? 1, fromDoor: null, arrival: 'entry', presentation, areaLevel: layout.areaLevel,
    cleared: false, killedSpawns: [], chestsOpened: [], fontsUsed: [], secretRevealed: false, clearedRooms: [],
    urnPending: true, visit: 1, ...opts.start,
  };
  const map = presentation === 'floor' ? floorMap(layout) : roomMap(layout, roomId);
  if (opts.sealed && presentation === 'chamber') {
    const o = mapDungeonInfo(map)?.origin ?? { x: 0, y: 0 };
    for (const d of room.doors) for (const t of d.tiles) map.solid[(t.y - o.y) * map.width + (t.x - o.x)] = 1;
  }
  const w = new World(map, opts.seed ?? chamberSeed(layout, roomId, start.visit, 0));
  let hero: Entity | null = null;
  if (opts.hero !== false) {
    const spec: HeroSpec = { heroId: 'hero-test', level: opts.heroLevel ?? 1, xp: 0, equipped: { weapon: starterWeapon('hero-test:w0') }, carry: null, ...opts.heroSpec };
    hero = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, spec);
  }
  startDungeonRoom(w, start);
  return { w, hero, room, layout, start };
}
