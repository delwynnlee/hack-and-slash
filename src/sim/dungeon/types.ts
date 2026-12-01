/**
 * Dungeon contract (M2, SPEC §6.3, §6.5, §2.9). Owner after W0: stream B. Types only.
 *
 * One `DungeonLayout` per floor (generated from `runSeed`, never saved: RunDoc keeps the seed). The chamber
 * presentation runs one World per room (`roomMap(layout, roomId)`, Inc 2); Courtyard Spoils (Inc 1) is one
 * room on the unchanged M1 arena map (`courtyardRoom(map)`). The room director (sim/dungeon/director.ts) runs
 * at step 7a and writes `world.director.dungeon` (DungeonHudState in sim/types.ts) every step.
 *
 * `src/meta/**` and `src/content/**` may import this file (types); the sim reads it freely.
 *
 * Inc 2 W0 conventions (lead rulings, docs/M2_INC2_HANDOFF.md; B, C, D, F code against them):
 *  - FLOOR frame: every position in a DungeonLayout / RoomInstance (PlacedDoor.tiles, spawns[].pos, elite, chests[].pos,
 *    font, stairs, tablet, gate, secret.trapdoor / arrival / ladder) is in FLOOR tile coordinates, the frame of
 *    `floorMap(layout)`: the floor is `OSSUARY_GRID.cellTiles · cellsW + 2 · border` tiles wide (content/dungeons/
 *    ossuary/recipe.ts) and cell (cx, cy)'s footprint starts at tile `border + cellTiles · cx`. A chamber map
 *    `roomMap(layout, id)` is that room's footprint plus one tile on every side; its (0, 0) is floor tile
 *    `mapDungeonInfo(map).origin` (sim/dungeon/layout.ts). Everything a WORLD exposes (entity positions,
 *    InteractableView.pos, GroundItem.pos) is in that world's map frame. `GroundSnapshot`s saved in a RunDoc are
 *    FLOOR-frame (the session adds / subtracts the origin), so a floor-view checkpoint resumes as chambers and back.
 *  - PlacedDoor.tiles are integer TILE INDICES (the two door-socket tiles); every other position is a world point in
 *    tile units (a tile centre is index + 0.5; stairs / font / gate sit on the centre of their tiles).
 *  - Ids: PlacedDoor.id === Edge.id (both sides of a door share it), so RoomStart.fromDoor and DungeonExit.doorId are
 *    edge ids; chest ids are unique per floor; font, stairs, gate, trapdoor and ladder are named by their room id. An
 *    interactable is named by `(kind, id, roomId)` (InteractableView): a floor world lists each door once PER SIDE, both
 *    sides under the same edge id — two portcullises 3 tiles apart whose states differ while one room is sealed.
 *  - Spawn identity: a "spawn" is a PLAN SPAWN INDEX, the 0-based index over the room's EncounterPlan defs in pack
 *    order (`s<n>` of the drop key 'o:<run>:d<d>:f<f>:r<room>:s<n>', sim/dungeon/keys.ts) — never a socket id (one
 *    socket can host defs of several packs). RoomStart / RoomProgress / RunDoc killed-spawn lists hold these indices.
 *
 * Inc 3 W0 conventions (lead rulings, docs/M2_INC3_HANDOFF.md; B builds them with GEN_VERSION 2, SPEC §6.1, §6.2, §6.12):
 *  - Floor 3 is a 5 × 5 grid (content/dungeons/ossuary/recipe.ts OSSUARY_VIGIL_GRID). The main path ends at the
 *    ANTECHAMBER: role 'antechamber', `layout.exit === layout.antechamber` (it is floor 3's exit and a REGULAR room —
 *    unsealed, with an Ichor Font, marker 'font'). The Vigil ARENA is a 2 × 2 room,
 *    role 'boss', `layout.boss`, marker 'boss', joined to the antechamber by one 'door' edge; like the secret it is NOT a
 *    regular room (R, the HUD's roomsTotal, ExpeditionStats.roomsCleared and the stairs summary leave it out). Floors 1–2
 *    keep `antechamber` / `boss` null; floor 3 under GEN_VERSION 1 (Inc 2) also has them null and ends at the sealed gate.
 *  - The arena template's `K` (boss start) and three `Q` (choir alcoves) become `RoomInstance.vigil`; its six rim braziers
 *    are ordinary `B` props (map props + lights; D animates them from FxEvent 'boss').
 *  - `RoomStart.vigil` (F sets it from the `vigil` flag) decides what the antechamber's arena door is: open → a door into
 *    the arena (it seals behind the hero, SPEC §6.12); not set → the SEALED VIGIL GATE (interactable 'gate', 'locked';
 *    its use sets `runEnd 'cleared'`, SEALED_GATE_TEXT) exactly as Inc 2's floor-3 exit, so a hidden Vigil (kill switch)
 *    still ends the expedition cleanly.
 *  - After the Vigil's defeat presentation B lists an OPEN 'gate' interactable in the arena (its far side); using it sets
 *    `{ kind: 'runEnd', result: 'victory' }`. Rare+ items left on floor 3 at either run end ask "Leave it?" first
 *    (lead decision, owner ruling 2026-12-01 item 5: the same rule as the stairs; F's flow, E's screen).
 */
import type { EliteModifierId } from '../enemies/elites';
import type { InteractKind, RoomRole, Vec2 } from '../types';

export type { EliteModifierId, InteractKind, RoomRole };

/** Authored room template (SPEC §6.3; `src/content/dungeons/ossuary/rooms/*.ts`, Inc 2). */
export interface RoomTemplateSrc {
  /** Frozen id, e.g. 'oss.combat.crypt_a' (content-ids snapshot). */
  id: string;
  roles: readonly RoomRole[]; cells: { w: 1 | 2; h: 1 | 2 };
  /** Even width and height, ≤ 16 × cells; legend in SPEC §6.3. */
  rows: readonly string[];
  weight: number; minFloor: 1 | 2 | 3; rotate: boolean; mirror: boolean;
  tags?: readonly ('unlit' | 'ritual')[]; encounters?: readonly string[];
  /**
   * Inc 2 (B): an exit template whose `S` block is the SEALED VIGIL GATE (floor 3 under GEN_VERSION 1, SPEC §6.1) rather
   * than stairs. The generator uses gate templates for floor 3's exit and stairs templates (absent / false) for floors 1–2.
   */
  gate?: boolean;
}

/** A pack spawn point of a room (template chars a–d, E, gate / rise points of the courtyard). */
export interface SpawnSocket { id: number; pos: Vec2; group: 'a' | 'b' | 'c' | 'd' | 'elite' | 'gate' | 'rise' }

/** The packs of one sealed encounter (SPEC §6.7). Pack 1 triggers on 'enter'; later packs on a remaining-foes / time rule. */
export interface EncounterPlan {
  budget: number;
  motif: string;
  packs: {
    defs: { defId: string; socket: number; elite?: EliteModifierId }[];
    trigger: 'enter' | { remainingAtMost: number; orAfterSec: number };
  }[];
}

export interface PlacedDoor { id: number; edge: 'n' | 'e' | 's' | 'w'; tiles: readonly [Vec2, Vec2]; to: number; sealable: boolean }
export interface Edge { id: number; a: number; b: number; kind: 'door' | 'secretLink' }

/** One placed room of a floor. */
export interface RoomInstance {
  id: number; templateId: string; role: RoomRole;
  cell: { cx: number; cy: number }; cells: { w: number; h: number };
  rot: 0 | 1 | 2 | 3; mirror: boolean;
  /** Graph distance from the entry. */
  depth: number;
  /** On the main path. */
  critical: boolean;
  tags: readonly string[];
  doors: PlacedDoor[]; spawns: SpawnSocket[]; elite?: Vec2;
  chests: { id: number; pos: Vec2 }[];
  font?: Vec2; stairs?: Vec2; tablet?: Vec2;
  /**
   * Inc 2 (B, additive): the entry room's `@` (arrival 'entry' / 'respawn' places the hero there, SPEC §6.8). Absent on the
   * other rooms and on the authored fallback floors (the director then uses the room centre).
   */
  entryPoint?: Vec2;
  /**
   * Inc 2 W0: the sealed Vigil gate of floor 3's exit room (GEN_VERSION 1, SPEC §6.1): an interactable (kind 'gate',
   * state 'locked') whose use sets the exit `{ kind: 'runEnd', result: 'cleared' }`. Inc 3 (B, GEN_VERSION 2): on the ARENA
   * (role 'boss') it is the far gate from its template's 2 × 2 `S` block (R5): listed 'open' after the Vigil's defeat
   * presentation (use → runEnd 'victory'), or 'locked' (runEnd 'cleared') when the arena is entered with the Vigil hidden.
   * The authored fallback arena has none (the director places it opposite the door). Absent elsewhere.
   */
  gate?: Vec2;
  /**
   * Inc 3 W0 (lead; FINAL shape; B fills it from the arena template): the Vigil arena's boss start `K` and its three choir
   * alcoves `Q` (FLOOR frame, SPEC §6.3, §6.12). Present only on the role-'boss' room. B's script spawns the Vigil at
   * `start` and each choir pack at the alcoves (each alcove glows 1.0 s before: a Telegraph at the alcove, D draws it).
   */
  vigil?: { start: Vec2; choir: readonly Vec2[] };
  encounter: EncounterPlan | null;
  /**
   * Door marker shown from neighbouring rooms (SPEC §7.2): elite skull, treasure chest, stairs, font flame, '?'
   * unknown (entry, combat, transit, secret). Inc 2 W0: 'gate' = floor 3's sealed Vigil gate exit (E's floor map
   * draws it apart from the stairs).
   */
  marker: 'elite' | 'treasure' | 'stairs' | 'font' | 'boss' | 'gate' | 'unknown';
}

/** One generated floor (SPEC §6.5). */
export interface DungeonLayout {
  dungeonId: 'ossuary'; runSeed: number; descent: number; floor: number; areaLevel: number;
  /** `hash` = golden layout hash; `contentHash` = hash of the generator inputs (SPEC §6.6). */
  genVersion: number; contentHash: string; hash: string;
  cellsW: number; cellsH: number; rooms: RoomInstance[]; edges: Edge[];
  entry: number; exit: number; antechamber: number | null; boss: number | null; mainPath: number[];
  secret: { roomId: number; hostId: number; trapdoor: Vec2; arrival: Vec2; ladder: Vec2 };
}

/**
 * The two presentations of one DungeonLayout (SPEC §6.1): 'chamber' = one World per room (`roomMap`, the default);
 * 'floor' = one World per floor (`floorMap`, behind the `floorView` flag). The director is identical in both.
 */
export type PresentationMode = 'chamber' | 'floor';

/**
 * How the hero enters a room (Inc 2 W0; SPEC §6.8, §6.9, §5.6). The director places the hero from it inside
 * `startDungeonRoom`: 'entry' = the floor entry (new floor, Descend, Continue after Rest); 'door' = 1.2 u inside door
 * `fromDoor`, facing inward; 'trapdoor' = the reliquary's arrival point (`secret.arrival`); 'ladder' = beside the
 * trapdoor in the host room; 'respawn' = the death rise at the floor entry (SPEC §5.6). A resume reuses the arrival
 * saved in RunDoc.current, so the hero reappears where the checkpoint's room was entered.
 */
export type RoomArrival = 'entry' | 'door' | 'trapdoor' | 'ladder' | 'respawn';

/**
 * The build's dungeon versions (SPEC §6.6, §8.5): `genVersion` and `contentHash` change layouts (a mismatch takes the
 * "shifted" fallback), `encounterVersion` changes only packs (a mismatch re-plans uncleared rooms). Built by B's
 * `dungeonVersions()` (sim/dungeon/generate.ts); C's pure meta code takes it as a parameter because meta may import
 * only this file of sim/dungeon.
 */
export interface DungeonVersions { genVersion: number; contentHash: string; encounterVersion: number }

/**
 * How F's ExpeditionSession starts a dungeon world (Inc 2; FINAL at the Inc 2 W0 delta). Built from the RunDoc by C's
 * `roomStartOf` (meta/expedition.ts). The session creates the hero first (`createHero` at `map.playerSpawn`), then
 * calls `startDungeonRoom(w, start)`, which places it from `arrival` / `fromDoor` (B).
 */
export interface RoomStart {
  /** null for the courtyard room. */
  layout: DungeonLayout | null;
  room: RoomInstance;
  /** Inc 2 W0: HeroDoc.ledger.run — the run part of every Ossuary drop key ('o:<run>:d<d>:f<f>:…', keys.ts). */
  run: number;
  /** Door the hero came through (an edge id; non-null only for arrival 'door'). */
  fromDoor: number | null;
  /** Inc 2 W0: how the hero enters (placement; see RoomArrival). */
  arrival: RoomArrival;
  /** Inc 2 W0: absent = 'chamber'. 'floor': `w.map` is `floorMap(layout)` and the director tracks the room the hero is in. */
  presentation?: PresentationMode;
  areaLevel: number;
  /** Re-entry of a cleared room: starts in 'intermission' with its ground items. */
  cleared: boolean;
  /** Plan spawn indices of THIS room killed before (they stay dead, SPEC §5.6); see the header for spawn identity. */
  killedSpawns: readonly number[];
  /** Chest ids already opened on this floor (ids are unique per floor). */
  chestsOpened: readonly number[];
  /** Room ids whose Ichor Font is used up. */
  fontsUsed: readonly number[];
  secretRevealed: boolean;
  /** Inc 2 W0: room ids of this floor already cleared (HUD "7/13", door markers, floor-view re-entry). */
  clearedRooms: readonly number[];
  /**
   * Inc 2 W0: the expedition's opening urn has not broken yet (no sealed encounter cleared this expedition), so the
   * next encounter clear in this world breaks it (SPEC §1.3; key `ossuaryUrnKey(run, descent)`). F's session also
   * clears it once the key is in the ledger's `rolledKeys`, so a resume after a crash does not list a spent urn; should
   * it ever be set again after the urn rolled, the key still drops nothing twice.
   */
  urnPending: boolean;
  /** Inc 2 W0, floor view only: killed spawns of the OTHER uncleared rooms of the floor (RunDoc.rooms.killed). */
  roomKills?: readonly { roomId: number; spawns: readonly number[] }[];
  /**
   * The Vigil arena only (Inc 3; SPEC §6.12 "Checkpoint"): the phase to start in — 1 = a fresh fight at 100 % life, 2 = at
   * 50 % life with phase 2 running (a resume or a death retry at the phase start; the hero's carry is RunDoc.current
   * .phaseCarry). Absent = 1. Set by C's `roomStartOf` from RunDoc.current.bossPhase.
   */
  bossPhase?: 1 | 2;
  /** Visit counter of this room (part of the world.rng seed, SPEC §2.7; `chamberSeed` in sim/dungeon/flow.ts). */
  visit: number;
  /**
   * Inc 3 W0 (lead; FINAL): the Vigil is enabled on this device (the `vigil` flag, SPEC §2.6). F sets it on every
   * floor-3 RoomStart (`features.enabled('vigil')`; C's `roomStartOf` never does — it is not save state). Absent / false =
   * the antechamber's arena door is the sealed Vigil gate (see the header). Ignored on floors 1–2 and in the courtyard.
   */
  vigil?: boolean;
}

/**
 * The live room state read back from a dungeon world (Inc 2 W0; SPEC §8.4–8.5), by B's `roomProgress(w)` in
 * sim/dungeon/director.ts: F reads it at every `checkpointSeq` change, exit and `onHidden`; C's `recordRoom` /
 * `recordDeath` fold it into the RunDoc. Floor-frame free (ids only). Kill lists only grow inside a world (a re-plan
 * clears them on resume, before any world starts), and each one is FULL: the kills before this world plus its own.
 */
export interface RoomProgress {
  /** The room the hero is in (floor view: follows the hero). */
  roomId: number;
  /**
   * Inc 2 W0 (review fix): how the hero entered `roomId` — it becomes RunDoc.current.arrival / fromDoor, so a resume places
   * the hero the same way. Chamber: the RoomStart's. Floor view: the RoomStart's while the hero is in the start room; once
   * it walks into another room, 'door' and the edge id of the door it crossed into `roomId` ('trapdoor' / 'ladder' with
   * null after an in-world `takeInWorldExit`). `fromDoor` is non-null only for 'door'.
   */
  arrival: RoomArrival;
  fromDoor: number | null;
  /**
   * Inc 2 W0 (review fix): the WORLD's presentation, from its RoomStart (absent = 'chamber'). Never RunDoc.presentation: a
   * 'floor' RunDoc resumed as chambers (floorView off, R19) reports chamber worlds. 'floor' tells C's `recordRoom` that
   * the world holds the whole floor — RunDoc.ground is replaced by its ground, not merged, and `current` follows `roomId`.
   */
  presentation?: PresentationMode;
  cleared: boolean;
  /** Plan spawn indices of `roomId` killed in this world or before it (they stay dead). */
  killedSpawns: readonly number[];
  /** Chest ids opened on this floor (start list + this world's). */
  chestsOpened: readonly number[];
  /** Room ids whose font is used (start list + this world's). */
  fontsUsed: readonly number[];
  secretRevealed: boolean;
  /** The world's RoomStart.visit (floor view: kept whatever room the hero walks into). */
  visit: number;
  bossPhase?: 1 | 2;
  /**
   * Floor view only: every room this world ENTERED or changed (cleared or killed spawns), the current one included, each
   * with its full kill list. C's `recordRoom` adds them to `visited` and folds their kills (review fix: "entered" so a room
   * crossed without a fight still counts as visited — "Chamber N", the floor map's seen rule).
   */
  rooms?: readonly { roomId: number; cleared: boolean; killedSpawns: readonly number[] }[];
}

/** How F's CourtyardSession starts Courtyard Spoils (SPEC §6.11). */
export interface CourtyardStart {
  runSeed: number;
  /** HeroDoc.ledger.run (drop keys 'cy:<run>:…'). */
  run: number;
  heroLevel: number;
  /** clamp(heroLevel − 1, 2, 4), fixed for the run (B's `courtyardArea`). */
  areaLevel: number;
}

/**
 * Read-only view of one interactable (SPEC §6.8): D's InteractableLayer draws it, the HUD may mark it.
 * Interactables are side-table records of the room director, not Entities, and have no collision.
 *
 * Inc 2 W0 rulings: `(kind, id, roomId)` identifies an interactable in a world — D keys its view pool by all three, and
 * the FxEvent 'interact' and the `interacted` event carry all three in Ossuary worlds (`roomId`, set by B's director):
 * door = PlacedDoor.id (= Edge.id); chest = its floor-unique chest id; urn, font, stairs, gate, trapdoor, ladder = their
 * room id (the courtyard keeps its Inc 1 ids). `pos` is in the world's map frame (door: the midpoint of its two socket
 * tiles; stairs: the centre of the 2 × 2). In a chamber world the list holds the current room's interactables, where
 * `(kind, id)` is already unique; in a floor world every room's (D culls by `roomId`), and each door appears once PER
 * SIDE — the same edge id under the two rooms' ids, each with its own `pos`, `edge`, `to` and state (a sealing room
 * drops only its own portcullis, SPEC §6.8) — so `(kind, id)` alone collides there.
 * States by kind: door 'open' (passable) | 'locked' (sealed: portcullis down); chest 'locked' (room not calm) →
 * 'idle' → 'open'; urn 'idle' → 'open'; trapdoor 'hidden' (LISTED with `tell`: D draws the ash drift and the motes) →
 * 'idle' (revealed) → 'used'; ladder 'idle'; stairs 'idle'; font 'idle' → 'used'; gate 'locked' (the sealed Vigil gate).
 */
export interface InteractableView {
  id: number; kind: InteractKind; pos: Vec2;
  state: 'idle' | 'locked' | 'open' | 'used' | 'hidden';
  roomId: number;
  /** Inc 2 W0, doors: the room edge the door sits on (portcullis and marker orientation). */
  edge?: 'n' | 'e' | 's' | 'w';
  /** Inc 2 W0: door = the room beyond (its `marker` is the door marker); trapdoor = the secret room; ladder = the host room. */
  to?: number;
  /** Inc 2 W0, a 'hidden' trapdoor: its tell is drawn (ash drift, ember motes every 2 s; SPEC §6.9). */
  tell?: boolean;
}
