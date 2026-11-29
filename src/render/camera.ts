/**
 * Isometric follow camera (pure math, no PixiJS — unit-tested in tests/render-camera*.test.ts).
 *
 * - Frames ~TILES_ACROSS tile diamonds across the long screen axis (close enough that the Revenant
 *   reads at phone size; a foe 8–9 u away stays on screen thanks to the focus lead below).
 * - Follows a target with a critically damped spring, a small lead toward movement, and a slower
 *   bias toward a focus point (the current target), so the fight sits in frame.
 * - The followed point is drawn at (0.5, anchorY) of the viewport (the player stands a little above
 *   centre, clear of the bottom thumb zones).
 * - Framing near map edges (creative decision D1, polish round 2), applied to the follow goal in order:
 *     0. centre pull: the camera prefers to stay `softInset` units inside its clamp range;
 *     1. comfort: the followed point (the Revenant's feet) is kept inside `safe` (open-ground framing);
 *     2. bounds: the camera is clamped so no screen-edge midpoint sees more than `bounds.margin` units
 *        beyond the map — near walls and corners the clamp WINS over the comfort rectangle;
 *     3. hard: the feet stay inside RELAXED_RECT, and the Revenant's body (BODY_BOX above the feet) is
 *        never under a control zone (the convex hull of the button cluster, the resting joystick with
 *        its knob travel, the pause button; from the real touch layout) nor under the top HUD band.
 *        This is the only rule that may push the view further off the map.
 *   Each step is a continuous projection, so crossing the point where the clamp engages blends; where
 *   the goal switches sides of a control zone, the (speed-capped) spring glides to it.
 *   After the spring step only the hard rule and a comfort rectangle widened to contain the goal's own
 *   framing are enforced (a lagging spring never pushes the feet under the controls, and the goal is a
 *   fixed point, so the camera settles exactly on it).
 * - Trauma-based shake (offset ∝ trauma^1.5) scaled by the user's screen-shake setting.
 * - Implements CameraView exactly consistent with the projection used to draw the scene,
 *   including the current shake offset, so a tap lands on the world point drawn under the finger.
 */
import type { CameraView, ScreenPoint } from '../app/contracts';
import type { Vec2 } from '../core/math';
// Pure layout math (no DOM): the Revenant must never stand under the real touch controls.
import { computeLayout, type ControlLayout } from '../input/math/layout';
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
/** Default centre pull (see Camera.softInset). */
const SOFT_INSET = 2.5;
/** Fastest the follow spring itself may move the camera (world units/s). */
const SPRING_MAX_SPEED = 7.5;
/** Rate (points/s) at which the post-spring feet rectangle narrows back after the goal moved inward. */
const ALLOW_NARROW = 260;

/** World-space AABB of the map plus how far (world units) a screen-edge midpoint may see beyond it. */
export interface CameraBounds { x0: number; y0: number; x1: number; y1: number; margin: number }

/**
 * Viewport-relative rectangle (fractions of width/height).
 * DEFAULT_SAFE_RECT is the open-ground comfort rectangle for the followed point (the feet): clear of
 * the joystick (bottom-left), the button cluster (bottom-right) and the top HUD band on an
 * 852 × 393 pt landscape phone. Mirrored horizontally for the left-handed layout.
 */
export interface SafeRect { x0: number; y0: number; x1: number; y1: number }
export const DEFAULT_SAFE_RECT: Readonly<SafeRect> = { x0: 0.33, y0: 0.42, x1: 0.64, y1: 0.6 };
/** Where the feet may go when the camera sits at a map bound (control zones are cut out of it). */
export const RELAXED_RECT: Readonly<SafeRect> = { x0: 0.22, y0: 0.3, x1: 0.78, y1: 0.7 };

/**
 * The Revenant's screen box relative to its feet, in world units scaled by ISO_Z × zoom: half-width,
 * height above the feet (hood/crown/blade incl. CHAR_SCALE: the standing figure is ~54 pt at zoom 0.83,
 * a raised crown or blade a little more) and a small margin below the feet.
 */
export const BODY_BOX = { halfWidth: 0.7, up: 2.2, down: 0.15 } as const;
/** Bottom of the top HUD band (vitals, wave counter, target frame) in points. */
export const HUD_BAND_BOTTOM = 60;
/** Clearance (points) added around every control circle. */
export const CONTROL_PAD = 6;
/**
 * Safe-area insets assumed until the app hands over the real control layout: the iPhone 17 Pro in
 * landscape (Dynamic Island side and home indicator). Larger insets move the controls inward, so the
 * assumed zones are conservative on devices with smaller insets.
 */
export const REFERENCE_INSETS = { top: 0, right: 62, bottom: 21, left: 62 } as const;

/**
 * A circular screen zone (points) the Revenant's body must never cover. Circles sharing a `group`
 * (the button cluster) are merged into their convex hull: the thumb sweeps the gaps between buttons too.
 * `hit` (fix round 2, UI-3): the control's touch hit radius (absent for the joystick). The camera never reads it;
 * the loot labels fade inside max(r, hit), because TouchController gives any touch inside a hit circle to the control.
 */
export interface FramingCircle { x: number; y: number; r: number; group?: string; hit?: number }

/** Screen-space framing constraints derived from the touch layout (points). */
export interface FramingZones {
  /** Viewport the zones were computed for. */
  width: number;
  height: number;
  /** Bottom of the top HUD band. */
  hudBottom: number;
  /** Control zones (visual radius + CONTROL_PAD). */
  circles: FramingCircle[];
  /** Mirrored layout (joystick on the right): the comfort rectangle is mirrored too. */
  leftHanded: boolean;
}

/**
 * Zones of a computed touch layout: every button plus the resting joystick with its knob at full travel.
 * `withBag` (M2, SPEC §2.4 / §7.3): add the bag control, merged with pause into one hull (it sits beside pause).
 * `ControlLayout.bag` is always computed, so callers pass true only while the bag is SHOWN (Renderer.setBagShown);
 * the lab never shows it, so its zones (and framing) are exactly M1's.
 */
export function framingZonesFromLayout(l: ControlLayout, hudBottom = HUD_BAND_BOTTOM, withBag = false): FramingZones {
  const circles: FramingCircle[] = [l.attack, ...l.abilities, l.dodge, l.potion].map((c) => ({ x: c.x, y: c.y, r: c.r + CONTROL_PAD, group: 'cluster', hit: c.hit }));
  circles.push({ x: l.pause.x, y: l.pause.y, r: l.pause.r + CONTROL_PAD, group: 'pause', hit: l.pause.hit });
  circles.push({ x: l.joystick.ghostX, y: l.joystick.ghostY, r: l.joystick.radius + l.joystick.knobRadius + CONTROL_PAD, group: 'joystick' });
  if (withBag) circles.push({ x: l.bag.x, y: l.bag.y, r: l.bag.r + CONTROL_PAD, group: 'pause', hit: l.bag.hit });
  return { width: l.width, height: l.height, hudBottom, circles, leftHanded: l.leftHanded };
}

/** The touch layout at REFERENCE_INSETS (previews and tests that have no input layer; render never imports input elsewhere). */
export function referenceLayout(width: number, height: number, controlScale = 1, leftHanded = false): ControlLayout {
  return computeLayout({ width, height, safe: { ...REFERENCE_INSETS }, controlScale, leftHanded });
}

/** Zones for a viewport when the real layout is not known: REFERENCE_INSETS, the given scale and hand (and the bag while shown). */
export function defaultFramingZones(width: number, height: number, controlScale = 1, leftHanded = false, withBag = false): FramingZones {
  return framingZonesFromLayout(computeLayout({ width, height, safe: { ...REFERENCE_INSETS }, controlScale, leftHanded }), HUD_BAND_BOTTOM, withBag);
}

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

/** Feet-space exclusion: feet within `r` of the box [x0, x1] × [y0, y1] put the body over a control. */
interface FeetZone { x0: number; y0: number; x1: number; y1: number; r: number }
interface Pt { x: number; y: number }

export class Camera implements CameraView {
  /** World-space point at the anchor of the view (ground plane). */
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
  /** How far (world units) inside its clamp range the camera prefers to stay (comfort may override). */
  softInset = SOFT_INSET;
  /** Open-ground comfort rectangle of the followed point (fractions; see DEFAULT_SAFE_RECT). */
  safe: SafeRect = { ...DEFAULT_SAFE_RECT };
  /** Rectangle the feet may use when the bounds clamp wins (fractions). */
  relaxed: SafeRect = { ...RELAXED_RECT };
  private zones: FramingZones | null = null;
  /** Forbidden feet regions: one convex polygon (CCW, x/y pairs) per zone group. */
  private hulls: Float64Array[] = [];
  /** Hard-region boundary segments (x0, y0, x1, y1 per segment), see rebuildBoundary(). */
  private segs = new Float64Array(0);
  /** Hard feet rectangle in points (relaxed rect, top limited by the HUD band + body height). */
  private hx0 = 0;
  private hx1 = 1;
  private hy0 = 0;
  private hy1 = 1;
  /** Post-spring feet rectangle (points), see updateAllowance(). */
  private readonly allow = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private allowValid = false;
  /** Feet position (points) in the latest follow goal. */
  private goalFeetX = Number.NaN;
  private goalFeetY = Number.NaN;
  private readonly tmp = { x: 0, y: 0 };
  private readonly q: Pt = { x: 0, y: 0 };
  private readonly sf: Pt = { x: 0, y: 0 };
  private readonly sq: Pt = { x: 0, y: 0 };

  setViewport(w: number, h: number): void {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    this.zoom = fitZoom(this.viewW, this.viewH);
    this.rebuildHard();
  }

  /** Map bounds for void clamping (null = unbounded). */
  setBounds(b: CameraBounds | null): void { this.bounds = b ? { ...b } : null; }

  /**
   * Control zones the Revenant's body must stay clear of (null = none: only the relaxed rectangle and
   * the HUD band apply). Zones computed for another viewport size are ignored until replaced.
   */
  setControlZones(z: FramingZones | null): void {
    this.zones = z ? { ...z, circles: z.circles.map((c) => ({ ...c })) } : null;
    this.rebuildHard();
  }

  get controlZones(): Readonly<FramingZones> | null { return this.zones; }

  /** Body box half-width / height above / depth below the feet, in points at the current zoom. */
  bodyBox(): { halfWidth: number; up: number; down: number } {
    const k = ISO_Z * this.zoom;
    return { halfWidth: BODY_BOX.halfWidth * k, up: BODY_BOX.up * k, down: BODY_BOX.down * k };
  }

  private rebuildHard(): void {
    const W = this.viewW, H = this.viewH;
    const z = this.zones && Math.abs(this.zones.width - W) < 1 && Math.abs(this.zones.height - H) < 1 ? this.zones : null;
    const body = this.bodyBox();
    const left = !!z?.leftHanded;
    const s = DEFAULT_SAFE_RECT;
    this.safe = left ? { x0: 1 - s.x1, y0: s.y0, x1: 1 - s.x0, y1: s.y1 } : { ...s };
    const r = this.relaxed;
    this.hx0 = r.x0 * W;
    this.hx1 = r.x1 * W;
    this.hy0 = Math.max(r.y0 * H, (z ? z.hudBottom : HUD_BAND_BOTTOM) + body.up);
    this.hy1 = Math.max(this.hy0, r.y1 * H);
    // Feet positions that put the body box over a circle form a rounded box around it; each group of
    // circles becomes the convex hull of its rounded boxes (arcs as circumscribed polygons).
    const groups = new Map<string, number[]>();
    (z ? z.circles : []).forEach((c, i) => {
      const pts = groups.get(c.group ?? `#${i}`) ?? [];
      roundedBoxPoints({ x0: c.x - body.halfWidth, x1: c.x + body.halfWidth, y0: c.y - body.down, y1: c.y + body.up, r: c.r }, pts);
      groups.set(c.group ?? `#${i}`, pts);
    });
    this.hulls = [...groups.values()].map((pts) => convexHull(pts));
    this.rebuildBoundary();
  }

  /**
   * Boundary of the hard region (relaxed rect minus the control-zone hulls) as ~3-pt line segments: the
   * rect edges and every hull edge, clipped to what is actually allowed (crossings found by bisection).
   * projectFeet() returns the nearest point on it — the nearest allowed feet position — so the camera
   * slides continuously along a zone's edge.
   */
  private rebuildBoundary(): void {
    const segs: number[] = [];
    const STEP = 3;
    const line = (ax: number, ay: number, bx: number, by: number): void => {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP));
      for (let i = 0; i < n; i++) this.addSegment(segs, ax + (bx - ax) * i / n, ay + (by - ay) * i / n, ax + (bx - ax) * (i + 1) / n, ay + (by - ay) * (i + 1) / n);
    };
    const { hx0, hx1, hy0, hy1 } = this;
    line(hx0, hy0, hx1, hy0); line(hx1, hy0, hx1, hy1); line(hx1, hy1, hx0, hy1); line(hx0, hy1, hx0, hy0);
    for (const h of this.hulls) {
      for (let i = 0; i < h.length; i += 2) {
        const j = (i + 2) % h.length;
        line(h[i], h[i + 1], h[j], h[j + 1]);
      }
    }
    this.segs = Float64Array.from(segs);
  }

  /** Keep the allowed part of segment a–b (bisecting a crossing). */
  private addSegment(out: number[], ax: number, ay: number, bx: number, by: number): void {
    const EPS = 1e-7;
    const va = this.feetAllowed(ax, ay, EPS), vb = this.feetAllowed(bx, by, EPS);
    if (va && vb) { out.push(ax, ay, bx, by); return; }
    if (!va && !vb) return;
    let gx = va ? ax : bx, gy = va ? ay : by, hx = va ? bx : ax, hy = va ? by : ay;
    const ox = gx, oy = gy;
    for (let i = 0; i < 24; i++) {
      const mx = (gx + hx) * 0.5, my = (gy + hy) * 0.5;
      if (this.feetAllowed(mx, my, EPS)) { gx = mx; gy = my; } else { hx = mx; hy = my; }
    }
    if (Math.hypot(gx - ox, gy - oy) > 1e-9) out.push(ox, oy, gx, gy);
  }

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
    this.allowValid = false;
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
    const ox = this.x, oy = this.y;
    this.x = smoothDamp(this.x, goal.x, this.velX, FOLLOW_SMOOTH_TIME, dt);
    this.y = smoothDamp(this.y, goal.y, this.velY, FOLLOW_SMOOTH_TIME, dt);
    // Speed cap on the spring alone (a goal that switches sides of a control zone glides, never whips);
    // the framing rules below still move the camera as fast as the player when they must.
    const mx = this.x - ox, my = this.y - oy, ml = Math.hypot(mx, my), cap = SPRING_MAX_SPEED * dt;
    if (ml > cap && ml > 0) {
      const k = cap / ml;
      this.x = ox + mx * k; this.y = oy + my * k;
      this.velX.v *= k; this.velY.v *= k;
    }
    // The spring may lag behind a fast move: the feet stay inside the comfort rectangle widened to the
    // goal's own framing (so the goal stays a fixed point), and always clear of controls and HUD. The
    // widening follows the goal at once but narrows at a bounded rate, so a goal that switches sides of
    // a control zone is followed smoothly by the spring instead of being enforced in one frame.
    this.updateAllowance(dt);
    const a = this.allow;
    let c = this.keepFeetInRect(tx, ty, this.x, this.y, a.x0, a.y0, a.x1, a.y1, this.tmp);
    c = this.keepFeetHard(tx, ty, c.x, c.y, this.tmp);
    this.x = c.x;
    this.y = c.y;
  }

  /** Comfort rectangle widened to contain the goal's feet: widens at once, narrows at ALLOW_NARROW pt/s. */
  private updateAllowance(dt: number): void {
    const W = this.viewW, H = this.viewH, s = this.safe, a = this.allow;
    const gx = this.goalFeetX, gy = this.goalFeetY;
    const tx0 = Math.min(s.x0 * W, gx), ty0 = Math.min(s.y0 * H, gy), tx1 = Math.max(s.x1 * W, gx), ty1 = Math.max(s.y1 * H, gy);
    if (!this.allowValid) { a.x0 = tx0; a.y0 = ty0; a.x1 = tx1; a.y1 = ty1; this.allowValid = true; return; }
    const k = ALLOW_NARROW * Math.max(0, dt);
    a.x0 = tx0 <= a.x0 ? tx0 : Math.min(tx0, a.x0 + k);
    a.y0 = ty0 <= a.y0 ? ty0 : Math.min(ty0, a.y0 + k);
    a.x1 = tx1 >= a.x1 ? tx1 : Math.max(tx1, a.x1 - k);
    a.y1 = ty1 >= a.y1 ? ty1 : Math.max(ty1, a.y1 - k);
  }

  /**
   * Camera point for following (px, py) when the unconstrained wish is (wx, wy): comfort rectangle,
   * then the map-bounds clamp (wins near edges), then the hard rule (controls / HUD / relaxed rect).
   */
  frame(px: number, py: number, wx: number, wy: number, out: { x: number; y: number }): { x: number; y: number } {
    const W = this.viewW, H = this.viewH, s = this.safe;
    // Centre pull: the camera prefers to stay `softInset` units inside its clamp range, which the
    // comfort rectangle may override (the player roams the comfort rectangle before the camera
    // follows toward a wall), so open-ground fights show as little ground beyond the walls as before.
    let c = this.clampToBounds(wx, wy, out, this.softInset);
    c = this.keepFeetInRect(px, py, c.x, c.y, s.x0 * W, s.y0 * H, s.x1 * W, s.y1 * H, out);
    c = this.clampToBounds(c.x, c.y, out);
    c = this.keepFeetHard(px, py, c.x, c.y, out);
    this.feetScreen(px, py, c.x, c.y, this.q);
    this.goalFeetX = this.q.x;
    this.goalFeetY = this.q.y;
    return c;
  }

  /**
   * World offsets of the four screen-edge midpoints from the camera point. Requiring all four corners
   * inside the map is impossible on a 26 × 26 courtyard (the view diamond is wider than the map), so
   * the clamp limits how far each screen edge's midpoint may see beyond it. Fills `out` (8 numbers:
   * x, y per midpoint: top, bottom, left, right) without allocating (runs twice per follow()).
   */
  private edgeOffsets(out: Float64Array): Float64Array {
    const z = this.zoom, W = this.viewW, H = this.viewH;
    const ay = this.anchorY * H;
    for (let i = 0; i < 4; i++) {
      const sx = i < 2 ? W * 0.5 : i === 2 ? 0 : W;
      const sy = i === 0 ? 0 : i === 1 ? H : H * 0.5;
      const a = (sx - W * 0.5) / z / ISO_X, b = (sy - ay) / z / ISO_Y;
      out[i * 2] = (a + b) * 0.5;
      out[i * 2 + 1] = (b - a) * 0.5;
    }
    return out;
  }
  private readonly edges = new Float64Array(8);
  private readonly range = { x0: 0, x1: 0, y0: 0, y1: 0 };

  /**
   * Allowed camera-point range [lo, hi] per world axis from the bounds (null when unbounded). Returns
   * a reused object: read it before the next call.
   */
  boundsRange(): { x0: number; x1: number; y0: number; y1: number } | null {
    const b = this.bounds;
    if (!b) return null;
    const e = this.edgeOffsets(this.edges);
    let x0 = -Infinity, x1 = Infinity, y0 = -Infinity, y1 = Infinity;
    for (let i = 0; i < e.length; i += 2) {
      x0 = Math.max(x0, b.x0 - b.margin - e[i]); x1 = Math.min(x1, b.x1 + b.margin - e[i]);
      y0 = Math.max(y0, b.y0 - b.margin - e[i + 1]); y1 = Math.min(y1, b.y1 + b.margin - e[i + 1]);
    }
    const r = this.range;
    r.x0 = x0; r.x1 = x1; r.y0 = y0; r.y1 = y1;
    return r;
  }

  private clampToBounds(cx: number, cy: number, out: { x: number; y: number }, inset = 0): { x: number; y: number } {
    const r = this.boundsRange();
    if (!r) { out.x = cx; out.y = cy; return out; }
    out.x = clampRange(cx, r.x0 + inset, r.x1 - inset);
    out.y = clampRange(cy, r.y0 + inset, r.y1 - inset);
    return out;
  }

  /** Screen position (points, no shake) of world point (px, py) when the camera point is (cx, cy). */
  feetScreen(px: number, py: number, cx: number, cy: number, out: Pt): Pt {
    out.x = this.viewW * 0.5 + ((px - py) - (cx - cy)) * ISO_X * this.zoom;
    out.y = this.viewH * this.anchorY + ((px + py) - (cx + cy)) * ISO_Y * this.zoom;
    return out;
  }

  /** Camera point that moves the feet from screen point f to q (points), starting from (cx, cy). */
  private shiftFor(cx: number, cy: number, f: Pt, q: Pt, out: { x: number; y: number }): { x: number; y: number } {
    const sx = (f.x - q.x) / this.zoom / ISO_X, sy = (f.y - q.y) / this.zoom / ISO_Y;
    out.x = cx + (sx + sy) * 0.5;
    out.y = cy + (sy - sx) * 0.5;
    return out;
  }

  /** Shift (cx, cy) the least amount (screen space) so the feet lie in the rectangle [x0, x1] × [y0, y1] (points). */
  private keepFeetInRect(px: number, py: number, cx: number, cy: number, x0: number, y0: number, x1: number, y1: number, out: { x: number; y: number }): { x: number; y: number } {
    const f = this.feetScreen(px, py, cx, cy, this.sf);
    const q = this.sq;
    q.x = Math.min(x1, Math.max(x0, f.x));
    q.y = Math.min(y1, Math.max(y0, f.y));
    if (q.x === f.x && q.y === f.y) { out.x = cx; out.y = cy; return out; }
    return this.shiftFor(cx, cy, f, q, out);
  }

  /** Shift (cx, cy) so the feet lie in the hard region (relaxed rect minus the control zones). */
  private keepFeetHard(px: number, py: number, cx: number, cy: number, out: { x: number; y: number }): { x: number; y: number } {
    const f = this.feetScreen(px, py, cx, cy, this.sf);
    const q = this.projectFeet(f.x, f.y, this.sq);
    if (q.x === f.x && q.y === f.y) { out.x = cx; out.y = cy; return out; }
    return this.shiftFor(cx, cy, f, q, out);
  }

  /** True when the body standing on feet (x, y) clears every control zone and the feet are in the hard rect. */
  feetAllowed(x: number, y: number, eps = 1e-6): boolean {
    if (x < this.hx0 - eps || x > this.hx1 + eps || y < this.hy0 - eps || y > this.hy1 + eps) return false;
    for (const h of this.hulls) if (insideConvex(h, x, y, eps)) return false;
    return true;
  }

  /** Nearest allowed feet point to (x, y) in screen points (the point itself when allowed). */
  projectFeet(x: number, y: number, out: Pt): Pt {
    if (this.feetAllowed(x, y)) { out.x = x; out.y = y; return out; }
    const sg = this.segs;
    let best = Infinity, bx = Math.min(this.hx1, Math.max(this.hx0, x)), by = Math.min(this.hy1, Math.max(this.hy0, y));
    for (let i = 0; i < sg.length; i += 4) {
      const ax = sg[i], ay = sg[i + 1], dx = sg[i + 2] - ax, dy = sg[i + 3] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      const qx = ax + dx * t, qy = ay + dy * t;
      const d = (qx - x) * (qx - x) + (qy - y) * (qy - y);
      if (d < best) { best = d; bx = qx; by = qy; }
    }
    out.x = bx; out.y = by;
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

/** Circumscribed polygon of a rounded box (feet positions within r of the box), appended to `out`. */
function roundedBoxPoints(z: FeetZone, out: number[]): number[] {
  const ARC = 12, half = Math.PI / 4 / ARC, R = z.r / Math.cos(half) + 0.01;
  const corners: [number, number, number][] = [[z.x1, z.y0, -Math.PI / 2], [z.x1, z.y1, 0], [z.x0, z.y1, Math.PI / 2], [z.x0, z.y0, Math.PI]];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= ARC; i++) {
      const t = a0 + (i / ARC) * Math.PI / 2;
      out.push(cx + Math.cos(t) * R, cy + Math.sin(t) * R);
    }
  }
  return out;
}

/** Convex hull (Andrew's monotone chain) of x/y pairs, counter-clockwise in screen axes (y down). */
function convexHull(pts: readonly number[]): Float64Array {
  const P: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) P.push([pts[i], pts[i + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return Float64Array.from(P.flat());
  const cross = (o: [number, number], a: [number, number], b: [number, number]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const p of P) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop(); lower.pop();
  return Float64Array.from([...lower, ...upper].flat());
}

/** True when (x, y) lies inside convex polygon h (cross-product sign of hull order) by more than eps. */
function insideConvex(h: Float64Array, x: number, y: number, eps: number): boolean {
  const n = h.length;
  if (n < 6) return false;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const ex = h[j] - h[i], ey = h[j + 1] - h[i + 1];
    const c = (ex * (y - h[i + 1]) - ey * (x - h[i])) / (Math.hypot(ex, ey) || 1);
    if (c <= eps) return false;
  }
  return true;
}
