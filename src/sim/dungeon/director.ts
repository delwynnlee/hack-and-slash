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
 * Inc 2 (B): the Ossuary rooms run in sim/dungeon/ossuary.ts (activation, doors, seal / unseal, clear once, the opening
 * urn, chests, the Ichor Font, stairs, the sealed gate, the trapdoor and its reveal, the ladder, exits, death, the floor
 * view's room tracking). Rulings (docs/M2_INC2_HANDOFF.md): (1) the session creates the hero (`createHero` at
 * `map.playerSpawn`) BEFORE `startDungeonRoom`, which places it from `s.arrival` / `s.fromDoor` (door: 1.2 u inside,
 * facing inward); (2) an Ossuary death is `phase 'defeat'` with `exit` null and the world left intact: the session
 * performs the rise (SPEC §5.6; no defeat exit, as the courtyard); (3) PlacedDoor.id === Edge.id, so `exit { kind:
 * 'door', doorId, to }` becomes `RoomStart { fromDoor: doorId, arrival: 'door' }` in room `to` (`exitTarget`,
 * sim/dungeon/flow.ts); (4) chamber: doors, stairs, trapdoor, ladder and the gate set `dungeon.exit`; floor view: doors
 * never set an exit (the director moves `dungeon.roomId`), the rest do; `roomEntered` marks the ACTIVATION of an
 * uncleared encounter room in both presentations (SPEC §6.8: chamber arrival + 0.6 s; floor view ≥ 1.5 tiles past the
 * doorway), never a mere arrival or crossing (review fix; R8's "raises roomEntered" read accordingly); (5) the director emits
 * `{ type: 'sfx', id }` beside each 'interact' FxEvent (door_seal, door_open, trapdoor_reveal, font_drink, chest_open,
 * urn_break) plus `trapdoor_hollow` (the hero within 1.2 u of a hidden trapdoor, ≤ once per 1.2 s) and `room_bell`
 * (entering an unlit room); `stairs_descend` is the shell's, at the transition; every 'interact' FxEvent and
 * `interacted` event it raises carries the interactable's `roomId`; (6) `checkpointSeq++` at every room clear (a room
 * without an encounter clears on its first visit); (7) floor 3's sealed gate exit is `{ kind: 'runEnd', result:
 * 'cleared' }`; (8) the floor's whisper banner (announce style 'floor', OSSUARY_FLOORS) on the first entry of a floor
 * (arrival 'entry', visit 1), and the reveal banner (style 'secret', "A hollow beneath the ash").
 *
 * Inc 3 (B): the Ashen Vigil (sim/dungeon/vigil.ts, driven from ossuary.ts; R3–R6, R10–R15): `DungeonHudState.boss` from
 * the arena's seal to the end of the defeat presentation; FxEvent 'boss' 'enter' / 'phase' / 'defeated', GameEvent
 * `bossPhase`, the 'boss' banners and the sounds `boss_bell` / `boss_phase` / `boss_choir` / `ember_lane`; the far gate's
 * exit `{ kind: 'runEnd', result: 'victory' }`; `vigilView(w)` for F (the fight's seconds for `recordVigilKill`). The
 * trapdoor re-arm follows R16 (ossuary.ts).
 *
 * A world never passed to startCourtyard / startDungeonRoom (the lab) is untouched by `updateDungeon`.
 */
import type { MapData, WorldLike } from '../types';
import {
  COURTYARD_ENCOUNTER_COUNT, courtyardInteractables, courtyardRoom as courtyardRoomOf, startCourtyardRun, updateCourtyard,
} from './courtyard';
import {
  isOssuaryWorld, ossuaryCancelExit, ossuaryInWorldExit, ossuaryProgress, ossuaryVigil, ossuaryViews, startOssuaryRoom, updateOssuary,
} from './ossuary';
import type { CourtyardStart, InteractableView, RoomInstance, RoomProgress, RoomStart } from './types';
import type { VigilView } from './vigil';

export type { VigilView } from './vigil';
import type { DungeonHudState } from '../types';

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
 * Interactables of the current world (read-only views, updated in place; D's InteractableLayer draws them): the
 * courtyard's opening urn and Courtyard Reliquary; an Ossuary chamber's (or, floor view, every room's) doors, chests,
 * urn, font, stairs, gate, trapdoor and ladder (`(kind, id, roomId)` names one, R2). Empty for every other world.
 */
export function interactables(w: WorldLike): readonly InteractableView[] {
  if (w.director.mode !== 'dungeon') return NO_INTERACTABLES;
  return ossuaryViews(w) ?? courtyardInteractables(w) ?? NO_INTERACTABLES;
}

/** Step 7a (sim/step.ts): the room director. A no-op for every world that is not in dungeon mode. */
export function updateDungeon(w: WorldLike, dt: number): void {
  if (w.director.mode !== 'dungeon') return;
  if (isOssuaryWorld(w)) updateOssuary(w, dt);
  else updateCourtyard(w, dt);
}

/** The M1 arena as the single Courtyard Spoils room: gates and rise points as spawn sockets, the reliquary as its chest. */
export function courtyardRoom(map: MapData): RoomInstance {
  return courtyardRoomOf(map);
}

/** Start Courtyard Spoils in `w` (F's CourtyardSession calls it once per run, on a fresh arena world). */
export function startCourtyard(w: WorldLike, s: CourtyardStart): void {
  startCourtyardRun(w, s);
}

/**
 * Start an Ossuary room in `w` (F's ExpeditionSession; chamber or floor presentation, SPEC §6.8): dungeon mode, the
 * Ossuary HUD, the interactables, the killed spawns kept dead, the hero placed from `s.arrival` / `s.fromDoor`. A
 * RoomStart without a layout (never sent by the session) only marks the world as a dungeon world.
 */
export function startDungeonRoom(w: WorldLike, s: RoomStart): void {
  if (s.layout) { startOssuaryRoom(w, s); return; }
  const d = w.director;
  d.mode = 'dungeon';
  d.phase = 'intermission';
  d.countdown = 0;
  d.enemiesAlive = 0;
  d.enemiesRemainingInWave = 0;
  d.dungeon = {
    areaId: 'ossuary', descent: 1, floor: 1, floors: 3, roomId: s.room.id, roomRole: s.room.role, roomsCleared: 0, roomsTotal: 1,
    sealed: false, remaining: 0, areaLevel: s.areaLevel, checkpointSeq: 0, exit: null,
  };
}

/**
 * The live room state of an Ossuary world for the checkpoint (SPEC §8.4–8.5; RoomProgress in sim/dungeon/types.ts), or
 * null for every other world (lab, courtyard): the hero's room, how it was entered, its full kill list, the floor's
 * opened chests / used fonts, the secret; a floor world adds `presentation: 'floor'` and every room it entered or changed.
 */
export function roomProgress(w: WorldLike): Readonly<RoomProgress> | null {
  return ossuaryProgress(w);
}

/**
 * "Leave it?" → Go back (SPEC §1.4, §7.2): clear `dungeon.exit` so the session resumes play. The stairs / door /
 * trapdoor / ladder that set it re-arms only after the hero has left its trigger area (no immediate re-trigger).
 */
export function cancelExit(w: WorldLike): void {
  if (ossuaryCancelExit(w)) return;
  const d = w.director.dungeon;
  if (w.director.mode === 'dungeon' && d) d.exit = null;
}

/**
 * Inc 3 (SPEC §6.12): the Vigil script of this world's arena — its boss entity id, the phase reached, the stage
 * ('dormant' → 'waking' → 'fighting' ⇄ 'transition' → 'defeat' → 'done') and, after the kill, the fight's seconds from the
 * arena's seal ('enter') to the kill (F's `recordVigilKill(descent, fightSec)`, telemetry). Null for every other world
 * (and for an arena with the Vigil hidden or already broken).
 */
export function vigilView(w: WorldLike): Readonly<VigilView> | null {
  return ossuaryVigil(w);
}

/**
 * Floor view only (SPEC §6.9: "floor view: 0.3 s fade and camera snap"): perform a trapdoor / ladder exit inside the
 * same world (teleport to the arrival, clear the exit, the hero's room follows) and return true; false = the exit needs
 * a world swap (every chamber exit, and any other exit kind).
 */
export function takeInWorldExit(w: WorldLike): boolean {
  return ossuaryInWorldExit(w);
}
