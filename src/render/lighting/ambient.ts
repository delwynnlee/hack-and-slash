/** Pure colour helpers for the light pass (unit-tested). */

/** Lift a very dark ambient colour so its luminance is at least `minLum` (keeps hue). */
export function liftAmbient(color: number, minLum: number): number {
  let r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum < minLum) {
    const k = lum > 0.002 ? minLum / lum : 0;
    if (k === 0) { r = g = b = Math.round(minLum * 255); }
    else { r = Math.min(255, Math.round(r * k)); g = Math.min(255, Math.round(g * k)); b = Math.min(255, Math.round(b * k)); }
  }
  return (r << 16) | (g << 8) | b;
}
