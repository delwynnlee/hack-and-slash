/**
 * Dynamic virtual joystick math (pure, DOM-free, unit-tested in tests/input-joystick.test.ts).
 *
 * Model
 *  - The logical neutral point (`origin`) is where the thumb lands, so touching never moves the
 *    character by itself. The VISUAL base is the origin clamped into `bounds` (keeps the ring clear of
 *    screen edges, rounded corners and the Dynamic Island); the knob is drawn at base + offset.
 *  - Deflection = |finger − origin| / radius, passed through a dead zone and a smooth S-shaped response
 *    curve that saturates slightly before the rim (fine control near zero, effortless full speed).
 *  - Follow: when the finger travels beyond the radius, the origin is dragged along so reversing
 *    direction responds immediately instead of first crossing a long dead stretch.
 *
 * All coordinates are screen points (+y down). Output direction is a screen-space unit vector; the
 * input manager converts it to world space through CameraView.screenDirToWorld.
 */
import type { Rect } from '../types';

export interface JoystickConfig {
  /** Knob travel radius (points) at full deflection. */
  radius: number;
  /** 0..1 fraction of the radius with no output. */
  deadZone: number;
  /** 0..1 fraction of the radius where the output reaches 1. */
  saturation: number;
  /** Drag the origin along when the finger leaves the travel radius. */
  follow: boolean;
}

export interface JoystickState {
  active: boolean;
  /** Logical neutral point. */
  originX: number;
  originY: number;
  /** Visual base centre (origin clamped into the bounds). */
  baseX: number;
  baseY: number;
  /** Visual knob offset from the base centre (length ≤ radius). */
  knobDX: number;
  knobDY: number;
  /** Screen-space unit direction of the deflection (0,0 when idle). */
  dirX: number;
  dirY: number;
  /** Curved output magnitude 0..1. */
  mag: number;
}

export function createJoystick(): JoystickState {
  return { active: false, originX: 0, originY: 0, baseX: 0, baseY: 0, knobDX: 0, knobDY: 0, dirX: 0, dirY: 0, mag: 0 };
}

/**
 * Map a raw deflection (0..1 of the radius) to an output magnitude 0..1.
 * Zero inside the dead zone, 1 from `saturation`, and an S-curve in between: half linear, half
 * smoothstep, so the slope is 0.5 at both ends (no sudden jump past the dead zone, no twitchy top end).
 */
export function responseCurve(m: number, deadZone: number, saturation: number): number {
  if (!(m > deadZone)) return 0;
  const span = saturation - deadZone;
  if (span <= 0 || m >= saturation) return 1;
  const t = (m - deadZone) / span;
  return 0.5 * t + 0.5 * t * t * (3 - 2 * t);
}

/** Clamp a point into a rectangle (a degenerate rectangle collapses to its centre). */
export function clampInto(x: number, y: number, r: Rect, out: { x: number; y: number }): { x: number; y: number } {
  out.x = r.x1 < r.x0 ? (r.x0 + r.x1) * 0.5 : x < r.x0 ? r.x0 : x > r.x1 ? r.x1 : x;
  out.y = r.y1 < r.y0 ? (r.y0 + r.y1) * 0.5 : y < r.y0 ? r.y0 : y > r.y1 ? r.y1 : y;
  return out;
}

const scratch = { x: 0, y: 0 };

function updateOutputs(s: JoystickState, fx: number, fy: number, bounds: Rect, cfg: JoystickConfig): void {
  let dx = fx - s.originX;
  let dy = fy - s.originY;
  let d = Math.hypot(dx, dy);
  if (cfg.follow && d > cfg.radius) {
    const excess = d - cfg.radius;
    s.originX += (dx / d) * excess;
    s.originY += (dy / d) * excess;
    dx = fx - s.originX;
    dy = fy - s.originY;
    d = cfg.radius;
  }
  clampInto(s.originX, s.originY, bounds, scratch);
  s.baseX = scratch.x;
  s.baseY = scratch.y;
  if (d < 1e-6) {
    s.dirX = 0; s.dirY = 0; s.mag = 0; s.knobDX = 0; s.knobDY = 0;
    return;
  }
  const k = d > cfg.radius ? cfg.radius / d : 1;
  s.knobDX = dx * k;
  s.knobDY = dy * k;
  s.mag = responseCurve(Math.min(1, d / cfg.radius), cfg.deadZone, cfg.saturation);
  if (s.mag > 0) { s.dirX = dx / d; s.dirY = dy / d; } else { s.dirX = 0; s.dirY = 0; }
}

/** Thumb landed at (x, y): the neutral point is the landing point; the visual base is clamped. */
export function joystickBegin(s: JoystickState, x: number, y: number, bounds: Rect, cfg: JoystickConfig): void {
  s.active = true;
  s.originX = x;
  s.originY = y;
  updateOutputs(s, x, y, bounds, cfg);
}

export function joystickMove(s: JoystickState, x: number, y: number, bounds: Rect, cfg: JoystickConfig): void {
  if (!s.active) return;
  updateOutputs(s, x, y, bounds, cfg);
}

export function joystickEnd(s: JoystickState): void {
  s.active = false;
  s.dirX = 0; s.dirY = 0; s.mag = 0; s.knobDX = 0; s.knobDY = 0;
}

/**
 * Radial dead zone + response curve for an analogue stick already in -1..1 (gamepads).
 * Writes the curved vector into `out` (length 0..1, same direction as the input) and returns its length.
 */
export function stickVector(x: number, y: number, deadZone: number, saturation: number, out: { x: number; y: number }): number {
  const m = Math.hypot(x, y);
  const mag = responseCurve(Math.min(1, m), deadZone, saturation);
  if (mag <= 0) { out.x = 0; out.y = 0; return 0; }
  out.x = (x / m) * mag;
  out.y = (y / m) * mag;
  return mag;
}
