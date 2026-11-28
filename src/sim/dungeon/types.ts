/**
 * Dungeon contract (M2, SPEC §6.3, §6.5, §2.9). Owner after W0: stream B. Types only.
 *
 * One `DungeonLayout` per floor (generated from `runSeed`, never saved: RunDoc keeps the seed). The chamber
 * presentation runs one World per room (`roomMap(layout, roomId)`, Inc 2); Courtyard Spoils (Inc 1) is one
 * room on the unchanged M1 arena map (`courtyardRoom(map)`). The room director (sim/dungeon/director.ts) runs
 * at step 7a and writes `world.director.dungeon` (DungeonHudState in sim/types.ts) every step.
 *
 * `src/meta/**` and `src/content/**` may import this file (types); the sim reads it freely.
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
  encounter: EncounterPlan | null;
  /** Door marker shown from neighbouring rooms (SPEC §7.2). */
  marker: 'elite' | 'treasure' | 'stairs' | 'font' | 'boss' | 'unknown';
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

/** How F's ExpeditionSession starts a chamber world (Inc 2): the room plus its saved state (RunDoc.current / rooms). */
export interface RoomStart {
  /** null for the courtyard room. */
  layout: DungeonLayout | null;
  room: RoomInstance;
  /** Door the hero came through (null = the floor entry). */
  fromDoor: number | null;
  areaLevel: number;
  /** Re-entry of a cleared room: starts in 'intermission' with its ground items. */
  cleared: boolean;
  /** Spawn socket ids killed before (they stay dead, SPEC §5.6). */
  killedSpawns: readonly number[];
  chestsOpened: readonly number[];
  fontsUsed: readonly number[];
  secretRevealed: boolean;
  bossPhase?: 1 | 2;
  /** Visit counter of this room (part of the world.rng seed, SPEC §2.7). */
  visit: number;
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
 */
export interface InteractableView {
  id: number; kind: InteractKind; pos: Vec2;
  state: 'idle' | 'locked' | 'open' | 'used' | 'hidden';
  roomId: number;
}
