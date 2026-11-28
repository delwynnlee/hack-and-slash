/**
 * Drop sources (SPEC §4.1; GAME_BALANCE §8.1 "M2 source table"). Owner: stream A. Pure data.
 *
 * One row per `DropSourceKind` that rolls: item count, rarity floor, cascade multipliers, item-level bonus and
 * currency. 'start' (the starter kit) and 'debug' (?forceDrop) never roll from this table. 'boss' is the Ashen
 * Vigil (Inc 3). Courtyard Spoils uses the kill, elite, chest and urn rows at its area (§6.11).
 *
 * Item count = `fixed` + (1 with `extraChance`); a kill drops 1 item with `chance` 0.08, else none. TF never
 * changes any count (SPEC §4.4). Glyph chances are data for Inc 4 (no glyph rolls before then).
 */
import type { CurrencyId, DropSourceKind, Rarity } from '../../sim/items/types';

export type RollingSource = Exclude<DropSourceKind, 'start' | 'debug'>;

export interface CurrencyRoll {
  id: CurrencyId;
  /** Chance the source drops this currency at all (1 = always). */
  chance: number;
  /** Uniform integer amount min..max (inclusive). */
  min: number; max: number;
  /** Adds ⌊areaLevel / perArea⌋ to `max` (kill Ash: U{1, 1 + ⌊a/4⌋}). */
  perArea?: number;
  /** Adds perDescent × (descent − 1) to min and max (Vigil Ash: 20 + 4 (d − 1)). */
  perDescent?: number;
  /** Adds ⌊descent / 2⌋ to min and max (Vigil Embers: 1 + ⌊d/2⌋). */
  halfDescent?: boolean;
}

export interface SourceDef {
  id: RollingSource;
  /** Items always rolled. */
  fixed: number;
  /** Chance of one extra item (elite, chest: 0.5). */
  extraChance: number;
  /** Kill only: the chance of ONE item instead of `fixed` (0.08). */
  chance?: number;
  /** Rarity floor applied after the cascade (secret, Vigil: Magic). */
  floor: Rarity | null;
  /** Floor for the hero's first 5 runs only (the opening urn: Magic for an empty-or-Common slot, SPEC §1.3). */
  firstRunsFloor?: Rarity;
  /** Cascade multipliers (SPEC §4.1; GAME_BALANCE §8.2). */
  mult: { magic: number; rare: number; legendary: number; mythic: number };
  /** Vigil on Descent I: the Legendary multiplier is 3, not 8 (SPEC §4.1). */
  legendaryMultDescent1?: number;
  /** Item level = min(19, areaLevel + ilvlBonus). */
  ilvlBonus: number;
  currency: readonly CurrencyRoll[];
  /** Inc 4 (glyph drops); data only in Inc 1–3. */
  glyphChance: number;
}

const CHEST_MULT = { magic: 1, rare: 1.5, legendary: 1.5, mythic: 1.5 } as const;

export const SOURCES: Readonly<Record<RollingSource, SourceDef>> = {
  kill: {
    id: 'kill', fixed: 0, extraChance: 0, chance: 0.08, floor: null,
    mult: { magic: 1, rare: 1, legendary: 1, mythic: 1 }, ilvlBonus: 0,
    currency: [{ id: 'ash', chance: 0.25, min: 1, max: 1, perArea: 4 }], glyphChance: 0.004,
  },
  elite: {
    id: 'elite', fixed: 1, extraChance: 0.5, floor: null,
    mult: { magic: 1.5, rare: 2.5, legendary: 3, mythic: 3 }, ilvlBonus: 1,
    currency: [{ id: 'ash', chance: 1, min: 3, max: 6 }, { id: 'embers', chance: 0.1, min: 1, max: 1 }], glyphChance: 0.05,
  },
  chest: {
    id: 'chest', fixed: 1, extraChance: 0.5, floor: null, mult: CHEST_MULT, ilvlBonus: 1,
    currency: [{ id: 'ash', chance: 1, min: 4, max: 8 }], glyphChance: 0.03,
  },
  urn: {
    id: 'urn', fixed: 1, extraChance: 0, floor: null, firstRunsFloor: 'magic', mult: CHEST_MULT, ilvlBonus: 1,
    currency: [{ id: 'ash', chance: 1, min: 2, max: 4 }], glyphChance: 0,
  },
  secret: {
    id: 'secret', fixed: 2, extraChance: 0, floor: 'magic', mult: CHEST_MULT, ilvlBonus: 2,
    currency: [{ id: 'ash', chance: 1, min: 8, max: 14 }, { id: 'embers', chance: 1, min: 1, max: 1 }], glyphChance: 1,
  },
  boss: {
    id: 'boss', fixed: 4, extraChance: 0, floor: 'magic',
    mult: { magic: 1, rare: 2.5, legendary: 8, mythic: 10 }, legendaryMultDescent1: 3, ilvlBonus: 2,
    currency: [{ id: 'ash', chance: 1, min: 20, max: 20, perDescent: 4 }, { id: 'embers', chance: 1, min: 1, max: 1, halfDescent: true }],
    glyphChance: 0.25,
  },
};
