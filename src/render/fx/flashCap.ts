/**
 * Additive flash cap around the player (pure; tests/render-fx-flashcap.test.ts).
 *
 * Creative direction D7: at Ascendant one swing can crit half a dozen foes at once, and their additive
 * glows stacked over the Revenant hid him for a moment. Flashes whose centre lies within
 * FLASH_GUARD_RADIUS of the player are (1) dimmed with proximity and (2) share a small rolling budget of
 * total opacity, so however many land in the same instant the figure stays readable. Flashes farther
 * away are untouched.
 */

/** World units around the player inside which additive flashes are capped. */
export const FLASH_GUARD_RADIUS = 1.5;
/** Opacity multiplier for a flash centred on the player (rises linearly to 1 at the guard radius). */
export const FLASH_NEAR_SCALE = 0.4;
/** Total near-player flash opacity allowed "at once" (the budget refills at FLASH_BUDGET_REFILL/s). */
export const FLASH_BUDGET = 0.7;
export const FLASH_BUDGET_REFILL = 5;

export interface FlashGuard {
  /** Player position (world units); `active` false when there is no living player. */
  x: number;
  y: number;
  active: boolean;
  /** Near-player opacity spent and not yet refilled. */
  used: number;
}

export function createFlashGuard(): FlashGuard {
  return { x: 0, y: 0, active: false, used: 0 };
}

/**
 * Opacity a flash may use at (x, y) given its wanted opacity; spends from the guard's budget.
 * Returns the wanted alpha unchanged outside the guard radius.
 */
export function capFlash(g: FlashGuard, x: number, y: number, alpha: number): number {
  if (!g.active || !(alpha > 0)) return alpha;
  const d = Math.hypot(x - g.x, y - g.y);
  if (d >= FLASH_GUARD_RADIUS) return alpha;
  const near = FLASH_NEAR_SCALE + (1 - FLASH_NEAR_SCALE) * (d / FLASH_GUARD_RADIUS);
  const want = alpha * near;
  const left = Math.max(0, FLASH_BUDGET - g.used);
  const a = Math.min(want, left);
  g.used += a;
  return a;
}

/**
 * Proximity dim alone (no budget): FLASH_NEAR_SCALE on the player rising to 1 at the guard radius.
 * Used for the thick additive shock fronts of Slam / Leap landings, which start as a bright disc
 * around their centre (a Leap lands on the Revenant's own feet) and are drawn above the bodies.
 */
export function nearPlayerScale(g: FlashGuard, x: number, y: number): number {
  if (!g.active) return 1;
  const d = Math.hypot(x - g.x, y - g.y);
  if (d >= FLASH_GUARD_RADIUS) return 1;
  return FLASH_NEAR_SCALE + (1 - FLASH_NEAR_SCALE) * (d / FLASH_GUARD_RADIUS);
}

/** Refill the budget over real time. */
export function refillFlashGuard(g: FlashGuard, dt: number): void {
  g.used = Math.max(0, g.used - FLASH_BUDGET_REFILL * Math.max(0, dt));
}
