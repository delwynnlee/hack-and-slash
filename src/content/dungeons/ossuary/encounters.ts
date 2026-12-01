/**
 * Ossuary encounter tables and room pacing (SPEC §6.7, §6.8, §6.9). Owner: stream B. Pure data.
 *
 * The SINGLE source of ENCOUNTER_VERSION (SPEC §6.6, §14; M2_PLAN §3.4 listed sim/dungeon/types.ts, which stays
 * type-only — lead ruling, docs/M2_INC2_HANDOFF.md R4).
 *
 * Versioning rule (SPEC §6.6): encounter tables, budgets, motif weights and tuning constants are versioned by
 * ENCOUNTER_VERSION, apart from the layout's `contentHash`. A RunDoc with another `encounterVersion` keeps its layout,
 * cleared rooms and ground items and re-plans the packs of uncleared rooms (no notice; SPEC §8.5); its killed-spawn
 * indices of uncleared rooms are dropped on that re-plan (they would name other foes; lead ruling at W0, R5). Bump it with
 * any change here that alters a room's plan for the same seed, and list the bump in CHANGELOG.md.
 *
 * Plans are drawn by `planOssuaryRoom` (sim/dungeon/encounters.ts) from the floor stream's `fork('enc:' + roomId)`
 * (SPEC §2.7), so they depend on the floor seed, the room (role, cells, tags, sockets) and this file only.
 *
 * Budgets (SPEC §6.7 r2, flat on every Descent): combat 1 × 1: 5, 2 × 1: 8, the unlit room + 2; elite room: 1 elite
 * (knight 50 %, cultist 20 %, gorehound 20 %, bone caller 10 %) + escorts of 5 + (f − 1); treasure guard 4 with 50 %;
 * transit 0–2 husk stragglers. A budget above 8 splits into two packs (pack 2 rises when ≤ 2 foes remain or 12 s after
 * pack 1). At most 1 knight per room on floors 1–2, 2 on floor 3 (the elite counts).
 */
import { ELITE_THREAT, FILLER_DEF, THREAT_COST } from '../courtyard';

/**
 * 1 = Inc 2. 2 = Inc 3 (B): the reliquary's "ossuary keepers" pack on floors 2–3 (OSSUARY_KEEPERS; SPEC §6.9). A RunDoc of
 * version 1 would re-plan its uncleared rooms; in practice every Inc 2 RunDoc is already 'shifted' by GEN_VERSION 2.
 */
export const ENCOUNTER_VERSION = 2;

/** Threat cost per enemy (SPEC §6.7; the courtyard's table is the one source); an elite adds ELITE_THREAT. */
export const OSSUARY_THREAT_COST: Readonly<Record<string, number>> = THREAT_COST;
export const OSSUARY_ELITE_THREAT = ELITE_THREAT;
export const OSSUARY_FILLER_DEF = FILLER_DEF;

export const OSSUARY_BUDGETS = {
  combat1x1: 5,
  combat2x1: 8,
  unlitBonus: 2,
  eliteEscortBase: 5,
  eliteEscortPerFloor: 1,
  treasureGuard: 4,
  treasureGuardChance: 0.5,
  transitStragglersMin: 0,
  transitStragglersMax: 2,
  /** Budgets above this split into two packs. */
  onePackMaxBudget: 8,
  /** Pack 2 rises when at most this many foes remain (alive + queued) … */
  pack2RemainingAtMost: 2,
  /** … or this long after pack 1 triggered. */
  pack2AfterSec: 12,
} as const;

/** Knights allowed per room by floor (index floor − 1; the elite counts). */
export const OSSUARY_KNIGHT_CAP: readonly [number, number, number] = [1, 1, 2];

/** A pack motif: core units (each from `minBudget`, and from `minFloor` when set), then husks up to the budget. */
export interface OssuaryMotif {
  id: string;
  /** Banner name (ASCII). */
  name: string;
  weight: number;
  /** First floor the motif appears on. */
  minFloor: 1 | 2 | 3;
  core: readonly { defId: string; minBudget: number; minFloor?: 1 | 2 | 3 }[];
}

/** SPEC §6.7 motifs (weighted, floor-gated). */
export const OSSUARY_MOTIFS: readonly OssuaryMotif[] = [
  { id: 'husk_choir', name: 'Husk Choir', weight: 2, minFloor: 1, core: [] },
  {
    id: 'knights_watch', name: "Knight's Watch", weight: 2, minFloor: 1,
    core: [{ defId: 'grave_knight', minBudget: 4 }, { defId: 'grave_knight', minBudget: 7, minFloor: 3 }],
  },
  {
    id: 'pyre_cell', name: 'Pyre Cell', weight: 2, minFloor: 1,
    core: [{ defId: 'ash_cultist', minBudget: 3 }, { defId: 'ash_cultist', minBudget: 5, minFloor: 2 }],
  },
  {
    id: 'hound_run', name: 'Hound Run', weight: 2, minFloor: 1,
    core: [{ defId: 'gorehound', minBudget: 3 }, { defId: 'gorehound', minBudget: 5 }],
  },
  { id: 'bone_rite', name: 'Bone Rite', weight: 1, minFloor: 2, core: [{ defId: 'bone_caller', minBudget: 4 }] },
];

/** Transit stragglers' motif id (husks rising on entry; never sealed). */
export const STRAGGLER_MOTIF = 'stragglers';

/**
 * Inc 3 (SPEC §6.9 "from Inc 3 a 3-husk 'ossuary keepers' pack on floors 2–3"; PLAN §4.9 cut item 5, done): the secret
 * reliquary's guard — `count` husks rising in the reliquary when the hero arrives (unsealed: the reliquary has no doors;
 * its chest opens once they are dead). Normal kills (loot sources, XP). The authored fallback floors keep an empty
 * reliquary.
 */
export const OSSUARY_KEEPERS = { motif: 'ossuary_keepers', count: 3, minFloor: 2 } as const;

/** The elite of an elite room (SPEC §6.7). */
export const OSSUARY_ELITE_WEIGHTS: readonly { defId: string; weight: number }[] = [
  { defId: 'grave_knight', weight: 0.5 }, { defId: 'ash_cultist', weight: 0.2 }, { defId: 'gorehound', weight: 0.2 }, { defId: 'bone_caller', weight: 0.1 },
];

/**
 * Room runtime pacing (SPEC §6.8, §6.9). Seconds and tile units (u). Versioned with the tables above.
 */
export const OSSUARY_ROOM_PACING = {
  /** Chamber: an uncleared encounter room activates this long after arrival. */
  introSec: 0.6,
  /** Floor view: the hero activates a room once this far past the doorway (inner face of the door tiles). */
  activationDepth: 1.5,
  /**
   * The portcullis drop (presentation): the door tiles are solid from the seal's start (it starts only with the hero
   * inside and the tiles clear of bodies), the drop takes this long, then the rise delay runs.
   */
  sealSec: 0.4,
  /** Pack 1 rises this long after the doors are down. */
  riseDelaySec: 0.6,
  /** Door arrival: the hero stands this far inside the inner face of the door, facing inward. */
  arrivalInset: 1.2,
  /** A door exit: the hero's centre this far past the inner face of an open door, moving outward. */
  exitDepth: 0.6,
  /** A chest opens with the hero within this distance once the room is calm. */
  chestRadius: 1.2,
  /** The Ichor Font refills the flasks once with the hero within this distance. */
  fontRadius: 1.0,
  /** Trapdoor / ladder exits: the hero's centre within this distance of the socket. */
  hatchRadius: 0.6,
  /** A `slam` strike resolving within this distance of a hidden trapdoor reveals it (SPEC §6.9). */
  revealRadius: 1.6,
  /** The hollow footstep: the hero within this distance of a hidden trapdoor, at most once per `hollowEverySec`. */
  hollowRadius: 1.2,
  hollowEverySec: 1.2,
  /** Ladder arrival: this far beside the trapdoor. */
  ladderOffset: 1.2,
  // Inc 3 (R16, SPEC §6.9 r2.8): the Inc 2 `hatchRearmMargin` hysteresis is gone — a trapdoor the hero climbed out of
  // re-arms only after the hero leaves the room (sim/dungeon/ossuary.ts `trapLockRoom`); no distance constant remains.
  /** Foes appear at least this far from the hero and from every door (SPEC §6.7). */
  spawnFromHero: 4,
  spawnFromDoor: 4,
} as const;

/** Banner texts (ASCII; announce styles 'secret' / 'info'). */
export const OSSUARY_BANNERS = {
  reveal: 'A hollow beneath the ash',
  sealed: 'The doors fall',
} as const;
