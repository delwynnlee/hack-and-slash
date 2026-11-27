import { describe, expect, it } from 'vitest';
import { NUMBER_STYLE } from '../src/render/fx/DamageNumbers';
import { NUMBER_FONT_SIZE, NUMBER_STROKE_COLOR, NUMBER_STROKE_WIDTH } from '../src/render/fx/fonts';

/** Relative luminance (sRGB) of 0xRRGGBB. */
function lum(c: number): number {
  const ch = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * ch((c >> 16) & 255) + 0.7152 * ch((c >> 8) & 255) + 0.0722 * ch(c & 255);
}
const contrast = (a: number, b: number) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

describe('damage number readability (polish round 2, D8)', () => {
  it('every number carries a black outline of about 2 pt at its display size', () => {
    expect(NUMBER_STROKE_COLOR).toBe(0x000000);
    for (const st of Object.values(NUMBER_STYLE)) {
      // Half the stroke lies outside the glyph; the font is baked at NUMBER_FONT_SIZE and BitmapText is
      // created at that size, so on screen a texture point is `scale` points.
      expect(NUMBER_FONT_SIZE).toBeGreaterThan(0);
      const outsidePt = (NUMBER_STROKE_WIDTH / 2) * st.scale;
      if (st === NUMBER_STYLE.status || st === NUMBER_STYLE.info) expect(outsidePt).toBeGreaterThanOrEqual(1.6);
      else expect(outsidePt).toBeGreaterThanOrEqual(2);
    }
  });

  it('player damage is a brighter red-orange that stands off the red-brown floor', () => {
    const pd = NUMBER_STYLE.player_damage.color;
    const old = 0xff4636;
    const floor = 0x4a2c28; // lit red-brown flagstone
    expect(lum(pd)).toBeGreaterThan(lum(old));
    expect(contrast(pd, floor)).toBeGreaterThan(contrast(old, floor));
    expect(contrast(pd, floor)).toBeGreaterThan(3.5);
    // Red-orange: red channel saturated, green clearly present, blue low.
    expect((pd >> 16) & 255).toBe(0xff);
    expect((pd >> 8) & 255).toBeGreaterThanOrEqual(0x58);
    expect(pd & 255).toBeLessThan(0x60);
    expect(NUMBER_STYLE.player_damage.scale).toBeGreaterThanOrEqual(NUMBER_STYLE.damage.scale);
  });
});
