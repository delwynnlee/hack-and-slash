/**
 * Ability aim preview contract (input layer → renderer). Kept in its own module so the input layer
 * can import the type without pulling in PixiJS.
 */
import type { Vec2 } from '../../core/math';

/** Ability aim preview drawn on the ground in cold bone-white. */
export interface AimPreview {
  shape: 'line' | 'circle' | 'cone';
  /** World-space origin (usually the player's position). */
  origin: Vec2;
  /** World-space unit direction. */
  dir: Vec2;
  /** line: corridor length · circle: distance from origin to the circle centre · cone: range. */
  length: number;
  /** line: half-width · circle: radius · cone: half-width at the far end (half-angle = atan(radius / length)). */
  radius: number;
  /** false = out of range / unusable (drawn muted red). */
  valid: boolean;
}
