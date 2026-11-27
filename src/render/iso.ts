/**
 * Pure isometric projection helpers (no PixiJS imports, unit-tested).
 *
 * "Iso plane" coordinates are logical points at zoom 1 before the camera transform:
 *   ix = (x − y) · 32,  iy = (x + y) · 16 − z · 32.
 */
import { ISO_X, ISO_Y, ISO_Z } from './constants';

export interface XY { x: number; y: number }

export const isoX = (x: number, y: number): number => (x - y) * ISO_X;
export const isoY = (x: number, y: number, z = 0): number => (x + y) * ISO_Y - z * ISO_Z;

/** Inverse projection of an iso-plane point onto the ground (z = 0). Writes into `out`. */
export function isoToWorld(ix: number, iy: number, out: XY): XY {
  const a = ix / ISO_X; // x − y
  const b = iy / ISO_Y; // x + y
  out.x = (a + b) * 0.5;
  out.y = (b - a) * 0.5;
  return out;
}

/** Project a world-space direction (dx, dy, dz) into an iso-plane direction (not normalised). */
export function projectDir(dx: number, dy: number, dz: number, out: XY): XY {
  out.x = (dx - dy) * ISO_X;
  out.y = (dx + dy) * ISO_Y - dz * ISO_Z;
  return out;
}

/** Painter's-algorithm depth key (ARCHITECTURE.md): x + y, then z as a tie-breaker. */
export const depthKey = (x: number, y: number, z = 0): number => x + y + z * 0.01;

/** Convert a world angle (radians, atan2(y, x)) to the angle of its projected direction on screen. */
export function worldAngleToScreen(rad: number): number {
  const c = Math.cos(rad), s = Math.sin(rad);
  return Math.atan2((c + s) * ISO_Y, (c - s) * ISO_X);
}
