/**
 * Aim helpers (pure): ability preview shapes, world-space aim vectors and a camera-less fallback for
 * converting screen directions to world directions.
 *
 * Preview sizes are per ability id because ControlSlotView carries the range but not the area size.
 * The table mirrors docs/M1_COMBAT_SPEC.md (Ruinous Leap lands as a circle r 2.6; Earthsplitter's
 * fissure is a line of half-width 0.9). Unknown abilities fall back to sensible defaults.
 */
import type { Vec2 } from '../core/math';
import type { CameraView, ScreenPoint } from '../app/contracts';
import type { AimKind, AimPreview, AimShape } from './types';

export interface AimShapeDef { shape: AimShape; radius: number }

/** Preview shape per ability id (radius = circle radius / line half-width, world units). */
export const AIM_SHAPES: Record<string, AimShapeDef> = {
  ruinous_leap: { shape: 'circle', radius: 2.6 },
  earthsplitter: { shape: 'line', radius: 0.9 },
};

const DEFAULT_LINE: AimShapeDef = { shape: 'line', radius: 0.6 };
const DEFAULT_CIRCLE: AimShapeDef = { shape: 'circle', radius: 1.5 };

export function aimShapeFor(abilityId: string | null, aim: AimKind): AimShapeDef {
  const known = abilityId ? AIM_SHAPES[abilityId] : undefined;
  if (known) return known;
  return aim === 'location' ? DEFAULT_CIRCLE : DEFAULT_LINE;
}

export function createAimPreview(): AimPreview {
  return { shape: 'line', origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 }, length: 0, radius: 0, valid: false };
}

/**
 * Fill `out` for a drag of `frac` (0..1 of range) along the world unit direction (dx, dy).
 * Line previews always span the full range; circle previews sit `frac × range` from the origin.
 */
export function fillAimPreview(
  out: AimPreview, def: AimShapeDef, origin: Vec2, dx: number, dy: number, frac: number, range: number, valid: boolean,
): AimPreview {
  out.shape = def.shape;
  out.origin.x = origin.x;
  out.origin.y = origin.y;
  out.dir.x = dx;
  out.dir.y = dy;
  out.length = def.shape === 'line' ? range : Math.max(0, Math.min(1, frac)) * range;
  out.radius = def.radius;
  out.valid = valid;
  return out;
}

/** Screen direction → normalised world direction using the projection of ARCHITECTURE.md (no camera). */
export function isoScreenDirToWorld(d: ScreenPoint): Vec2 {
  const a = d.x / 32, b = d.y / 16;
  const wx = (a + b) * 0.5, wy = (b - a) * 0.5;
  const l = Math.hypot(wx, wy);
  return l > 1e-9 ? { x: wx / l, y: wy / l } : { x: 0, y: 0 };
}

const dirScratch: ScreenPoint = { x: 0, y: 0 };

/** Screen-space direction (dx, dy) → world unit direction via the camera (or the iso fallback). */
export function screenDirToWorld(camera: CameraView | null, dx: number, dy: number): Vec2 {
  dirScratch.x = dx;
  dirScratch.y = dy;
  return camera ? camera.screenDirToWorld(dirScratch) : isoScreenDirToWorld(dirScratch);
}
