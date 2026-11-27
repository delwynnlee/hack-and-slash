/**
 * Isometric follow camera (pure math, no PixiJS — unit-tested in tests/render-camera.test.ts).
 *
 * - Frames ~TILES_ACROSS tile diamonds across the long screen axis (close enough that the Revenant
 *   reads at phone size; a foe 8–9 u away stays on screen thanks to the focus lead below).
 * - Follows a target with a critically damped spring, a small lead toward movement, and a slower
 *   bias toward a focus point (the current target), so the fight sits in frame.
 * - The followed point is drawn at (0.5, anchorY) of the viewport (the player stands a little above
 *   centre, clear of the bottom thumb zones).
 * - Optional map bounds: the camera keeps off-map void within a small margin, but never at the cost
 *   of pushing the followed point out of its safe rectangle (clear of the joystick, the button
 *   cluster and the top HUD band).
 * - Trauma-based shake (offset ∝ trauma^1.5) scaled by the user's screen-shake setting.
 * - Implements CameraView exactly consistent with the projection used to draw the scene,
 *   including the current shake offset, so a tap lands on the world point drawn under the finger.
 */
import type { CameraView, ScreenPoint } from '../app/contracts';
import type { Vec2 } from '../core/math';
import { ISO_X, ISO_Y, ISO_Z, TILES_ACROSS, ZOOM_MAX, ZOOM_MIN } from './constants';

/** Length of the projected world x axis at zoom 1: |(32, 16)|. */
const ISO_AXIS_LEN = Math.hypot(ISO_X, ISO_Y);
const SHAKE_MAX_POINTS = 18;
/** Seconds to cover ~63 % of the distance to the follow target. */
const FOLLOW_SMOOTH_TIME = 0.17;
/** Seconds of movement the camera leads by, and the max lead distance (world units). */
const LEAD_TIME = 0.2;
const LEAD_MAX = 1.3;
const SNAP_DISTANCE = 10;
/** Share of the distance to the focus point the camera leans toward, and the max lean (world units). */
const FOCUS_SHARE = 0.4;
const FOCUS_MAX = 3;
/** Focus points further than this are ignored (world units). */
const FOCUS_RANGE = 12;

/** World-space AABB of the map plus how far (world units) the view may overhang it. */
export interface CameraBounds { x0: number; y0: number; x1: number; y1: number; margin: number }

/**
 * Viewport-relative rectangle the followed point must stay inside (fractions of width/height).
 * Defaults keep the Revenant's feet clear of the joystick (bottom-left), the button cluster
 * (bottom-right) and the top HUD band on an 852 × 393 pt landscape phone (feet no higher than 42 %
 * of the height, so the ~55 pt figure's head stays below the wave counter and target frame).
 */
export interface SafeRect { x0: number; y0: number; x1: number; y1: number }
export const DEFAULT_SAFE_RECT: Readonly<SafeRect> = { x0: 0.33, y0: 0.42, x1: 0.64, y1: 0.6 };

function clampRange(v: number, lo: number, hi: number): number {
  if (lo > hi) return (lo + hi) * 0.5;
  return v < lo ? lo : v > hi ? hi : v;
}

/** Displacements faster than this (units/s) are teleports / spawns, not motion: no lead. */
const LEAD_TELEPORT_SPEED = 40;

/**
 * The velocity the camera should lead along: the entity's ACTUAL motion over the last sim step
 * ((pos − prevPos) / step), not its intended locomotion velocity. A Revenant holding the stick while
 * swinging (moveMult 0.25), drinking, staggered or pushing into a wall barely moves, and the camera
 * must not drift up to a unit ahead of it.
 */
export function motionVelocity(prev: Vec2, pos: Vec2, step: number, out: Vec2): Vec2 {
  const vx = (pos.x - prev.x) / step, vy = (pos.y - prev.y) / step;
  if (!(step > 0) || !Number.isFinite(vx) || !Number.isFinite(vy) || Math.hypot(vx, vy) > LEAD_TELEPORT_SPEED) {
    out.x = 0; out.y = 0;
  } else {
    out.x = vx; out.y = vy;
  }
  return out;
}

/** Zoom that makes `tiles` 64-point diamonds span the longer viewport axis. */
export function fitZoom(viewW: number, viewH: number, tiles = TILES_ACROSS): number {
  const longAxis = Math.max(viewW, viewH);
  const z = longAxis / (tiles * ISO_X * 2);
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/**
 * Critically damped spring step (Game Programming Gems 4, "Critically Damped Ease-In/Out Smoothing").
 * Returns the new position; `state.v` is updated in place.
 */
export function smoothDamp(current: number, target: number, state: { v: number }, smoothTime: number, dt: number): number {
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (state.v + omega * change) * dt;
  state.v = (state.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

export class Camera implements CameraView {
  /** World-space point at the centre of the view (ground plane). */
  x = 0;
  y = 0;
  zoom = 1;
  viewW = 1;
  viewH = 1;
  /** Current shake offset in screen points (already scaled by the user setting). */
  shakeX = 0;
  shakeY = 0;
  /** 0..1 shake energy. */
  trauma = 0;
  private traumaDecay = 2.2;
  private shakeClock = 0;
  private velX = { v: 0 };
  private velY = { v: 0 };
  private leadX = 0;
  private leadY = 0;
  private focusX = 0;
  private focusY = 0;
  private hasTarget = false;
  /** Vertical viewport fraction where the camera point (x, y) is drawn (0.5 = centre). */
  anchorY = 0.5;
  bounds: CameraBounds | null = null;
  safe: SafeRect = { ...DEFAULT_SAFE_RECT };
  private readonly tmp = { x: 0, y: 0 };

  setViewport(w: number, h: number): void {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    this.zoom = fitZoom(this.viewW, this.viewH);
  }

  /** Map bounds for void clamping (null = unbounded). */
  setBounds(b: CameraBounds | null): void { this.bounds = b ? { ...b } : null; }

  /** Jump to a point immediately (map load, respawn, teleport). */
  snapTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.velX.v = 0;
    this.velY.v = 0;
    this.leadX = 0;
    this.leadY = 0;
    this.focusX = 0;
    this.focusY = 0;
    this.hasTarget = true;
  }

  /** Snap so that (x, y) is framed as follow() would frame a standing player there (bounds applied). */
  snapFraming(x: number, y: number): void {
    this.snapTo(x, y);
    this.frame(x, y, x, y, this.tmp);
    this.x = this.tmp.x;
    this.y = this.tmp.y;
  }

  /**
   * Advance the follow spring toward (tx, ty) with a lead along the target's velocity (vx, vy units/s)
   * and, when given, a bias toward a focus point (fx, fy) such as the current combat target.
   * `dt` is real seconds since the last rendered frame.
   */
  follow(tx: number, ty: number, vx: number, vy: number, dt: number, fx?: number, fy?: number): void {
    let lx = vx * LEAD_TIME, ly = vy * LEAD_TIME;
    const ll = Math.hypot(lx, ly);
    if (ll > LEAD_MAX) { lx *= LEAD_MAX / ll; ly *= LEAD_MAX / ll; }
    let bx = 0, by = 0;
    if (fx !== undefined && fy !== undefined) {
      const dx = fx - tx, dy = fy - ty;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6 && d < FOCUS_RANGE) {
        const lean = Math.min(FOCUS_MAX, d * FOCUS_SHARE);
        bx = (dx / d) * lean; by = (dy / d) * lean;
      }
    }
    const k = 1 - Math.exp(-3.5 * dt);
    const kf = 1 - Math.exp(-2.2 * dt);
    this.leadX += (lx - this.leadX) * k;
    this.leadY += (ly - this.leadY) * k;
    this.focusX += (bx - this.focusX) * kf;
    this.focusY += (by - this.focusY) * kf;
    const goal = this.frame(tx, ty, tx + this.leadX + this.focusX, ty + this.leadY + this.focusY, this.tmp);
    if (!this.hasTarget || Math.hypot(goal.x - this.x, goal.y - this.y) > SNAP_DISTANCE) {
      const lead = [this.leadX, this.leadY, this.focusX, this.focusY] as const;
      this.snapTo(goal.x, goal.y);
      [this.leadX, this.leadY, this.focusX, this.focusY] = lead;
      return;
    }
    this.x = smoothDamp(this.x, goal.x, this.velX, FOLLOW_SMOOTH_TIME, dt);
    this.y = smoothDamp(this.y, goal.y, this.velY, FOLLOW_SMOOTH_TIME, dt);
    // The spring may lag behind a fast move; the followed point never leaves the safe rectangle.
    this.keepInSafe(tx, ty, this.x, this.y, this.tmp);
    this.x = this.tmp.x;
    this.y = this.tmp.y;
  }

  /**
   * Camera point for following (px, py) when the unconstrained wish is (wx, wy): clamped to the map
   * bounds (void ≤ margin), then corrected so (px, py) stays inside the safe rectangle.
   */
  frame(px: number, py: number, wx: number, wy: number, out: { x: number; y: number }): { x: number; y: number } {
    let cx = wx, cy = wy;
    const b = this.bounds;
    if (b) {
      // Screen-corner offsets from the anchor, in iso points, mapped onto the world axes: the view
      // rectangle covers [cx + ex0, cx + ex1] × [cy + ey0, cy + ey1] in world units.
      const z = this.zoom;
      const L = this.viewW * 0.5 / z / ISO_X, R = L;
      const T = this.viewH * this.anchorY / z / ISO_Y, B = this.viewH * (1 - this.anchorY) / z / ISO_Y;
      const ex0 = (-L - T) * 0.5, ex1 = (R + B) * 0.5;
      const ey0 = (-T - R) * 0.5, ey1 = (B + L) * 0.5;
      cx = clampRange(cx, b.x0 - b.margin - ex0, b.x1 + b.margin - ex1);
      cy = clampRange(cy, b.y0 - b.margin - ey0, b.y1 + b.margin - ey1);
    }
    return this.keepInSafe(px, py, cx, cy, out);
  }

  /** Shift camera point (cx, cy) the least amount (in screen space) so (px, py) lies in the safe rect. */
  private keepInSafe(px: number, py: number, cx: number, cy: number, out: { x: number; y: number }): { x: number; y: number } {
    const z = this.zoom, s = this.safe;
    // Screen position of p relative to the anchor point, in iso points.
    const ax = 0.5 * this.viewW, ay = this.anchorY * this.viewH;
    let dx = ((px - py) - (cx - cy)) * ISO_X;
    let dy = ((px + py) - (cx + cy)) * ISO_Y;
    const minX = (s.x0 * this.viewW - ax) / z, maxX = (s.x1 * this.viewW - ax) / z;
    const minY = (s.y0 * this.viewH - ay) / z, maxY = (s.y1 * this.viewH - ay) / z;
    const ndx = Math.min(maxX, Math.max(minX, dx)), ndy = Math.min(maxY, Math.max(minY, dy));
    if (ndx === dx && ndy === dy) { out.x = cx; out.y = cy; return out; }
    // Move the camera by the iso shift (dx − ndx, dy − ndy) expressed in world units.
    const sx = (dx - ndx) / ISO_X, sy = (dy - ndy) / ISO_Y;
    dx = (sx + sy) * 0.5; dy = (sy - sx) * 0.5;
    out.x = cx + dx; out.y = cy + dy;
    return out;
  }

  /** Add shake energy. `intensity` 0..1 (spec: slam 0.35, leap 0.5), `duration` seconds to settle. */
  addTrauma(intensity: number, duration: number): void {
    if (intensity <= 0) return;
    const next = Math.min(1, Math.max(this.trauma, intensity) + intensity * 0.2);
    if (next >= this.trauma) this.traumaDecay = 1 / Math.max(0.18, duration) * Math.max(0.6, next);
    this.trauma = next;
  }

  /** Advance shake; `scale` is settings.screenShake (0..1). */
  updateShake(dt: number, scale: number): void {
    this.shakeClock += dt;
    if (this.trauma > 0) this.trauma = Math.max(0, this.trauma - this.traumaDecay * dt);
    const amp = SHAKE_MAX_POINTS * Math.pow(this.trauma, 1.5) * Math.max(0, Math.min(1, scale));
    if (amp < 0.01) { this.shakeX = 0; this.shakeY = 0; return; }
    const t = this.shakeClock;
    this.shakeX = amp * (Math.sin(t * 41.3) * 0.55 + Math.sin(t * 27.1 + 1.3) * 0.3 + Math.sin(t * 63.7 + 2.1) * 0.15);
    this.shakeY = amp * (Math.sin(t * 37.9 + 0.7) * 0.55 + Math.sin(t * 23.3 + 2.9) * 0.3 + Math.sin(t * 71.1 + 0.4) * 0.15);
  }

  /** Screen-space translation applied to the iso plane (iso point → screen = iso · zoom + offset). */
  get offsetX(): number { return this.viewW * 0.5 + this.shakeX - (this.x - this.y) * ISO_X * this.zoom; }
  get offsetY(): number { return this.viewH * this.anchorY + this.shakeY - (this.x + this.y) * ISO_Y * this.zoom; }

  /** Allocation-free projection into `out`. */
  project(x: number, y: number, z: number, out: ScreenPoint): ScreenPoint {
    out.x = (x - y) * ISO_X * this.zoom + this.offsetX;
    out.y = ((x + y) * ISO_Y - z * ISO_Z) * this.zoom + this.offsetY;
    return out;
  }

  worldToScreen(p: Vec2, z = 0): ScreenPoint {
    return this.project(p.x, p.y, z, { x: 0, y: 0 });
  }

  screenToWorld(p: ScreenPoint): Vec2 {
    const ix = (p.x - this.offsetX) / this.zoom;
    const iy = (p.y - this.offsetY) / this.zoom;
    const a = ix / ISO_X, b = iy / ISO_Y;
    return { x: (a + b) * 0.5, y: (b - a) * 0.5 };
  }

  screenDirToWorld(d: ScreenPoint): Vec2 {
    const a = d.x / ISO_X, b = d.y / ISO_Y;
    const wx = (a + b) * 0.5, wy = (b - a) * 0.5;
    const l = Math.hypot(wx, wy);
    return l > 1e-9 ? { x: wx / l, y: wy / l } : { x: 0, y: 0 };
  }

  /**
   * World units per screen point measured along the projected world x axis (the iso axis of length
   * |(32, 16)| · zoom points per unit). Screen-horizontal distances cover fewer units per point
   * (1 / (45.25 · zoom)), screen-vertical more (1 / (22.6 · zoom)); use screenToWorld for exact spans.
   */
  unitsPerPoint(): number {
    return 1 / (ISO_AXIS_LEN * this.zoom);
  }

  /** World-space AABB of the visible ground plane, expanded by `margin` units (for culling). */
  visibleWorldBounds(margin: number, out: { x0: number; y0: number; x1: number; y1: number }): void {
    // The view rectangle maps to a diamond in world space; bound its four corners.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      const sx = i & 1 ? this.viewW : 0;
      const sy = i & 2 ? this.viewH : 0;
      const ix = (sx - this.offsetX) / this.zoom, iy = (sy - this.offsetY) / this.zoom;
      const a = ix / ISO_X, b = iy / ISO_Y;
      const wx = (a + b) * 0.5, wy = (b - a) * 0.5;
      if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
      if (wy < y0) y0 = wy; if (wy > y1) y1 = wy;
    }
    out.x0 = x0 - margin; out.y0 = y0 - margin; out.x1 = x1 + margin; out.y1 = y1 + margin;
  }
}
