/**
 * Spatialisation math (pure): stereo pan and distance attenuation of a world-space source relative to
 * the listener (the player).
 *
 *  - Pan follows the isometric SCREEN x axis: screen x ∝ (x − y), so a source at +x (down-right on
 *    screen) pans right and one at +y (down-left) pans left; a source straight above/below on screen
 *    (dx = dy) is centred. Pan is linear in that offset over `panWidth` world units and capped at
 *    `maxPan` (never hard-panned: phone speakers and headphones both stay comfortable).
 *  - Distance uses the world (ground-plane) distance with a gentle inverse roll-off past
 *    `refDistance`, then a smooth fade to silence between `fadeStart` and `maxDistance`; sources
 *    beyond `maxDistance` are culled (gain 0).
 */
import type { Vec2 } from '../../core/math';

export interface SpatialParams {
  /** Within this distance (units) a source plays at full level. */
  refDistance: number;
  /** Inverse roll-off slope past refDistance: gain = 1 / (1 + rolloff · (d − ref)). */
  rolloff: number;
  /** Distance where the final fade-out to silence begins. */
  fadeStart: number;
  /** Distance at and beyond which sources are inaudible (culled). */
  maxDistance: number;
  /** Iso screen-x offset, in world units of (x − y), that reaches full pan. */
  panWidth: number;
  /** Largest pan magnitude (0..1). */
  maxPan: number;
}

export const DEFAULT_SPATIAL: SpatialParams = {
  refDistance: 3,
  rolloff: 0.11,
  fadeStart: 18,
  maxDistance: 26,
  panWidth: 10,
  maxPan: 0.7,
};

export interface SpatialResult { pan: number; gain: number }

/** Iso screen-x offset of `source` relative to `listener`, in world units of (x − y). */
export function isoScreenOffset(listener: Vec2, source: Vec2): number {
  return (source.x - source.y) - (listener.x - listener.y);
}

/** Stereo pan in [−maxPan, maxPan] for a source relative to the listener. */
export function panFor(listener: Vec2, source: Vec2, p: SpatialParams = DEFAULT_SPATIAL): number {
  const u = isoScreenOffset(listener, source) / p.panWidth;
  const c = u > 1 ? 1 : u < -1 ? -1 : u;
  return c * p.maxPan;
}

/** Distance attenuation (0..1) for a world distance `d`. */
export function distanceGain(d: number, p: SpatialParams = DEFAULT_SPATIAL): number {
  if (!(d >= 0)) return d < 0 ? 1 : 0;
  if (d >= p.maxDistance) return 0;
  const over = d - p.refDistance;
  let g = over > 0 ? 1 / (1 + p.rolloff * over) : 1;
  if (d > p.fadeStart) {
    const u = (d - p.fadeStart) / (p.maxDistance - p.fadeStart);
    g *= 1 - u * u * (3 - 2 * u);
  }
  return g;
}

/** Writes pan and gain for `source` into `out` (reused by the caller: no allocation). */
export function spatialize(listener: Vec2, source: Vec2, p: SpatialParams, out: SpatialResult): SpatialResult {
  const dx = source.x - listener.x;
  const dy = source.y - listener.y;
  out.gain = distanceGain(Math.sqrt(dx * dx + dy * dy), p);
  out.pan = panFor(listener, source, p);
  return out;
}
