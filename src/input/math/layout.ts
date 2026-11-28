/**
 * Touch-control layout (pure, unit-tested in tests/input-layout.test.ts).
 *
 * Landscape, right-handed reference (logical points, controlScale 1, iPhone 852 × 393):
 *  - left JOY_ZONE_FRACTION of the screen spawns the dynamic joystick; a faint ghost rests bottom-left;
 *  - attack (84 pt) bottom-right; abilities 1-3 (62 pt) on an arc around it (left → up);
 *  - dodge (58 pt) on an outer arc between the left ability and the diagonal one;
 *  - potion (50 pt) isolated above the cluster near the edge: reachable, hard to brush by accident;
 *  - pause (≥ 44 pt hit target) in the top corner on the button side;
 *  - bag (M2, SPEC §7.3): the size of pause, PAUSE_MARGIN beside it on the inner side. Always computed;
 *    shown and hit-testable only while the shell's ControlsView.bag is non-null (hidden in the lab), so
 *    hit-testing callers pass an `include` filter (TouchController) and the lab stays unchanged.
 * Everything honours the safe-area insets (Dynamic Island, rounded corners, home indicator).
 * Left-handed = the right-handed layout computed with mirrored insets, then mirrored horizontally.
 * Controls shrink automatically on short or narrow viewports so nothing overlaps.
 */
import {
  ABILITY_ARC_DEG, ABILITY_HIT_MULT, ABILITY_RADIUS, ARC_GAP, ATTACK_HIT_MULT, ATTACK_RADIUS, CLUSTER_MARGIN,
  DODGE_ARC_DEG, DODGE_GAP, DODGE_HIT_MULT, DODGE_RADIUS, JOY_EDGE_OVERLAP, JOY_KNOB_RADIUS, JOY_RADIUS,
  JOY_ZONE_FRACTION, PAUSE_HIT_MULT, PAUSE_MARGIN, PAUSE_MIN_HIT_RADIUS, PAUSE_RADIUS, POTION_ARC_DEG, POTION_GAP,
  POTION_HIT_MULT, POTION_RADIUS,
} from '../constants';
import type { ControlId, Insets, Rect } from '../types';

/** A round control: centre, visual radius and (larger) hit radius, in points. */
export interface CircleControl { x: number; y: number; r: number; hit: number }

export interface JoystickLayout {
  /** Touches starting inside this rectangle (and not on a control) spawn the joystick. */
  zone: Rect;
  /** Knob travel radius (points). */
  radius: number;
  knobRadius: number;
  /** Resting ghost position. */
  ghostX: number;
  ghostY: number;
  /** The visual base centre is clamped into this rectangle. */
  baseBounds: Rect;
}

export interface ControlLayout {
  width: number;
  height: number;
  /** Effective scale (user controlScale × automatic fit). */
  scale: number;
  leftHanded: boolean;
  safe: Insets;
  attack: CircleControl;
  abilities: [CircleControl, CircleControl, CircleControl];
  dodge: CircleControl;
  potion: CircleControl;
  pause: CircleControl;
  /** M2 bag control (SPEC §2.4): same size as pause, beside it on the inner side; mirrored when left-handed. */
  bag: CircleControl;
  joystick: JoystickLayout;
}

export interface LayoutInput {
  width: number;
  height: number;
  safe: Insets;
  /** Settings.controlScale (clamped to 0.8..1.3). */
  controlScale: number;
  leftHanded: boolean;
}

const DEG = Math.PI / 180;
const MIN_FIT_SCALE = 0.55;

/** Distances from the attack centre to the arc / dodge / potion centres at scale 1. */
const ARC_DIST = ATTACK_RADIUS + ARC_GAP + ABILITY_RADIUS;
const DODGE_DIST = ARC_DIST + ABILITY_RADIUS + DODGE_GAP + DODGE_RADIUS;
const POTION_DIST = ARC_DIST + ABILITY_RADIUS + POTION_GAP + POTION_RADIUS;

/** The pause button is a utility control: it shrinks with the layout but never grows past its base size. */
const pauseScale = (s: number): number => Math.min(1, s);
const pauseHitRadius = (s: number): number => Math.max(PAUSE_MIN_HIT_RADIUS, PAUSE_RADIUS * pauseScale(s) * PAUSE_HIT_MULT);

/** Vertical room the right cluster + pause need at scale s (from the bottom to the top safe edge). */
function neededHeight(s: number): number {
  const potionRise = -Math.sin(POTION_ARC_DEG * DEG) * POTION_DIST;
  const cluster = CLUSTER_MARGIN + s * (ATTACK_RADIUS + potionRise + POTION_RADIUS * POTION_HIT_MULT);
  return cluster + PAUSE_MARGIN + 2 * pauseHitRadius(s) + 4;
}

/** Horizontal room the right cluster needs at scale s (from the near safe edge, hit areas included). */
function neededWidth(s: number): number {
  const dodgeReach = -Math.cos(DODGE_ARC_DEG * DEG) * DODGE_DIST + DODGE_RADIUS * DODGE_HIT_MULT;
  const arcReach = -Math.cos(ABILITY_ARC_DEG[0] * DEG) * ARC_DIST + ABILITY_RADIUS * ABILITY_HIT_MULT;
  return CLUSTER_MARGIN + s * (ATTACK_RADIUS + Math.max(dodgeReach, arcReach)) + 8;
}

/** Largest scale ≤ the user's scale at which the controls fit the viewport without overlapping. */
export function fitScale(input: LayoutInput): number {
  const user = Math.min(1.3, Math.max(0.8, Number.isFinite(input.controlScale) ? input.controlScale : 1));
  const availH = input.height - input.safe.top - input.safe.bottom;
  const near = input.leftHanded ? input.safe.left : input.safe.right;
  const availW = input.width * (1 - JOY_ZONE_FRACTION) - near;
  let s = user;
  for (let i = 0; i < 40 && s > MIN_FIT_SCALE && (neededHeight(s) > availH || neededWidth(s) > availW); i++) s *= 0.97;
  return Math.max(MIN_FIT_SCALE, s);
}

function circle(x: number, y: number, r: number, hit: number): CircleControl { return { x, y, r, hit }; }

function polar(cx: number, cy: number, deg: number, dist: number, r: number, hit: number): CircleControl {
  return circle(cx + Math.cos(deg * DEG) * dist, cy + Math.sin(deg * DEG) * dist, r, hit);
}

/** Keep a control's visual circle inside the safe rectangle. */
function clampToSafe(c: CircleControl, width: number, height: number, safe: Insets): void {
  const x0 = safe.left + c.r, x1 = width - safe.right - c.r;
  const y0 = safe.top + c.r, y1 = height - safe.bottom - c.r;
  if (x1 >= x0) c.x = Math.min(x1, Math.max(x0, c.x));
  if (y1 >= y0) c.y = Math.min(y1, Math.max(y0, c.y));
}

/** Right-handed layout (joystick left, buttons right). */
function computeRightHanded(width: number, height: number, safe: Insets, s: number): ControlLayout {
  const xr = width - safe.right;
  const yb = height - safe.bottom;
  const aR = ATTACK_RADIUS * s;
  const attack = circle(xr - CLUSTER_MARGIN - aR, yb - CLUSTER_MARGIN - aR, aR, aR * ATTACK_HIT_MULT);
  const abR = ABILITY_RADIUS * s, abHit = abR * ABILITY_HIT_MULT;
  const abilities: [CircleControl, CircleControl, CircleControl] = [
    polar(attack.x, attack.y, ABILITY_ARC_DEG[0], ARC_DIST * s, abR, abHit),
    polar(attack.x, attack.y, ABILITY_ARC_DEG[1], ARC_DIST * s, abR, abHit),
    polar(attack.x, attack.y, ABILITY_ARC_DEG[2], ARC_DIST * s, abR, abHit),
  ];
  const dR = DODGE_RADIUS * s;
  const dodge = polar(attack.x, attack.y, DODGE_ARC_DEG, DODGE_DIST * s, dR, dR * DODGE_HIT_MULT);
  const pR = POTION_RADIUS * s;
  const potion = polar(attack.x, attack.y, POTION_ARC_DEG, POTION_DIST * s, pR, pR * POTION_HIT_MULT);
  const pauseHit = pauseHitRadius(s);
  const pause = circle(xr - PAUSE_MARGIN - pauseHit, safe.top + PAUSE_MARGIN + pauseHit, PAUSE_RADIUS * pauseScale(s), pauseHit);
  for (const c of [attack, ...abilities, dodge, potion, pause]) clampToSafe(c, width, height, safe);
  // Bag: the same circle as pause, PAUSE_MARGIN from pause's hit circle towards the screen centre.
  const bag = circle(pause.x - pause.hit - PAUSE_MARGIN - pause.hit, pause.y, pause.r, pause.hit);
  clampToSafe(bag, width, height, safe);

  const jR = JOY_RADIUS * s;
  const inner = jR * (1 - JOY_EDGE_OVERLAP);
  const zoneX1 = width * JOY_ZONE_FRACTION;
  const joystick: JoystickLayout = {
    zone: { x0: 0, y0: 0, x1: zoneX1, y1: height },
    radius: jR,
    knobRadius: JOY_KNOB_RADIUS * s,
    ghostX: Math.min(zoneX1, safe.left + jR + 30 * s),
    ghostY: Math.max(safe.top + jR, yb - jR - 24 * s),
    baseBounds: { x0: safe.left + inner, y0: safe.top + inner, x1: zoneX1, y1: yb - inner },
  };
  return { width, height, scale: s, leftHanded: false, safe: { ...safe }, attack, abilities, dodge, potion, pause, bag, joystick };
}

const mirrorCircle = (c: CircleControl, w: number): CircleControl => circle(w - c.x, c.y, c.r, c.hit);
const mirrorRect = (r: Rect, w: number): Rect => ({ x0: w - r.x1, y0: r.y0, x1: w - r.x0, y1: r.y1 });

/** Mirror a layout horizontally (x → width − x); insets swap sides. Mirroring twice is the identity. */
export function mirrorLayout(l: ControlLayout): ControlLayout {
  const w = l.width;
  return {
    width: l.width,
    height: l.height,
    scale: l.scale,
    leftHanded: !l.leftHanded,
    safe: { top: l.safe.top, bottom: l.safe.bottom, left: l.safe.right, right: l.safe.left },
    attack: mirrorCircle(l.attack, w),
    abilities: [mirrorCircle(l.abilities[0], w), mirrorCircle(l.abilities[1], w), mirrorCircle(l.abilities[2], w)],
    dodge: mirrorCircle(l.dodge, w),
    potion: mirrorCircle(l.potion, w),
    pause: mirrorCircle(l.pause, w),
    bag: mirrorCircle(l.bag, w),
    joystick: {
      zone: mirrorRect(l.joystick.zone, w),
      radius: l.joystick.radius,
      knobRadius: l.joystick.knobRadius,
      ghostX: w - l.joystick.ghostX,
      ghostY: l.joystick.ghostY,
      baseBounds: mirrorRect(l.joystick.baseBounds, w),
    },
  };
}

/** Compute the full layout for a viewport, honouring handedness, scale and safe-area insets. */
export function computeLayout(input: LayoutInput): ControlLayout {
  const width = Math.max(1, input.width);
  const height = Math.max(1, input.height);
  const s = fitScale(input);
  if (!input.leftHanded) return computeRightHanded(width, height, input.safe, s);
  const swapped: Insets = { top: input.safe.top, bottom: input.safe.bottom, left: input.safe.right, right: input.safe.left };
  return mirrorLayout(computeRightHanded(width, height, swapped, s));
}

/** Control ids in hit-test order ('bag' last: M2). */
export const CONTROL_IDS: readonly ControlId[] = ['pause', 'attack', 'ability0', 'ability1', 'ability2', 'dodge', 'potion', 'bag'];

export function controlCircle(l: ControlLayout, id: ControlId): CircleControl {
  switch (id) {
    case 'attack': return l.attack;
    case 'ability0': return l.abilities[0];
    case 'ability1': return l.abilities[1];
    case 'ability2': return l.abilities[2];
    case 'dodge': return l.dodge;
    case 'potion': return l.potion;
    case 'pause': return l.pause;
    case 'bag': return l.bag;
  }
}

/** Hit-test filter that includes every control. */
export const ALL_CONTROLS = (_id: ControlId): boolean => true;
/** Hit-test filter of the M1 controls (the bag is hidden): the default of TouchController while ControlsView.bag is null. */
export const WITHOUT_BAG = (id: ControlId): boolean => id !== 'bag';

/**
 * The control under (x, y), or null. Where generous hit areas overlap, the control whose centre is
 * relatively closest (distance / hit radius) wins, so adjacent buttons split the gap fairly.
 * `include` skips controls that are not shown (M2: the bag while hidden; default: every control).
 */
export function hitTestControl(l: ControlLayout, x: number, y: number, include: (id: ControlId) => boolean = ALL_CONTROLS): ControlId | null {
  let best: ControlId | null = null;
  let bestQ = 1;
  for (const id of CONTROL_IDS) {
    if (!include(id)) continue;
    const c = controlCircle(l, id);
    const q = Math.hypot(x - c.x, y - c.y) / c.hit;
    if (q <= bestQ) { bestQ = q; best = id; }
  }
  return best;
}

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
}
