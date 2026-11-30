/**
 * Ossuary encounter tables (SPEC §6.7). Owner: stream B. Pure data.
 *
 * Inc 2 W0 (lead): only the version constant exists. It is the SINGLE source of ENCOUNTER_VERSION (SPEC §6.6,
 * §14; M2_PLAN §3.4 listed sim/dungeon/types.ts, which stays type-only — lead ruling, docs/M2_INC2_HANDOFF.md).
 * B adds the threat costs, budgets, motifs and elite weights here.
 *
 * Versioning rule (SPEC §6.6): encounter tables, budgets, motif weights and tuning constants are versioned by
 * ENCOUNTER_VERSION, apart from the layout's `contentHash`. A RunDoc with another `encounterVersion` keeps its layout,
 * cleared rooms and ground items and re-plans the packs of uncleared rooms (no notice; SPEC §8.5); its killed-spawn
 * indices of uncleared rooms are dropped on that re-plan (they would name other foes; lead ruling at W0). Bump it with
 * any change here that alters a room's plan for the same seed, and list the bump in CHANGELOG.md.
 */

export const ENCOUNTER_VERSION = 1;
