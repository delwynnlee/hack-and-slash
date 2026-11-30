/**
 * Renderer-wide constants: isometric projection scale, texture paint scale, framing and effect budgets.
 *
 * Projection (ARCHITECTURE.md): sx = (x − y) · ISO_X, sy = (x + y) · ISO_Y − z · ISO_Z, in logical points at zoom 1.
 */
export const ISO_X = 32;
export const ISO_Y = 16;
export const ISO_Z = 32;
/** Screen half-axes of a ground circle with world radius 1 (an iso circle is a 2:1 ellipse). */
export const ISO_RX = ISO_X * Math.SQRT2;
export const ISO_RY = ISO_Y * Math.SQRT2;

/** Procedural textures are painted at this many texture pixels per logical point (zoom 1). */
export const PAINT_SCALE = 2;

/**
 * Number of 64-point tile diamonds that span the long screen axis (landscape phone framing).
 * 16 gives zoom ≈ 0.83 on an 852 × 393 pt iPhone: the standing Revenant measures ~54 pt from boots
 * to hood in the browser (creative brief: 45–55 pt; 13 drew ~67 pt, 14.5 ~60 pt), ~42 pt in a
 * crouched swing, and the view reaches ~11 u to either side, so a caster 8–9 u away stays on screen.
 */
export const TILES_ACROSS = 16;
export const ZOOM_MIN = 0.45;

/**
 * How far (world units) a screen-edge midpoint may see beyond the map's floor bounds before the
 * camera clamp stops following (creative decision D1: ≤ 1.0 u; the clamp wins near walls and corners,
 * only the hard framing rule — Revenant clear of the controls and the HUD band — may push further).
 */
export const MAP_OVERHANG = 0.6;
export const ZOOM_MAX = 2.4;

/** Visual scale applied to every character rig on top of `vis.scale` (heroic readability on small screens). */
export const CHAR_SCALE = 1.12;

/** The simulation's fixed step, duplicated here so the renderer never imports sim runtime modules. */
export const SIM_STEP = 1 / 60;

export type EffectsLevel = 'low' | 'medium' | 'high';

export interface EffectsBudget {
  /** Max simultaneously alive particles per particle layer. */
  particles: number;
  /** Multiplier applied to every emitter's particle count. */
  density: number;
  /** Drifting ash flakes kept around the camera. */
  ash: number;
  /** Fog banks kept around the camera. */
  fog: number;
  /** Max transient lights (impacts, fire). */
  lights: number;
  /** Max simultaneous swing ribbons. */
  trails: number;
}

export const EFFECTS_BUDGETS: Record<EffectsLevel, EffectsBudget> = {
  low: { particles: 260, density: 0.45, ash: 18, fog: 3, lights: 6, trails: 4 },
  medium: { particles: 560, density: 0.75, ash: 40, fog: 5, lights: 12, trails: 6 },
  high: { particles: 1000, density: 1, ash: 70, fog: 7, lights: 20, trails: 8 },
};

/**
 * Inc 2 W0 (SPEC §6.10 floor view): stream at most one queued neighbour chunk on a frame whose shell CPU work stayed
 * below this many ms (`Renderer.streamChunks(frameWorkMs)`, called by F's Game.ts once per frame).
 */
export const FLOOR_STREAM_WORK_CAP_MS = 6;
