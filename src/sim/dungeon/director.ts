/**
 * Room director (SPEC §6.8, §6.11). Owner after W0: stream B. Runs at step 7a (`updateDungeon`).
 *
 * Inc 1 (room director v0): Courtyard Spoils, implemented in sim/dungeon/courtyard.ts with the encounter runtime
 * of sim/dungeon/encounters.ts.
 *  - `startCourtyard(w, s)` sets `director.mode = 'dungeon'`, plans the six encounters from `s.runSeed`, installs
 *    the opening urn and the Courtyard Reliquary, and starts the 3 s intro. The hero is created by the session
 *    (`createHero` at `map.playerSpawn`), before or after this call.
 *  - Every step `updateDungeon` sets `director.enemiesAlive` (live hostiles of the active encounter, summons
 *    included) and `director.enemiesRemainingInWave` (alive + queued arrivals + untriggered packs) exactly as the
 *    lab director does (last stand, HUD "5 remain", off-screen arrows and combat intensity read them), mirrors the
 *    second into `dungeon.remaining`, raises `roomEntered` (first encounter) / `roomCleared` (every clear),
 *    increments `dungeon.checkpointSeq` at every clear and sets `dungeon.exit = { kind: 'runEnd', result:
 *    'cleared' }` 2.5 s after the reliquary opens (phase 'victory'). A dead hero ends the run: phase 'defeat'.
 *  - `director.wave` = the current encounter (1..6), `totalWaves` = 6, `elapsed` = played run time, so the M1
 *    RunSummary fields stay meaningful; the lab-only consumers (WaveCounter, run records) ignore dungeon mode.
 *
 * Inc 2 (planned, SPEC §6.8): `startDungeonRoom` (Ossuary chambers: doors, seal, re-entry, exits) is still the
 * W0 stub: it marks the world as a dungeon world with a default HUD state and spawns nothing.
 *
 * A world never passed to startCourtyard / startDungeonRoom (the lab) is untouched by `updateDungeon`.
 */
import type { DungeonHudState, MapData, WorldLike } from '../types';
import {
  COURTYARD_ENCOUNTER_COUNT, courtyardInteractables, courtyardRoom as courtyardRoomOf, startCourtyardRun, updateCourtyard,
} from './courtyard';
import type { CourtyardStart, InteractableView, RoomInstance, RoomStart } from './types';

/** Encounters of a Courtyard Spoils run (SPEC §6.11: budgets 5, 6, 7, elite, 8, 9). */
export const COURTYARD_ENCOUNTERS = COURTYARD_ENCOUNTER_COUNT;
/** The run's area level from the hero level (F's CourtyardSession fills `CourtyardStart.areaLevel` with it). */
export { courtyardArea } from './courtyard';

const NO_INTERACTABLES: readonly InteractableView[] = Object.freeze([]);

/** The HUD state of a dungeon world, or null (the lab). Read-only for render / UI. */
export function dungeonHud(w: WorldLike): Readonly<DungeonHudState> | null {
  return w.director.mode === 'dungeon' ? w.director.dungeon ?? null : null;
}

/**
 * Interactables of the current room (read-only views, updated in place; D's InteractableLayer draws them):
 * the courtyard's opening urn ('idle' → 'open' on the first clear) and the Courtyard Reliquary ('locked' →
 * 'idle' after encounter 6 → 'open'). Empty for every other world.
 */
export function interactables(w: WorldLike): readonly InteractableView[] {
  if (w.director.mode !== 'dungeon') return NO_INTERACTABLES;
  return courtyardInteractables(w) ?? NO_INTERACTABLES;
}

/** Step 7a (sim/step.ts): the room director. A no-op for every world that is not in dungeon mode. */
export function updateDungeon(w: WorldLike, dt: number): void {
  if (w.director.mode !== 'dungeon') return;
  updateCourtyard(w, dt);
}

/** The M1 arena as the single Courtyard Spoils room: gates and rise points as spawn sockets, the reliquary as its chest. */
export function courtyardRoom(map: MapData): RoomInstance {
  return courtyardRoomOf(map);
}

/** Start Courtyard Spoils in `w` (F's CourtyardSession calls it once per run, on a fresh arena world). */
export function startCourtyard(w: WorldLike, s: CourtyardStart): void {
  startCourtyardRun(w, s);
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

/** Start an Ossuary chamber in `w` (F's ExpeditionSession, Inc 2). Still the W0 stub: dungeon mode + default HUD state only. */
export function startDungeonRoom(w: WorldLike, s: RoomStart): void {
  const l = s.layout;
  markDungeon(w, {
    areaId: 'ossuary', descent: l?.descent ?? 1, floor: l?.floor ?? 1, floors: 3, roomId: s.room.id, roomRole: s.room.role,
    roomsCleared: 0, roomsTotal: l ? l.rooms.length : 1, sealed: false, remaining: 0, areaLevel: s.areaLevel,
    checkpointSeq: 0, exit: null,
  });
}
