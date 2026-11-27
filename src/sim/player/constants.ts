/**
 * Revenant class constants: base stats, Rage / Wrath rules, Grave Step, Ichor Flask and controller
 * feel numbers. Values are transcribed from docs/M1_COMBAT_SPEC.md (authoritative) and
 * GAME_BALANCE.md §3; ability numbers live in src/sim/abilities/revenant/tuning.ts.
 */
import type { StatId } from '../types';

/** Base stat sheet of the Revenant at Hollow tier, level 1. Tier packages are added as modifiers. */
export const REVENANT_BASE_STATS: Readonly<Partial<Record<StatId, number>>> = {
  maxLife: 120,
  lifeRegen: 1,
  armor: 20,
  maxPoise: 60,
  maxResource: 100,
  weaponMin: 9,
  weaponMax: 15,
  attackSpeed: 1,
  critChance: 0.05,
  critMulti: 1.5,
  moveSpeed: 5,
  dodgeCharges: 2,
  dodgeRecharge: 1.6,
  rageOnHit: 6,
};

/** Collision radius and mass of the Revenant body. */
export const PLAYER_RADIUS = 0.42;
export const PLAYER_MASS = 1.6;
/** Initial facing: world (+x, +y), i.e. straight down the screen in the isometric view. */
export const PLAYER_START_FACING = Math.PI / 4;

// ───────────────────────────── Rage & Wrath ─────────────────────────────

/** Rage for every additional target hit by the same swing (the first target grants `rageOnHit`). */
export const RAGE_PER_EXTRA_TARGET = 2;
/** Per-swing Rage cap as a multiple of `rageOnHit` (6 → 12 at base, as in the spec). */
export const RAGE_SWING_CAP_MULT = 2;
/** Rage gained per this fraction of max life lost (1 Rage per 2 %). */
export const RAGE_PER_LIFE_FRACTION = 0.02;
/** StatModifier source of the Wrath attack-speed bonus (shown in stat breakdowns). */
export const WRATH_SOURCE = 'wrath';

// ───────────────────────────── Controller feel ─────────────────────────────

/** Seconds a press that could not execute immediately stays buffered. */
export const INPUT_BUFFER_SECONDS = 0.2;
/** Facing turn rate (rad/s) toward the movement direction while not acting. */
export const FREE_TURN_RATE = 18;
/** Movement input below this length counts as standing still. */
export const MOVE_DEADZONE = 0.1;
/** Auto-target search radius used by the controller (Earthsplitter range). */
export const TARGET_RANGE = 8;

// ───────────────────────────── Grave Step (dodge) ─────────────────────────────

export const DODGE_DURATION = 0.36;
export const DODGE_DISTANCE = 4.2;
/** Normalised invulnerability window of the roll. */
export const DODGE_IFRAMES: readonly [number, number] = [0, 0.75];
/** Normalised time after which attacks, abilities and another dodge may cancel the roll. */
export const DODGE_CANCEL_AFTER = 0.75;

// ───────────────────────────── Ichor Flask (potion) ─────────────────────────────

export const POTION_CHARGES = 3;
/** Total heal as a fraction of max life (scaled by 1 + potionEffect). */
export const POTION_HEAL_FRACTION = 0.4;
/** Share of the heal applied instantly; the rest is healed over POTION_HOT_SECONDS. */
export const POTION_INSTANT_SHARE = 0.5;
export const POTION_HOT_SECONDS = 1.2;
/** The over-time part is applied in this many equal ticks (keeps heal fx to a readable rate). */
export const POTION_HOT_TICKS = 6;
export const POTION_DRINK_SECONDS = 0.35;
export const POTION_DRINK_MOVE_MULT = 0.6;
/** Fraction of a flask charge refilled per kill. */
export const POTION_REFILL_HUSK = 0.12;
export const POTION_REFILL_DEFAULT = 0.25;
export const POTION_REFILL_ELITE = 1;
