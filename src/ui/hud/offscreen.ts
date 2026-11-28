/**
 * Off-screen enemy indicators (pure; tests/ui-offscreen.test.ts). Creative direction D6.
 *
 * When at most OFFSCREEN_MAX_REMAINING enemies remain in the wave and any of them is off-screen, a
 * small arrow per off-screen enemy sits on a track inset ARROW_EDGE_PAD from the safe screen edges
 * (just below the 60 pt top HUD band; below the banner band while a banner shows), where the line
 * from the player to that enemy leaves the track, pointing at the enemy. Arrows never sit under the
 * thumb controls (joystick rest position, button cluster, pause), the top HUD or on the Revenant's
 * body: an arrow that would land in one of those zones slides along the track to the nearest free
 * spot, and arrows keep a minimum spacing from each other. Placement does not allocate.
 */
import type { ControlLayout } from '../../input/math/layout';

export interface Pt { x: number; y: number }
export interface Circle { x: number; y: number; r: number }
export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface Insets { top: number; right: number; bottom: number; left: number }

export interface EdgeFrame {
  width: number;
  height: number;
  /** The rectangle whose border arrows sit on (points). */
  track: Box;
  /** Circles arrow centres must stay out of (controls, already expanded by the clearance). */
  avoid: Circle[];
}

export interface EdgeArrow {
  /** Entity the arrow points at. */
  id: number;
  x: number;
  y: number;
  /** Screen angle (radians, y down) from the arrow toward the enemy. */
  angle: number;
}

/** Show arrows only when this few enemies remain in the wave. */
export const OFFSCREEN_MAX_REMAINING = 3;
/** Top HUD band (vitals, wave counter, target frame), points: the same band the camera keeps clear. */
export const ARROW_TOP_HUD = 60;
/** Fraction of the screen height the banner band reaches while a banner shows (track moves below it). */
export const ARROW_TOP_BAND = 0.3;
/** Track inset from the safe edges and below the top band (points). */
export const ARROW_EDGE_PAD = 16;
/** Radius kept clear around the Revenant's mid-body screen point (points; ~54 pt tall figure). */
export const ARROW_BODY_CLEAR = 40;
/** Clearance kept between an arrow centre and a control's hit circle (points). */
export const ARROW_CLEARANCE = 14;
/** Minimum distance between two arrow centres (points). */
export const ARROW_SPACING = 26;
/** A point this far inside the screen edge still counts as off-screen (body barely peeking in). */
export const OFFSCREEN_MARGIN = 6;

type DirectorLike = { phase: string; enemiesRemainingInWave: number; enemiesAlive: number };

/**
 * True when the wave is down to its last few enemies (the indicators may show). Dungeon worlds (M2) use
 * the same rule: the room director sets `enemiesAlive` / `enemiesRemainingInWave` for the ACTIVE
 * encounter only (SPEC §6.8), so the arrows point at current-room foes.
 */
export function arrowsWanted(d: DirectorLike): boolean {
  if (d.phase !== 'fighting') return false;
  const left = d.enemiesRemainingInWave > 0 ? d.enemiesRemainingInWave : d.enemiesAlive;
  return left > 0 && left <= OFFSCREEN_MAX_REMAINING;
}

/** True when a screen point lies outside the viewport (by more than the margin). */
export function isOffscreen(p: Pt, width: number, height: number, margin = OFFSCREEN_MARGIN): boolean {
  return p.x < margin || p.y < margin || p.x > width - margin || p.y > height - margin;
}

/**
 * Track and avoid-zones for a viewport. With a control layout, the joystick rest position and every
 * button (hit radius) are avoided; without one (keyboard / gamepad) only the top band applies.
 * `banner`: a banner is showing, so the track's top edge moves below the banner band.
 * `bag` (M2, SPEC §7.3): the bag control is shown, so it is avoided too (the lab never passes it).
 */
export function edgeFrame(width: number, height: number, safe: Insets, layout: ControlLayout | null, banner = false, bag = false): EdgeFrame {
  const top = Math.max(safe.top, banner ? height * ARROW_TOP_BAND : ARROW_TOP_HUD) + ARROW_EDGE_PAD;
  const track: Box = {
    x0: safe.left + ARROW_EDGE_PAD,
    y0: Math.min(top, height * 0.5),
    x1: width - safe.right - ARROW_EDGE_PAD,
    y1: height - safe.bottom - ARROW_EDGE_PAD,
  };
  const avoid: Circle[] = [];
  if (layout) {
    const c = ARROW_CLEARANCE;
    for (const b of [layout.attack, ...layout.abilities, layout.dodge, layout.potion, layout.pause]) avoid.push({ x: b.x, y: b.y, r: b.hit + c });
    if (bag) avoid.push({ x: layout.bag.x, y: layout.bag.y, r: layout.bag.hit + c });
    const j = layout.joystick;
    avoid.push({ x: j.ghostX, y: j.ghostY, r: j.radius + j.knobRadius + c });
  }
  return { width, height, track, avoid };
}

/** Perimeter length of a box. */
function perimeter(b: Box): number { return 2 * (b.x1 - b.x0) + 2 * (b.y1 - b.y0); }

/** Point at arc length s along the box border (clockwise from the top-left corner). */
export function pointAt(b: Box, s: number, out: Pt = { x: 0, y: 0 }): Pt {
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  const P = 2 * (w + h);
  let t = ((s % P) + P) % P;
  if (t <= w) { out.x = b.x0 + t; out.y = b.y0; return out; }
  t -= w;
  if (t <= h) { out.x = b.x1; out.y = b.y0 + t; return out; }
  t -= h;
  if (t <= w) { out.x = b.x1 - t; out.y = b.y1; return out; }
  t -= w;
  out.x = b.x0; out.y = b.y1 - t;
  return out;
}

/** Arc length of a point on the box border (inverse of pointAt for border points). */
export function arcOf(b: Box, p: Pt): number {
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  const dTop = Math.abs(p.y - b.y0), dRight = Math.abs(p.x - b.x1), dBottom = Math.abs(p.y - b.y1), dLeft = Math.abs(p.x - b.x0);
  const m = Math.min(dTop, dRight, dBottom, dLeft);
  if (m === dTop) return Math.max(0, Math.min(w, p.x - b.x0));
  if (m === dRight) return w + Math.max(0, Math.min(h, p.y - b.y0));
  if (m === dBottom) return w + h + Math.max(0, Math.min(w, b.x1 - p.x));
  return 2 * w + h + Math.max(0, Math.min(h, b.y1 - p.y));
}

/** Where the ray from `from` toward `to` leaves the box (from is clamped inside first). */
export function exitPoint(b: Box, from: Pt, to: Pt, out: Pt = { x: 0, y: 0 }): Pt {
  const fx = Math.min(b.x1, Math.max(b.x0, from.x)), fy = Math.min(b.y1, Math.max(b.y0, from.y));
  const dx = to.x - fx, dy = to.y - fy;
  let t = Infinity;
  if (dx > 1e-9) t = Math.min(t, (b.x1 - fx) / dx);
  else if (dx < -1e-9) t = Math.min(t, (b.x0 - fx) / dx);
  if (dy > 1e-9) t = Math.min(t, (b.y1 - fy) / dy);
  else if (dy < -1e-9) t = Math.min(t, (b.y0 - fy) / dy);
  if (!Number.isFinite(t)) { out.x = fx; out.y = b.y0; return out; }
  out.x = Math.min(b.x1, Math.max(b.x0, fx + dx * t));
  out.y = Math.min(b.y1, Math.max(b.y0, fy + dy * t));
  return out;
}

function blocked(p: Pt, zones: readonly Circle[]): boolean {
  for (const z of zones) if (Math.hypot(p.x - z.x, p.y - z.y) < z.r) return true;
  return false;
}

const STEP = 3;
const probe: Pt = { x: 0, y: 0 };
const hit: Pt = { x: 0, y: 0 };
/** Placement scratch: the frame's zones plus the body and the arrows placed so far (reused). */
const zones: Circle[] = [];
const extraZones: Circle[] = [];

function extraZone(i: number, x: number, y: number, r: number): Circle {
  let z = extraZones[i];
  if (!z) { z = { x: 0, y: 0, r: 0 }; extraZones[i] = z; }
  z.x = x; z.y = y; z.r = r;
  return z;
}

/**
 * Place one arrow per target (screen points of off-screen enemies), nearest-first order preserved.
 * Each arrow starts where the player → enemy line leaves the track and slides along the track to the
 * nearest spot clear of the frame's zones, the player's body (`from`, ARROW_BODY_CLEAR) and arrows
 * already placed. Reuses the EdgeArrow objects already in `out` (no allocation once warmed up).
 */
export function placeArrows(frame: EdgeFrame, from: Pt, targets: readonly { id: number; x: number; y: number }[], out: EdgeArrow[] = []): EdgeArrow[] {
  const pool = out.length;
  let n = 0;
  const b = frame.track;
  if (b.x1 <= b.x0 || b.y1 <= b.y0) { out.length = 0; return out; }
  const P = perimeter(b);
  zones.length = 0;
  for (let i = 0; i < frame.avoid.length; i++) zones.push(frame.avoid[i]);
  let extra = 0;
  zones.push(extraZone(extra++, from.x, from.y, ARROW_BODY_CLEAR));
  for (let k = 0; k < targets.length; k++) {
    const t = targets[k];
    exitPoint(b, from, t, hit);
    const s0 = arcOf(b, hit);
    let found = -1;
    for (let d = 0; d <= P / 2; d += STEP) {
      if (!blocked(pointAt(b, s0 + d, probe), zones)) { found = s0 + d; break; }
      if (d > 0 && !blocked(pointAt(b, s0 - d, probe), zones)) { found = s0 - d; break; }
    }
    if (found < 0) continue;
    pointAt(b, found, probe);
    let a = n < pool ? out[n] : undefined;
    if (!a) { a = { id: 0, x: 0, y: 0, angle: 0 }; out[n] = a; }
    a.id = t.id; a.x = probe.x; a.y = probe.y; a.angle = Math.atan2(t.y - probe.y, t.x - probe.x);
    n++;
    zones.push(extraZone(extra++, probe.x, probe.y, ARROW_SPACING));
  }
  out.length = n;
  return out;
}
