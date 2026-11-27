/**
 * Keyframe tracks for rig animation (pure).
 *
 * A track is a list of keys `[t, ease, ...channels]` with t in 0..1 (normalised one-shot progress).
 * The segment ending at a key uses that key's ease, which is how anticipation (ease-out into the
 * wind-up), snap (ease-in into the strike) and follow-through (ease-out after it) are authored.
 */
export const EASE_SMOOTH = 0;
export const EASE_IN = 1;
export const EASE_OUT = 2;
export const EASE_LINEAR = 3;
export const EASE_HOLD = 4;

export type Key = readonly number[];

export function ease(kind: number, t: number): number {
  switch (kind) {
    case EASE_IN: return t * t * t;
    case EASE_OUT: { const u = 1 - t; return 1 - u * u * u; }
    case EASE_LINEAR: return t;
    case EASE_HOLD: return 0;
    default: return t * t * (3 - 2 * t);
  }
}

/**
 * Sample channel values at progress `u` into `out` (length = key length − 2). Values before the first
 * key or after the last are clamped.
 */
export function sampleTrack(keys: readonly Key[], u: number, out: number[]): number[] {
  const n = keys[0].length - 2;
  if (u <= keys[0][0]) {
    for (let c = 0; c < n; c++) out[c] = keys[0][c + 2];
    return out;
  }
  const last = keys[keys.length - 1];
  if (u >= last[0]) {
    for (let c = 0; c < n; c++) out[c] = last[c + 2];
    return out;
  }
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < u) i++;
  const a = keys[i - 1], b = keys[i];
  const span = b[0] - a[0];
  const t = span > 1e-6 ? ease(b[1], (u - a[0]) / span) : 1;
  for (let c = 0; c < n; c++) out[c] = a[c + 2] + (b[c + 2] - a[c + 2]) * t;
  return out;
}

/** Degrees → radians, for readable key tables. */
export const D = Math.PI / 180;
