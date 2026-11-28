/**
 * Strike / Toughness and the hero sheet (SPEC §2.9, §7.4). Owner after W0: stream C (hero-sheet maths).
 * Pure, deterministic, NO RNG (tests/estimate.test.ts asserts it); ≤ 0.1 ms per compare.
 *
 *  - Strike: mean damage per second of the full Grave Cleave combo (× 1.00 / 1.05 / 1.80) × attack speed ×
 *    (weapon average + added average) × the real attacker pools × Wrath at 50 Rage × crit expectation, against a
 *    Grave Knight of `areaLevel` (armour 30 × area factor, not staggered, resistances 0).
 *  - Toughness: effective life = life ÷ (1 − mitigation), mean of a reference area-knight Overhead Cleave
 *    (physical) and a reference ember bolt (fire).
 *  - `heroSheet` is what ProfileView's hero card shows; meta (C) calls it instead of importing sim/hero/derive.
 *
 * W0 STUB: base-sheet numbers only. life / armour are the Revenant base sheet (120 / 20, items ignored, no
 * level growth); Strike is 0 and Toughness equals life (no mitigation), for every input. C replaces it.
 */
import { REVENANT_BASE_STATS } from '../player/constants';
import type { EquipSlot, ItemInstance } from './types';

/** Read-only equipped map (a missing key = an empty slot). */
export type EquippedItems = Readonly<Partial<Record<EquipSlot, ItemInstance>>>;

export interface HeroSheetView { level: number; life: number; armour: number; strike: number; toughness: number }

/** The hero card numbers for a level and loadout at an area level (W0 stub: base sheet, see module doc). */
export function heroSheet(level: number, equipped: EquippedItems, areaLevel: number): HeroSheetView {
  void equipped; void areaLevel;
  const life = REVENANT_BASE_STATS.maxLife ?? 120;
  return { level, life, armour: REVENANT_BASE_STATS.armor ?? 20, strike: 0, toughness: life };
}

/** Strike and Toughness of a loadout (compare = estimate(after) vs estimate(before)). W0 stub: see module doc. */
export function estimate(level: number, equipped: EquippedItems, areaLevel: number): { strike: number; toughness: number } {
  const s = heroSheet(level, equipped, areaLevel);
  return { strike: s.strike, toughness: s.toughness };
}
