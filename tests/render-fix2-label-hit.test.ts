/**
 * Fix round 2, UI-3 (SPEC §7.6 "labels inside control hulls … fade to 30 % and are not hit-testable there", §4.10):
 * a ground-loot label drawn at full opacity must never overlap a control's TOUCH hit circle. TouchController
 * hit-tests the controls first (any point inside a hit circle becomes that control), so a full-opacity strip
 * inside the attack button's 54.6 pt hit circle but outside its 48 pt fade circle (visual radius + CONTROL_PAD)
 * attacked instead of picking the item up. The fade zones now use max(visual + pad, hit) per control; the camera's
 * framing keepouts (visual + pad) are unchanged (render-camera-framing, lab golden).
 *
 * Sweep: 874 × 402 (62 pt insets) and 852 × 393 (59 pt), control scales 0.8–1.3, both hands, both label sizes, the
 * real plate widths of every base name, named item and "Veiled relic" (61–150 pt). Every plate position whose
 * rect reaches into a shown control's hit circle (the band between the old fade radius and the hit radius, where
 * the bug lived) must come out faded from the real placeLabels.
 */
import { describe, expect, it } from 'vitest';
import { BASES } from '../src/content/items/bases';
import { NAMED } from '../src/content/items/named';
import { VEILED_TITLE } from '../src/content/items/names';
import { computeLayout, controlCircle, CONTROL_IDS, hitTestControl, type ControlLayout } from '../src/input/math/layout';
import { CONTROL_PAD, framingZonesFromLayout, HUD_BAND_BOTTOM } from '../src/render/camera';
import {
  LABEL_ANCHOR_UP, LABEL_PT, makeSlot, maxTextWidth, placeLabels, plateHeight, plateWidth, pointInZones, textWidth, truncateChars,
  type LabelSize, type LabelZones, type PlaceResult,
} from '../src/render/loot/labels';

const SIZES = [
  { width: 874, height: 402, side: 62 },
  { width: 852, height: 393, side: 59 },
] as const;
const SCALES = [0.8, 1, 1.15, 1.3];
const LABEL_SIZES: LabelSize[] = ['standard', 'large'];

function plateWidths(pt: number): number[] {
  const names = [...BASES.flatMap((b) => b.names), ...NAMED.map((n) => n.name), VEILED_TITLE];
  const set = new Set<number>();
  for (const n of names) set.add(plateWidth(textWidth(truncateChars(n, maxTextWidth(), pt), pt)));
  const all = [...set].sort((a, b) => a - b);
  // The narrowest plates reach deepest (clampDx keeps a plate 4 pt from the edge); keep them all, then every ~8 pt.
  const out: number[] = [];
  for (const w of all) if (out.length < 6 || w - out[out.length - 1] >= 8 || w === all[all.length - 1]) out.push(w);
  return out;
}

function zonesOf(l: ControlLayout): LabelZones {
  const z = framingZonesFromLayout(l, HUD_BAND_BOTTOM, true);
  return { circles: z.circles, hudBottom: z.hudBottom, width: l.width, height: l.height };
}

/** Distance from (cx, cy) to the closest point of a rect. */
function rectDist(x: number, y: number, w: number, h: number, cx: number, cy: number): number {
  const nx = Math.max(x, Math.min(x + w, cx)), ny = Math.max(y, Math.min(y + h, cy));
  return Math.hypot(nx - cx, ny - cy);
}

describe('UI-3: a full-opacity loot label never reaches into a control hit circle', () => {
  it('the verifier\'s case (874 × 402 / 62, scale 1, a 66 pt plate right of attack) is faded, and attack owns that point', () => {
    const l = computeLayout({ width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 }, controlScale: 1, leftHanded: false });
    const z = zonesOf(l);
    const s = makeSlot();
    s.gid = 1; s.rank = 3; s.sx = 833; s.sy = 340; s.w = 66; s.h = plateHeight(LABEL_PT.standard);
    placeLabels([s], 1, z, { placed: 0, overflow: 0, badgeX: 0, badgeY: 0 });
    expect(s.placed).toBe(true);
    const x0 = s.sx + s.dx, y0 = s.sy + s.dy;
    expect([x0, y0]).toEqual([800, 305]);
    // The plate's near edge is inside the attack hit circle: a tap there attacks …
    expect(hitTestControl(l, x0 + 0.01, 321)).toBe('attack');
    // … so the label must be faded there (LootLayer.hit skips faded labels).
    expect(s.faded).toBe(true);
  });

  it('framing zones carry each control\'s hit radius; the camera radius stays visual + pad', () => {
    const l = computeLayout({ width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 }, controlScale: 1, leftHanded: false });
    const z = framingZonesFromLayout(l, HUD_BAND_BOTTOM, true);
    const ids = ['attack', 'ability0', 'ability1', 'ability2', 'dodge', 'potion', 'pause'] as const;
    ids.forEach((id, i) => {
      const c = controlCircle(l, id);
      expect(z.circles[i]).toMatchObject({ x: c.x, y: c.y, r: c.r + CONTROL_PAD, hit: c.hit });
    });
    expect(z.circles[7].hit).toBeUndefined(); // the joystick is not a hit-tested control
    expect(z.circles[8]).toMatchObject({ x: l.bag.x, y: l.bag.y, r: l.bag.r + CONTROL_PAD, hit: l.bag.hit });
    // Item circles under a control hit circle are not offered (pointInZones uses the larger radius).
    expect(pointInZones(l.attack.x + l.attack.hit - 0.5, l.attack.y, z as LabelZones)).toBe(true);
  });

  for (const sz of SIZES) for (const leftHanded of [false, true]) {
    it(`${sz.width} × ${sz.height} / ${sz.side}, ${leftHanded ? 'left' : 'right'}-handed, scales 0.8–1.3, both label sizes`, () => {
      const out: PlaceResult = { placed: 0, overflow: 0, badgeX: 0, badgeY: 0 };
      const s = makeSlot();
      const failures: string[] = [];
      let checked = 0;
      for (const scale of SCALES) {
        const l = computeLayout({ width: sz.width, height: sz.height, safe: { top: 0, left: sz.side, right: sz.side, bottom: 21 }, controlScale: scale, leftHanded });
        const z = zonesOf(l);
        for (const size of LABEL_SIZES) {
          const h = plateHeight(LABEL_PT[size]);
          for (const w of plateWidths(LABEL_PT[size])) {
            for (const id of CONTROL_IDS) {
              const c = controlCircle(l, id);
              const inner = c.r + CONTROL_PAD;
              if (c.hit <= inner) continue; // potion, pause, bag: the fade circle already covers the hit circle
              const xLo = Math.max(4, Math.floor(c.x - c.hit - w)), xHi = Math.min(sz.width - 4 - w, Math.ceil(c.x + c.hit));
              for (let x0 = xLo; x0 <= xHi; x0 += 1) {
                for (let y0 = Math.floor(c.y - c.hit - h); y0 <= Math.ceil(c.y + c.hit); y0 += 1) {
                  const d = rectDist(x0, y0, w, h, c.x, c.y);
                  if (d >= c.hit || d < inner - 0.5) continue; // only the band between the old fade radius and the hit radius
                  s.gid = 1; s.rank = 3; s.dist2 = 0; s.w = w; s.h = h;
                  s.sx = x0 + w / 2; s.sy = y0 + LABEL_ANCHOR_UP + h;
                  placeLabels([s], 1, z, out);
                  if (!s.placed) continue;
                  checked++;
                  if (!s.faded && failures.length < 5) failures.push(`scale ${scale} ${size} w ${w}: plate (${x0}, ${y0}) is ${(c.hit - d).toFixed(2)} pt inside ${id}'s hit circle but not faded`);
                }
              }
            }
          }
        }
      }
      expect(checked).toBeGreaterThan(1000);
      expect(failures).toEqual([]);
    });
  }
});
