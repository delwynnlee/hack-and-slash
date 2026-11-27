/**
 * Level and pitch conversions shared by the audio engine.
 *
 * Settings sliders are linear 0..1; perceived loudness is roughly logarithmic, so sliders map through
 * a square law (0.5 on the slider ≈ −12 dB), which feels even across the whole travel.
 */

export const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

/** Settings slider (0..1) → linear gain. */
export function volumeToGain(v: number): number {
  const c = Number.isFinite(v) ? clamp01(v) : 0;
  return c * c;
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

/** Semitone offset → playback-rate multiplier. */
export function semitonesToRate(st: number): number {
  return Math.pow(2, st / 12);
}
