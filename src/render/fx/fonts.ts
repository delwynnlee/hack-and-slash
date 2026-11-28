/**
 * Bitmap fonts for floating combat text and world labels. Installed once; BitmapText instances then
 * render from a shared glyph atlas (no per-number texture uploads). Fill is white so kinds are tinted.
 * System serif stack only: the PWA must work offline and may not load web fonts.
 */
import { BitmapFont } from 'pixi.js';
import { FONT_CHAR_RANGES } from './charset';

export const FONT_NUMBERS = 'hc-numbers';
export const FONT_LABEL = 'hc-label';

/**
 * Number glyphs: size and outline. The outline is pure black (tint multiplies it, so it stays black
 * under every kind's colour) and STROKE_WIDTH / 2 texture points thick outside the glyph — about 2 pt
 * at the smallest number scale (creative direction D8: readable on the red-brown floor).
 */
export const NUMBER_FONT_SIZE = 30;
export const NUMBER_STROKE_WIDTH = 8;
export const NUMBER_STROKE_COLOR = 0x000000;

const SERIF = 'Georgia, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif';
let installed = false;

export function installFonts(resolution: number): void {
  if (installed) return;
  installed = true;
  const chars = FONT_CHAR_RANGES.map((r) => (typeof r === 'string' ? r : [r[0], r[1]]));
  BitmapFont.install({
    name: FONT_NUMBERS,
    chars,
    resolution: Math.max(2, resolution),
    padding: 6,
    style: {
      fontFamily: SERIF,
      fontSize: NUMBER_FONT_SIZE,
      fontWeight: 'bold',
      fill: 0xffffff,
      stroke: { color: NUMBER_STROKE_COLOR, width: NUMBER_STROKE_WIDTH, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.85, blur: 3, distance: 2.5, angle: Math.PI / 2 },
    },
  });
  BitmapFont.install({
    name: FONT_LABEL,
    chars,
    resolution: Math.max(2, resolution),
    padding: 3,
    style: {
      fontFamily: SERIF,
      fontSize: 22,
      fontWeight: 'bold',
      fill: 0xffffff,
      letterSpacing: 1,
      stroke: { color: 0x0a0505, width: 4, join: 'round' },
    },
  });
}

export function uninstallFonts(): void {
  if (!installed) return;
  installed = false;
  BitmapFont.uninstall(FONT_NUMBERS);
  BitmapFont.uninstall(FONT_LABEL);
}
