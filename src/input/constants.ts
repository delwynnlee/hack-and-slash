/**
 * Tuning numbers for the input layer. Sizes are logical points (iOS points / CSS px) at controlScale 1
 * on the reference iPhone landscape viewport (852 × 393). Gesture thresholds are deliberately NOT scaled
 * by controlScale: they model finger jitter and thumb travel, which do not change with the art size.
 */

// ── Joystick ──
/** Knob travel radius (full deflection) in points. */
export const JOY_RADIUS = 60;
/** Visual radius of the knob in points. */
export const JOY_KNOB_RADIUS = 26;
/** Fraction of the travel radius that produces no movement. */
export const JOY_DEAD_ZONE = 0.12;
/** Fraction of the travel radius at which the output reaches 1 (easy full speed without hitting the rim). */
export const JOY_SATURATION = 0.92;
/** Share of the screen width (on the joystick side) that spawns the dynamic joystick. */
export const JOY_ZONE_FRACTION = 0.45;
/** Fraction of the ring that may overlap the safe-area margin when the base is clamped near an edge. */
export const JOY_EDGE_OVERLAP = 0.15;

// ── Buttons (visual radii; hit radii are a multiple, see layout.ts) ──
export const ATTACK_RADIUS = 42;
export const ABILITY_RADIUS = 31;
export const DODGE_RADIUS = 29;
export const POTION_RADIUS = 25;
export const PAUSE_RADIUS = 17;
/** Minimum pause hit-target radius (44 pt Apple HIG target). */
export const PAUSE_MIN_HIT_RADIUS = 22;

export const ATTACK_HIT_MULT = 1.3;
export const ABILITY_HIT_MULT = 1.25;
export const DODGE_HIT_MULT = 1.25;
/** Smaller (still ≥ 1.2×) so the potion is reachable but hard to hit by accident. */
export const POTION_HIT_MULT = 1.2;
export const PAUSE_HIT_MULT = 1.3;

/** Gap between the attack button and the ability arc. */
export const ARC_GAP = 14;
/** Screen angles (degrees, y down, 0 = right, 270 = up) of ability slots 0..2 around the attack button. */
export const ABILITY_ARC_DEG: readonly [number, number, number] = [172, 221, 270];
/** Dodge sits on an outer arc, between slot 0 and slot 1 but further out. */
export const DODGE_ARC_DEG = 196;
export const DODGE_GAP = 12;
/** Potion sits isolated above the cluster, near the screen edge. */
export const POTION_ARC_DEG = 280;
export const POTION_GAP = 14;
/** Margin between the cluster and the safe-area edge. */
export const CLUSTER_MARGIN = 18;
/** Margin of the pause button from the top safe-area corner. */
export const PAUSE_MARGIN = 8;
/** Reference viewport height the layout is designed for; shorter screens shrink the controls. */
export const REFERENCE_HEIGHT = 393;

// ── Gestures ──
/** Movement (points) under which a touch is a tap. */
export const TAP_SLOP = 12;
/** Drag length (points, from the button centre) that maps to full range for location abilities. */
export const AIM_FULL_DRAG = 90;
/** The cancel zone is the button's inner circle: this fraction of its visual radius. */
export const CANCEL_RADIUS_FRAC = 0.6;
/** Maximum duration of a target-selection tap (ms). */
export const SELECT_TAP_MAX_MS = 400;
/** A pause tap is accepted when released within this multiple of the pause hit radius. */
export const PAUSE_RELEASE_SLACK = 1.5;

// ── Gamepad ──
export const PAD_STICK_DEAD_ZONE = 0.18;
export const PAD_AIM_THRESHOLD = 0.35;
/** Stick magnitude that counts as "player is using the gamepad" (switches the scheme). */
export const PAD_ACTIVITY_THRESHOLD = 0.5;

// ── Presentation ──
/** Minimum interval between continuous (sweep / fill) DOM writes of the controls, in ms. */
export const CONTROLS_THROTTLE_MS = 33;

/**
 * M2 tap-through (SPEC §4.10): outside an encounter, a joystick touch that lifts within TAP_THROUGH_MS having
 * moved < TAP_THROUGH_MAX_PT is re-emitted as a select tap for loot hit-testing only (never targeting).
 */
export const TAP_THROUGH_MS = 200;
export const TAP_THROUGH_MAX_PT = 8;
