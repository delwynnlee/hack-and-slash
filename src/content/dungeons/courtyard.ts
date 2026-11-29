/**
 * Courtyard Spoils content (M2 Inc 1, SPEC §6.11; owner: stream B). Pure data: the encounter table, the motif
 * compositions, threat costs, the opening urn and the Courtyard Reliquary positions on the M1 arena map, the
 * pacing constants and the banner titles. The runtime is sim/dungeon/courtyard.ts.
 *
 *  - Area = clamp(heroLevel − 1, 2, 4), fixed at run start ("the ash ripens": Rares from hero Lv 5, SPEC §4.3).
 *  - Six encounters with budgets 5, 6, 7, elite (1 elite + 5 of escorts), 8, 9 (≈ 35 kills [est]); a budget above
 *    8 splits into two packs, the second rising when ≤ 2 foes remain or 12 s after the first (SPEC §6.7).
 *  - 4 s between encounters ("The ash stirs"); the opening urn breaks on the first clear (SPEC §1.3); the
 *    Courtyard Reliquary unlocks after encounter 6 and opens within 1.2 u (SPEC §6.8).
 *
 * `COURTYARD_ENCOUNTER_VERSION` versions the table, motif and budget data (the analogue of the Ossuary's
 * ENCOUNTER_VERSION, SPEC §6.6): bump it with any change here that alters a run's plans for the same seed.
 *
 * Names are ASCII (FONT_LABEL) and checked by tests/content-names.test.ts; ids are frozen by
 * tests/content-ids.test.ts once the lead refreshes the snapshot at integration.
 */
import type { Vec2 } from '../../sim/types';

export const COURTYARD_ENCOUNTER_VERSION = 1;

/** Courtyard area band (SPEC §6.11): clamp(heroLevel − 1, min, max). */
export const COURTYARD_AREA = { min: 2, max: 4 } as const;

/**
 * Pacing (SPEC §6.7, §6.8, §6.11). Seconds unless named otherwise. A pack's arrivals use the lab's Hollow
 * delivery (TIER_DELIVERY.hollow in sim/arena/waves.ts: first after 0.3 s, spread over 2 s, husks rise in 0.9 s).
 */
export const COURTYARD_PACING = {
  /** Before encounter 1 (the lab's intro countdown). */
  introSec: 3,
  /** Between encounters ("The ash stirs"). */
  betweenSec: 4,
  /**
   * Each clear before the last refills this many Ichor Flask charges (capped at the maximum) and heals this
   * fraction of max life: a breath before the next pack, so a Lv 1 hero is not walled by encounter 4 (the elite)
   * with empty flasks (Inc 1 fixer, critic; measured in SPEC §6.11). Courtyard only: the lab is unchanged.
   */
  clearFlaskRefill: 1,
  clearHealFrac: 0.25,
  /** Budgets above this split into two packs (SPEC §6.7). */
  onePackMaxBudget: 8,
  /** Pack 2 rises when at most this many foes remain (alive + queued) … */
  pack2RemainingAtMost: 2,
  /** … or this long after pack 1 triggered. */
  pack2AfterSec: 12,
  /** The reliquary opens when the hero's centre is within this distance (u). */
  chestRadius: 1.2,
  /** From the reliquary opening to the run-end exit (the drop lands and shows its beams first). */
  runEndDelaySec: 2.5,
} as const;

/** Threat cost per enemy definition (SPEC §6.7); an elite adds ELITE_THREAT. */
export const THREAT_COST: Readonly<Record<string, number>> = {
  husk: 1, gorehound: 2, ash_cultist: 2, bone_caller: 3, grave_knight: 3,
};
export const ELITE_THREAT = 6;

/** The filler unit of every motif (cost 1). */
export const FILLER_DEF = 'husk';

/** A pack motif: core units (each from `minBudget`), then husks up to the budget (SPEC §6.7 motifs). */
export interface CourtyardMotif {
  id: string;
  /** Shown in the encounter's banner (ASCII). */
  name: string;
  core: readonly { defId: string; minBudget: number }[];
}

export const COURTYARD_MOTIFS: Readonly<Record<string, CourtyardMotif>> = {
  husk_choir: { id: 'husk_choir', name: 'Husk Choir', core: [] },
  knights_watch: { id: 'knights_watch', name: "Knight's Watch", core: [{ defId: 'grave_knight', minBudget: 5 }] },
  pyre_cell: {
    id: 'pyre_cell', name: 'Pyre Cell',
    core: [{ defId: 'ash_cultist', minBudget: 3 }, { defId: 'ash_cultist', minBudget: 8 }],
  },
  hound_run: {
    id: 'hound_run', name: 'Hound Run',
    core: [{ defId: 'gorehound', minBudget: 3 }, { defId: 'gorehound', minBudget: 6 }],
  },
  bone_rite: { id: 'bone_rite', name: 'Bone Rite', core: [{ defId: 'bone_caller', minBudget: 6 }] },
};

/** One courtyard encounter: its budget (escorts only for the elite encounter) and its weighted motifs. */
export interface CourtyardEncounterDef {
  id: string;
  budget: number;
  elite: boolean;
  motifs: readonly { motif: string; weight: number }[];
}

/** The six encounters in order (SPEC §6.11: budgets 5, 6, 7, elite (1 + 5), 8, 9). */
export const COURTYARD_ENCOUNTER_TABLE: readonly CourtyardEncounterDef[] = [
  { id: 'cy.enc1', budget: 5, elite: false, motifs: [{ motif: 'husk_choir', weight: 2 }, { motif: 'pyre_cell', weight: 1 }] },
  {
    id: 'cy.enc2', budget: 6, elite: false,
    motifs: [{ motif: 'husk_choir', weight: 1 }, { motif: 'knights_watch', weight: 1 }, { motif: 'pyre_cell', weight: 1 }, { motif: 'hound_run', weight: 1 }],
  },
  {
    id: 'cy.enc3', budget: 7, elite: false,
    motifs: [{ motif: 'knights_watch', weight: 1 }, { motif: 'pyre_cell', weight: 1 }, { motif: 'hound_run', weight: 1 }, { motif: 'bone_rite', weight: 1 }],
  },
  // Elite encounter: 1 elite + escorts of budget 5 (never a second knight: at most 1 knight per room on floor 1).
  {
    id: 'cy.enc4', budget: 5, elite: true,
    motifs: [{ motif: 'husk_choir', weight: 2 }, { motif: 'pyre_cell', weight: 1 }, { motif: 'hound_run', weight: 1 }],
  },
  {
    id: 'cy.enc5', budget: 8, elite: false,
    motifs: [{ motif: 'knights_watch', weight: 1 }, { motif: 'pyre_cell', weight: 1 }, { motif: 'hound_run', weight: 1 }, { motif: 'bone_rite', weight: 1 }],
  },
  {
    id: 'cy.enc6', budget: 9, elite: false,
    motifs: [{ motif: 'knights_watch', weight: 1 }, { motif: 'pyre_cell', weight: 1 }, { motif: 'hound_run', weight: 1 }, { motif: 'bone_rite', weight: 1 }],
  },
];

/** The elite of the elite encounter (SPEC §6.7: knight 50 %, cultist 20 %, gorehound 20 %, bone caller 10 %). */
export const COURTYARD_ELITE_WEIGHTS: readonly { defId: string; weight: number }[] = [
  { defId: 'grave_knight', weight: 0.5 }, { defId: 'ash_cultist', weight: 0.2 }, { defId: 'gorehound', weight: 0.2 }, { defId: 'bone_caller', weight: 0.1 },
];

/**
 * Interactable positions on the M1 arena map (`createArenaMap()`, 26 × 26; the hero starts at (13, 19.5)
 * facing north): the opening urn 3 u in front of the start, the Courtyard Reliquary on the ritual circle.
 * Both on floor tiles and clear of every solid prop (tests/dungeon-courtyard.test.ts).
 */
export const COURTYARD_URN_POS: Readonly<Vec2> = { x: 13, y: 16.4 };
export const COURTYARD_CHEST_POS: Readonly<Vec2> = { x: 13, y: 12 };
/** Interactable ids (unique per world; D's InteractableLayer keys sprites by them). */
export const COURTYARD_URN_ID = 1;
export const COURTYARD_CHEST_ID = 2;

/** Banner titles (announce text; ASCII). Sub-lines carry the numbers and are built by the runtime. */
export const COURTYARD_BANNERS: Readonly<Record<'intro' | 'between' | 'reliquary' | 'victory' | 'defeat', { title: string }>> = {
  intro: { title: 'Ashen Courtyard' },
  between: { title: 'The ash stirs' },
  reliquary: { title: 'The reliquary wakes' },
  victory: { title: 'The courtyard is quiet' },
  defeat: { title: 'You have fallen' },
};
