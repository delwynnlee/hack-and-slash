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
