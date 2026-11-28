/**
 * Public types of the input layer (touch, keyboard + mouse, gamepad).
 *
 * The renderer declares a structurally identical `AimPreview`; keep the two in sync field for field.
 */
import type { Vec2 } from '../core/math';

/** Ground-decal shape drawn while the player drags an aimable ability. */
export type AimShape = 'line' | 'circle' | 'cone';

/**
 * Aim preview for an ability drag, in WORLD space.
 *  - `origin`: the player's world position (anchor) when the preview was produced.
 *  - `dir`: unit world direction of the aim.
 *  - `length`: distance along `dir` — line length, distance to the circle centre, or cone reach.
 *  - `radius`: lateral size in world units — line half-width, circle radius, or cone half-width at its reach.
 *  - `valid`: false while the finger is inside the cancel zone (releasing there cancels the cast).
 *
 * The object passed to `onAimPreview` is reused by the input layer; copy it if it must outlive the call
 * that delivered it (reading its fields every frame is fine — it is updated in place while dragging).
 */
export interface AimPreview {
  shape: AimShape;
  origin: Vec2;
  dir: Vec2;
  length: number;
  radius: number;
  valid: boolean;
}

/**
 * Kinds reported through `InputManager.onButton` (for click haptics / UI sounds). M2 (SPEC §2.4):
 * 'bag' = the bag control's press; 'loot' = a touch-down on a VEILED item's label (the reveal haptic fires
 * synchronously inside that pointerdown, SPEC §7.7).
 */
export type ButtonKind = 'attack' | 'ability' | 'dodge' | 'potion' | 'pause' | 'bag' | 'loot';

/** The device family the player used last; touch controls are shown only for 'touch'. */
export type InputScheme = 'touch' | 'kbm' | 'gamepad';

/** Aim mode of an ability slot (mirrors ControlSlotView.aim / AbilityDef.aim). */
export type AimKind = 'none' | 'direction' | 'location';

/** Safe-area insets in logical points. */
export interface Insets { top: number; right: number; bottom: number; left: number }

/** Axis-aligned rectangle in logical points. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Identifiers of the on-screen controls (hit-test results). 'bag' (M2) is hit-testable only while shown. */
export type ControlId = 'attack' | 'ability0' | 'ability1' | 'ability2' | 'dodge' | 'potion' | 'pause' | 'bag';

/** Ability slot index (0..2) of an ability control id, else -1. */
export function abilitySlotOf(id: ControlId | null): number {
  return id === 'ability0' ? 0 : id === 'ability1' ? 1 : id === 'ability2' ? 2 : -1;
}
