/**
 * Room director (SPEC §6.8, §6.11). Owner after W0: stream B. Runs at step 7a (`updateDungeon`).
 *
 * B's real director: `startCourtyard` / `startDungeonRoom` set `director.mode = 'dungeon'`, place the hero,
 * install interactables and restore room state; every step `updateDungeon` sets `director.enemiesAlive` (live
 * hostiles of the ACTIVE encounter) and `director.enemiesRemainingInWave` (alive + queued arrivals) exactly as
 * the lab director does (last stand, HUD "5 remain", off-screen arrows and combat intensity read them),
 * mirrors the second into `dungeon.remaining`, raises `roomEntered` / `roomCleared`, increments
 * `dungeon.checkpointSeq` at every clear and sets `dungeon.exit` when the hero leaves.
 *
 * W0 STUBS (documented, deterministic, no RNG):
 *  - `updateDungeon` is a no-op for every world (the lab never has `director.mode === 'dungeon'`).
 *  - `startCourtyard` / `startDungeonRoom` only mark the world as a dungeon world: `mode = 'dungeon'`,
 *    `phase = 'intermission'` (exploring) and a default `director.dungeon` HUD state from their arguments.
 *    They spawn nothing and do not place the hero (the session creates it with `createHero`).
 *  - `courtyardRoom` returns a single 'courtyard' room with no spawn sockets (B adapts `arenaLayout(map)`).
 *  - `interactables` returns an empty list.
 */
import type { DungeonHudState, MapData, WorldLike } from '../types';
import type { CourtyardStart, InteractableView, RoomInstance, RoomStart } from './types';

/** Encounters of a Courtyard Spoils run (SPEC §6.11: budgets 5, 6, 7, elite, 8, 9). */
export const COURTYARD_ENCOUNTERS = 6;

const NO_INTERACTABLES: readonly InteractableView[] = Object.freeze([]);

/** The HUD state of a dungeon world, or null (the lab). Read-only for render / UI. */
export function dungeonHud(w: WorldLike): Readonly<DungeonHudState> | null {
  return w.director.mode === 'dungeon' ? w.director.dungeon ?? null : null;
}

/** Interactables of the current room (W0 stub: none). */
export function interactables(w: WorldLike): readonly InteractableView[] {
  void w;
  return NO_INTERACTABLES;
}

/** Step 7a (sim/step.ts). W0 stub: no-op. */
export function updateDungeon(w: WorldLike, dt: number): void {
  void w; void dt;
}

/** The M1 arena as the single Courtyard Spoils room (W0 stub: no spawn sockets). */
export function courtyardRoom(map: MapData): RoomInstance {
  void map;
  return {
    id: 0, templateId: 'courtyard', role: 'courtyard', cell: { cx: 0, cy: 0 }, cells: { w: 1, h: 1 }, rot: 0, mirror: false,
    depth: 0, critical: true, tags: [], doors: [], spawns: [], chests: [], encounter: null, marker: 'unknown',
  };
}

function markDungeon(w: WorldLike, hud: DungeonHudState): void {
  const d = w.director;
  d.mode = 'dungeon';
  d.phase = 'intermission';
  d.countdown = 0;
  d.enemiesAlive = 0;
  d.enemiesRemainingInWave = 0;
  d.dungeon = hud;
}

/** Start Courtyard Spoils in `w` (F's CourtyardSession). W0 stub: dungeon mode + default HUD state only. */
export function startCourtyard(w: WorldLike, s: CourtyardStart): void {
  markDungeon(w, {
    areaId: 'courtyard', descent: 0, floor: 1, floors: 1, roomId: 0, roomRole: 'courtyard',
    roomsCleared: 0, roomsTotal: COURTYARD_ENCOUNTERS, sealed: false, remaining: 0, areaLevel: s.areaLevel,
    checkpointSeq: 0, exit: null,
  });
}

/** Start an Ossuary chamber in `w` (F's ExpeditionSession, Inc 2). W0 stub: dungeon mode + default HUD state only. */
export function startDungeonRoom(w: WorldLike, s: RoomStart): void {
  const l = s.layout;
  markDungeon(w, {
    areaId: 'ossuary', descent: l?.descent ?? 1, floor: l?.floor ?? 1, floors: 3, roomId: s.room.id, roomRole: s.room.role,
    roomsCleared: 0, roomsTotal: l ? l.rooms.length : 1, sealed: false, remaining: 0, areaLevel: s.areaLevel,
    checkpointSeq: 0, exit: null,
  });
}
