/**
 * Isometric follow camera (pure math, no PixiJS — unit-tested in tests/render-camera.test.ts).
 *
 * - Frames ~TILES_ACROSS tile diamonds across the long screen axis.
 * - Follows a target with a critically damped spring plus a small lead toward movement.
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
  private hasTarget = false;

  setViewport(w: number, h: number): void {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    this.zoom = fitZoom(this.viewW, this.viewH);
  }

  /** Jump to a point immediately (map load, respawn, teleport). */
  snapTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.velX.v = 0;
    this.velY.v = 0;
    this.leadX = 0;
    this.leadY = 0;
    this.hasTarget = true;
  }

  /**
   * Advance the follow spring toward (tx, ty) with a lead along the target's velocity (vx, vy units/s).
   * `dt` is real seconds since the last rendered frame.
   */
  follow(tx: number, ty: number, vx: number, vy: number, dt: number): void {
    if (!this.hasTarget || Math.hypot(tx - this.x, ty - this.y) > SNAP_DISTANCE) {
      this.snapTo(tx, ty);
      return;
    }
    let lx = vx * LEAD_TIME, ly = vy * LEAD_TIME;
    const ll = Math.hypot(lx, ly);
    if (ll > LEAD_MAX) { lx *= LEAD_MAX / ll; ly *= LEAD_MAX / ll; }
    const k = 1 - Math.exp(-3.5 * dt);
    this.leadX += (lx - this.leadX) * k;
    this.leadY += (ly - this.leadY) * k;
    this.x = smoothDamp(this.x, tx + this.leadX, this.velX, FOLLOW_SMOOTH_TIME, dt);
    this.y = smoothDamp(this.y, ty + this.leadY, this.velY, FOLLOW_SMOOTH_TIME, dt);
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
  get offsetY(): number { return this.viewH * 0.5 + this.shakeY - (this.x + this.y) * ISO_Y * this.zoom; }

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
