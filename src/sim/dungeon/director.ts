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
 * Inc 2 W0 delta (lead; B replaces every STUB below, keeping the signatures and the rulings):
 *  - `startDungeonRoom(w, s)` STUB: dungeon mode, the Ossuary HUD state (floors 3, `roomsTotal` = regular rooms, the
 *    secret excluded; `roomsCleared` = `s.clearedRooms` regular rooms) and read-only interactable views built from the
 *    RoomInstance sockets (doors 'open', chests 'locked' / 'idle' / 'open', font, stairs, the sealed gate 'locked', the
 *    host room's trapdoor 'hidden' with its tell or 'idle' once revealed, the reliquary's ladder) in the map's frame,
 *    so D's InteractableLayer and previews draw real rooms from day 2 (floor view: every room's, a door once per side,
 *    named by `(kind, id, roomId)`). It spawns nothing and does not move the hero.
 *  - `roomProgress(w)` STUB echoes the RoomStart (arrival and door included; a floor world adds `presentation` and
 *    `rooms`); `cancelExit(w)` clears `dungeon.exit` (final for the stub: B adds the re-arm rule); `takeInWorldExit(w)`
 *    returns false (floor view, cut-first). In a floor world B's `roomProgress` reports the room the hero is in, how it
 *    entered it (the door it last crossed) and every room the world entered or changed (RoomProgress doc).
 * Rulings (docs/M2_INC2_HANDOFF.md): (1) the session creates the hero (`createHero` at `map.playerSpawn`) BEFORE
 * `startDungeonRoom`, which places it from `s.arrival` / `s.fromDoor` (door: 1.2 u inside, facing inward); (2) an Ossuary
 * death is `phase 'defeat'` with `exit` null and the world left intact: the session performs the rise (SPEC §5.6; no
 * defeat exit, as the courtyard); (3) PlacedDoor.id === Edge.id, so `exit { kind: 'door', doorId, to }` becomes
 * `RoomStart { fromDoor: doorId, arrival: 'door' }` in room `to` (`exitTarget`, sim/dungeon/flow.ts); (4) chamber: doors,
 * stairs, trapdoor, ladder and the gate set `dungeon.exit`; floor view: doors never set an exit (the director moves
 * `dungeon.roomId` and raises `roomEntered`), the rest do; (5) the director emits `{ type: 'sfx', id }` beside each
 * 'interact' FxEvent (door_seal, door_open, trapdoor_reveal, font_drink, chest_open, urn_break) plus `trapdoor_hollow`
 * (the hero's step within 1.2 u of a hidden trapdoor, ≤ once per 1.2 s) and `room_bell` (entering an unlit room);
 * `stairs_descend` is the shell's, at the transition; every 'interact' FxEvent and `interacted` event it raises carries
 * the interactable's `roomId` (`(kind, id, roomId)` names one interactable: in a floor world both sides of a door share
 * the edge id, and a sealing room seals only its own side); (6) `checkpointSeq++` at every room clear (as the courtyard);
 * (7) floor 3's sealed gate exit is `{ kind: 'runEnd', result: 'cleared' }`; (8) the floor's whisper banner (announce
 * style 'floor', OSSUARY_FLOORS) is the director's, on the first entry of a floor (arrival 'entry', visit 1), and the
 * reveal banner (style 'secret', "A hollow beneath the ash") too.
 *
 * A world never passed to startCourtyard / startDungeonRoom (the lab) is untouched by `updateDungeon`.
 */
import { FLOORS_PER_DESCENT } from '../../content/dungeons/ossuary/descents';
import type { DungeonHudState, MapData, Vec2, WorldLike } from '../types';
import {
  COURTYARD_ENCOUNTER_COUNT, courtyardInteractables, courtyardRoom as courtyardRoomOf, startCourtyardRun, updateCourtyard,
} from './courtyard';
import { mapDungeonInfo } from './layout';
import type { CourtyardStart, DungeonLayout, InteractableView, RoomInstance, RoomProgress, RoomStart } from './types';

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
  return ossuaryWorlds.get(w)?.views ?? courtyardInteractables(w) ?? NO_INTERACTABLES;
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

// ───────────────────────────── Ossuary (Inc 2 W0 STUB; B replaces) ─────────────────────────────

interface OssuaryStub { start: RoomStart; views: InteractableView[] }
const ossuaryWorlds = new WeakMap<WorldLike, OssuaryStub>();

/** A tile point of the layout (FLOOR frame) in the world's map frame. */
function local(w: WorldLike, p: Vec2): Vec2 {
  const o = mapDungeonInfo(w.map)?.origin ?? { x: 0, y: 0 };
  return { x: p.x - o.x, y: p.y - o.y };
}

/** W0 STUB views of one room (see the module doc for the state rules). */
function roomViews(w: WorldLike, l: DungeonLayout, room: RoomInstance, s: RoomStart, out: InteractableView[]): void {
  const calm = room.encounter === null || s.clearedRooms.includes(room.id) || (room.id === s.room.id && s.cleared);
  for (const d of room.doors) {
    const mid = { x: (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5, y: (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 };
    out.push({ id: d.id, kind: 'door', pos: local(w, mid), state: 'open', roomId: room.id, edge: d.edge, to: d.to });
  }
  for (const c of room.chests) {
    out.push({ id: c.id, kind: 'chest', pos: local(w, c.pos), state: s.chestsOpened.includes(c.id) ? 'open' : calm ? 'idle' : 'locked', roomId: room.id });
  }
  if (room.font) out.push({ id: room.id, kind: 'font', pos: local(w, room.font), state: s.fontsUsed.includes(room.id) ? 'used' : 'idle', roomId: room.id });
  if (room.stairs) out.push({ id: room.id, kind: 'stairs', pos: local(w, room.stairs), state: 'idle', roomId: room.id });
  if (room.gate) out.push({ id: room.id, kind: 'gate', pos: local(w, room.gate), state: 'locked', roomId: room.id });
  if (room.id === l.secret.hostId) {
    out.push({
      id: room.id, kind: 'trapdoor', pos: local(w, l.secret.trapdoor), state: s.secretRevealed ? 'idle' : 'hidden', roomId: room.id,
      to: l.secret.roomId, ...(s.secretRevealed ? {} : { tell: true }),
    });
  }
  if (room.id === l.secret.roomId) out.push({ id: room.id, kind: 'ladder', pos: local(w, l.secret.ladder), state: 'idle', roomId: room.id, to: l.secret.hostId });
}

/**
 * Start an Ossuary room in `w` (F's ExpeditionSession, Inc 2; chamber or floor presentation). W0 STUB: dungeon mode,
 * the Ossuary HUD state and the interactable views of the room (floor view: of every room); no spawns, no seal, no
 * exits, the hero is not moved. B's director replaces it (SPEC §6.8).
 */
export function startDungeonRoom(w: WorldLike, s: RoomStart): void {
  const l = s.layout;
  const regular = l ? l.rooms.filter((r) => r.role !== 'secret') : [s.room];
  const cleared = s.clearedRooms.filter((id) => regular.some((r) => r.id === id)).length;
  markDungeon(w, {
    areaId: 'ossuary', descent: l?.descent ?? 1, floor: l?.floor ?? 1, floors: FLOORS_PER_DESCENT, roomId: s.room.id,
    roomRole: s.room.role, roomsCleared: cleared, roomsTotal: regular.length, sealed: false, remaining: 0,
    areaLevel: s.areaLevel, checkpointSeq: 0, exit: null,
  });
  const views: InteractableView[] = [];
  if (l) for (const room of s.presentation === 'floor' ? l.rooms : [s.room]) roomViews(w, l, room, s, views);
  ossuaryWorlds.set(w, { start: s, views });
}

/**
 * The live room state of an Ossuary world for the checkpoint (SPEC §8.4–8.5; RoomProgress in sim/dungeon/types.ts), or
 * null for every other world (lab, courtyard). W0 STUB: echoes the RoomStart (nothing changes in a stub world): its
 * arrival and door; a floor world adds `presentation: 'floor'` and `rooms` = the start room (the only room it entered).
 */
export function roomProgress(w: WorldLike): Readonly<RoomProgress> | null {
  const st = ossuaryWorlds.get(w);
  if (!st || w.director.mode !== 'dungeon') return null;
  const s = st.start;
  const roomId = w.director.dungeon?.roomId ?? s.room.id;
  return {
    roomId, arrival: s.arrival, fromDoor: s.fromDoor, cleared: s.cleared, killedSpawns: [...s.killedSpawns],
    chestsOpened: [...s.chestsOpened], fontsUsed: [...s.fontsUsed], secretRevealed: s.secretRevealed, visit: s.visit,
    ...(s.bossPhase !== undefined ? { bossPhase: s.bossPhase } : {}),
    ...(s.presentation === 'floor'
      ? { presentation: 'floor' as const, rooms: [{ roomId, cleared: s.cleared, killedSpawns: [...s.killedSpawns] }] }
      : {}),
  };
}

/**
 * "Leave it?" → Go back (SPEC §1.4, §7.2): clear `dungeon.exit` so the session resumes play. B's director re-arms the
 * stairs / door / trapdoor that set it only after the hero has left its trigger area (no immediate re-trigger).
 * W0: clears the exit (no-op outside dungeon mode).
 */
export function cancelExit(w: WorldLike): void {
  const d = w.director.dungeon;
  if (w.director.mode === 'dungeon' && d) d.exit = null;
}

/**
 * Floor view only (SPEC §6.9: "floor view: 0.3 s fade and camera snap"): perform a trapdoor / ladder exit inside the
 * same world (teleport to the arrival, clear the exit) and return true; false = the exit needs a world swap (every
 * chamber exit). W0 STUB: false. Floor view is cut-list item 1 (M2_PLAN §3.10).
 */
export function takeInWorldExit(w: WorldLike): boolean {
  void w;
  return false;
}
