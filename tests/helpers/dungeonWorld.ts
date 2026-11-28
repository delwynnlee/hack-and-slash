/**
 * A dungeon-mode test world (SPEC §6.8, §6.11): the M1 arena map (the Courtyard Spoils room) or any MapData,
 * `director.mode = 'dungeon'` with a courtyard HUD state (via the W0 `startCourtyard` stub, or B's real one once
 * it lands), and optionally the hero (`createHero`). Never runs the lab director. For B's director tests, A's
 * loot-runtime / loot-combat-isolation tests, C's hero tests and E's HUD tests.
 */
import { createArenaMap } from '../../src/sim/arena';
import { courtyardRoom, startCourtyard } from '../../src/sim/dungeon/director';
import type { RoomInstance } from '../../src/sim/dungeon/types';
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
