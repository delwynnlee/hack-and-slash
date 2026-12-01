/**
 * Ossuary floor recipe: the shared grid constants (SPEC §6.1, §6.5). Owner: stream B. Pure data.
 *
 * Inc 2 W0 (lead) fixes only what other streams read: the footprint grid. B adds the generator's own recipe
 * constants here (main path length L, R, branch / merge / loop odds, the role-allocation order, SPEC §6.2, §6.5);
 * they feed `contentHash` (SPEC §6.6), the grid included.
 *
 * Tile frames (W0 ruling, docs/M2_INC2_HANDOFF.md): a floor is `cellsW × cellsH` cells of `cellTiles` tiles plus a
 * `border`-tile rock ring, so the floor map is `cellTiles·cellsW + 2·border` tiles wide and cell (cx, cy)'s footprint
 * starts at floor tile `border + cellTiles·cx`. Every position in a DungeonLayout is in this FLOOR frame
 * (sim/dungeon/types.ts); a chamber map (`roomMap`) is the room's footprint plus one tile on every side.
 */

/** GEN_VERSION 1 (Inc 2): floors 1–3 are 5 × 4 cells of 16 × 16 tiles; floor 3 ends at the sealed Vigil gate. */
export const OSSUARY_GRID = {
  /** Tiles per cell side (SPEC §6.1). */
  cellTiles: 16,
  /** Grid width / height in cells, floors 1–3 (SPEC §6.1; floor 3 becomes 5 × 5 with GEN_VERSION 2 in Inc 3). */
  cellsW: 5,
  cellsH: 4,
  /** Rock ring around the whole floor (floor frame) and around a chamber map (beyond its footprint), in tiles. */
  border: 1,
} as const;

/**
 * Inc 3 W0 (lead; FINAL shape, used by B's GEN_VERSION 2 generator, SPEC §6.1, §6.5 step 1): floor 3 is 5 × 5 cells
 * with a 2 × 2 Vigil block reserved in a random corner and the antechamber's cell beside it. Kept apart from OSSUARY_GRID
 * so floors 1–2 (5 × 4) and today's contentHash are untouched; B folds it into `layoutContentHash` with the bump.
 */
export const OSSUARY_VIGIL_GRID = {
  floor: 3,
  cellsW: 5,
  cellsH: 5,
  /** The arena's footprint in cells (SPEC §6.1: 2 × 2; template interior 26 × 26, SPEC §6.12). */
  vigil: { w: 2, h: 2 },
} as const;

/**
 * The floor recipe of the generator (SPEC §6.2, §6.5; GEN_VERSION 1). Every number here changes layouts, so the whole
 * object feeds `contentHash` (SPEC §6.6). Encounter tables are NOT here (content/dungeons/ossuary/encounters.ts,
 * ENCOUNTER_VERSION).
 */
export const OSSUARY_RECIPE = {
  /** Main path: a self-avoiding walk of L = int(min, max) rooms from an edge cell (SPEC §6.5 step 2). */
  mainPath: { min: 7, max: 9, straightChance: 0.4, attempts: 64, maxExpansions: 4000 },
  /** Regular rooms R = int(min, max) (SPEC §6.2: the secret and the Vigil are extra). */
  regularRooms: { min: 12, max: 13 },
  /** Branches from main-path indices 1..L−2, the middle third weighted ×2, of 1–3 rooms (SPEC §6.5 step 3). */
  branch: { middleWeight: 2, otherWeight: 1, lengthMin: 1, lengthMax: 3, attempts: 200 },
  /** A non-critical room takes 2 cells as it is placed with p 0.3, at most 2 per floor (SPEC §6.5 step 3). */
  merge: { chance: 0.3, maxPerFloor: 2 },
  /** One extra edge with p 0.3 between adjacent rooms ≥ 3 apart in the graph, never touching entry or exit (step 5). */
  loop: { chance: 0.3, minGraphDistance: 3 },
  /** Role allocation (SPEC §6.2), in this fixed order; one draw per optional role. */
  roles: {
    /** entry + exit + elite E + treasure + transit + combat (5 − E) = 9 on every floor. */
    fixedRooms: 9,
    sealedEncounters: 5,
    secondEliteChance: 0.5,
    fontChance: 0.6,
    secondTreasureChance: 0.4,
    transitMax: 3,
    /** Main-path depth bands (index / (L − 1)): floor 1's elite, floors 2–3's main elite, the font. */
    eliteDepthFloor1: [0.6, 1] as const,
    eliteDepthLater: [0.55, 0.8] as const,
    fontDepth: [0.4, 0.6] as const,
  },
  /** Secret host: a combat / transit / treasure room off main-path indices 0–1, a branch room with p 0.7 (step 7). */
  secret: { branchChance: 0.7, minMainIndex: 2 },
  /** A template is used at most this often per floor, never by a graph neighbour (step 8). */
  templateMaxUses: 2,
  /** Validation retries before the authored fallback (step 10). */
  retries: 20,
} as const;
