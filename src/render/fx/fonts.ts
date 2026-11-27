/**
 * Bitmap fonts for floating combat text and world labels. Installed once; BitmapText instances then
 * render from a shared glyph atlas (no per-number texture uploads). Fill is white so kinds are tinted.
 * System serif stack only: the PWA must work offline and may not load web fonts.
 */
import { BitmapFont } from 'pixi.js';

export const FONT_NUMBERS = 'hc-numbers';
export const FONT_LABEL = 'hc-label';

const SERIF = 'Georgia, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif';
let installed = false;

export function installFonts(resolution: number): void {
  if (installed) return;
  installed = true;
  const chars = [['a', 'z'], ['A', 'Z'], ['0', '9'], ' .,:;!?+-%/()\'"&'];
  BitmapFont.install({
    name: FONT_NUMBERS,
    chars,
    resolution: Math.max(2, resolution),
    padding: 4,
    style: {
      fontFamily: SERIF,
      fontSize: 30,
      fontWeight: 'bold',
      fill: 0xffffff,
      stroke: { color: 0x120606, width: 6, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.6, blur: 2, distance: 2, angle: Math.PI / 2 },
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
