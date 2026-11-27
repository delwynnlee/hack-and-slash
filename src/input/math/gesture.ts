/**
 * Gesture classification for on-screen buttons (pure, unit-tested in tests/input-gesture.test.ts).
 *
 * Aimable ability buttons fire on RELEASE:
 *  - tap  : the finger never moved TAP_SLOP points from where it landed → auto-target (abilityAim null);
 *  - aim  : it moved, and is now outside the button's inner circle → manual aim along (finger − centre);
 *  - cancel: it moved, and is now back inside the inner circle → releasing does nothing.
 * Travel is the MAXIMUM distance from the landing point seen during the gesture, so a wobble that
 * returns home is still a drag.
 */
import { AIM_FULL_DRAG, CANCEL_RADIUS_FRAC, SELECT_TAP_MAX_MS, TAP_SLOP } from '../constants';
import type { AimKind } from '../types';

export type AbilityDragPhase = 'tap' | 'aim' | 'cancel';

/** Radius of a button's inner (cancel) circle from its visual radius. */
export function cancelRadiusFor(visualRadius: number): number {
  return visualRadius * CANCEL_RADIUS_FRAC;
}

/**
 * Classify an ability gesture.
 * @param maxTravel largest distance (points) from the landing point so far
 * @param dx finger x − button centre x (points)
 * @param dy finger y − button centre y (points)
 * @param cancelRadius radius of the inner cancel circle (points)
 */
export function classifyAbilityDrag(maxTravel: number, dx: number, dy: number, cancelRadius: number, slop: number = TAP_SLOP): AbilityDragPhase {
  if (maxTravel < slop) return 'tap';
  return dx * dx + dy * dy < cancelRadius * cancelRadius ? 'cancel' : 'aim';
}

/**
 * Magnitude of the aim vector sent to the sim for a manual drag (fraction of the ability's range).
 * Location abilities scale with drag length (full range at AIM_FULL_DRAG points); direction abilities
 * always use full range; non-aimed abilities have no aim.
 */
export function dragAimFraction(aim: AimKind, dragLength: number, fullDrag: number = AIM_FULL_DRAG): number {
  if (aim === 'direction') return 1;
  if (aim === 'location') return dragLength <= 0 ? 0 : Math.min(1, dragLength / fullDrag);
  return 0;
}

/** Fraction of range for a location ability aimed at a world distance (mouse / stick aim). */
export function distanceAimFraction(distance: number, range: number): number {
  if (!(range > 0) || !(distance > 0)) return 0;
  return Math.min(1, distance / range);
}

/** A short, still touch on empty ground (target selection). */
export function isSelectTap(maxTravel: number, durationMs: number, slop: number = TAP_SLOP, maxMs: number = SELECT_TAP_MAX_MS): boolean {
  return maxTravel < slop && durationMs <= maxMs;
}

/**
 * Integer key of the cooldown label (changes exactly when the visible text changes):
 * above 3 s → whole seconds rounded up ("7" … "4"); 3 s and under → tenths rounded up ("3.0" … "0.1");
 * ready → 0 (no label). Whole-second keys are stored as negatives so the two ranges never collide.
 * Rounding up means the label never reads "0.0" while the ability is still cooling down.
 */
export function cooldownLabelKey(secondsLeft: number): number {
  if (!(secondsLeft > 1e-6)) return 0;
  if (secondsLeft > 3 + 1e-6) return -Math.ceil(secondsLeft - 1e-6);
  return Math.max(1, Math.ceil(secondsLeft * 10 - 1e-6));
}

/** Text for a cooldown label key produced by cooldownLabelKey ('' when ready). */
export function cooldownLabelText(key: number): string {
  if (key === 0) return '';
  if (key < 0) return String(-key);
  return (key / 10).toFixed(1);
}
