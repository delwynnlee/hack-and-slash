/**
 * Ground-loot labels (SPEC §7.6, §4.10; M2_PLAN §2.8 D `render-loot-layout`): the exact label strings LootLayer
 * draws for every fixture item and every named item are drawable by the installed FONT_LABEL charset, ASCII-only,
 * fit the 150 pt plate, truncate with "..." keeping the base name first; the encounter rule (compact Rare+ while
 * sealed); placement (priority, ≤ 3 nudges, ≤ 12 + "+N", no overlaps); fades in control hulls / the HUD band;
 * tap hit areas (≥ 44 pt label, 56 pt circle, 3 u while sealed). DOM-free.
 */
import { describe, expect, it } from 'vitest';
import { AFFIXES } from '../src/content/items/affixes';
import { BASES } from '../src/content/items/bases';
import { NAMED } from '../src/content/items/named';
import { computeLayout } from '../src/input/math/layout';
import { framingZonesFromLayout, HUD_BAND_BOTTOM } from '../src/render/camera';
import { undrawable } from '../src/render/fx/charset';
import {
  circleHitDist2, ELLIPSIS, fitTitle, fullTitle, HIT_CIRCLE_D, HIT_MIN_PT, LABEL_ANCHOR_UP, LABEL_MAX, LABEL_MAX_W, LABEL_NUDGES, LABEL_PT,
  labelHitDist2, labelMode, labelParts, labelText, makeSlot, maxTextWidth, placeLabels, plateHeight, plateWidth, pointInZones, rectInZones,
  SEALED_HIT_RANGE_U, setLabelFontMetrics, sortSlots, tappable, textWidth, type LabelSize, type LabelSlot, type LabelZones, type PlaceResult,
} from '../src/render/loot/labels';
import { fontCharset } from '../src/render/fx/charset';
import { isRarePlus, RARITY_STYLE } from '../src/render/loot/style';
import { itemTitle } from '../src/sim/items/describe';
import type { ItemInstance } from '../src/sim/items/types';
import type { Rarity } from '../src/sim/types';
import { sampleItems } from './fixtures/items/sample';

const SIZES: LabelSize[] = ['standard', 'large'];
const ASCII = /^[\x20-\x7e]*$/;

function item(baseId: string, rarity: Rarity, affixes: string[] = [], extra: Partial<ItemInstance> = {}): ItemInstance {
  const base = sampleItems()[0];
  return { ...base, uid: `t${baseId}${affixes.join('')}`.slice(0, 14), baseId, rarity, affixes: affixes.map((family) => ({ family, tier: 5, value: 1 })), ...extra };
}

function namedItems(): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (const n of NAMED) {
    out.push(item(n.baseId, n.rarity, [], { namedId: n.id, veiled: false }));
    out.push(item(n.baseId, n.rarity, [], { namedId: n.id, veiled: true }));
  }
  return out;
}

function expectDrawable(s: string, ctx: string): void {
  expect(undrawable(s), `${ctx}: "${s}" has characters FONT_LABEL cannot draw`).toEqual([]);
  expect(ASCII.test(s), `${ctx}: "${s}" is not ASCII`).toBe(true);
  expect(s.includes('…'), ctx).toBe(false);
}

describe('label strings (FONT_LABEL charset, 150 pt plate)', () => {
  const all = [...sampleItems(), ...namedItems()];

  it('every fixture and named item: drawable, ASCII, within the plate at both sizes and both modes', () => {
    expect(all.length).toBeGreaterThanOrEqual(12 + NAMED.length * 2);
    for (const it of all) {
      for (const size of SIZES) {
        for (const mode of ['full', 'compact'] as const) {
          const s = labelText(it, mode, size);
          const ctx = `${it.uid} ${mode} ${size}`;
          expect(s.length, ctx).toBeGreaterThan(0);
          expectDrawable(s, ctx);
          expect(textWidth(s, LABEL_PT[size]), ctx).toBeLessThanOrEqual(maxTextWidth() + 1e-9);
          expect(plateWidth(textWidth(s, LABEL_PT[size])), ctx).toBeLessThanOrEqual(LABEL_MAX_W);
        }
      }
    }
  });

  it('the untruncated label equals the tooltip title (sim/items/describe itemTitle)', () => {
    for (const it of all) expect(fullTitle(labelParts(it)), it.uid).toBe(itemTitle(it));
  });

  it('veiled relics read "Veiled relic" in both modes; compact labels show the base name only', () => {
    for (const it of namedItems().filter((x) => x.veiled)) {
      expect(labelText(it, 'full')).toBe('Veiled relic');
      expect(labelText(it, 'compact')).toBe('Veiled relic');
    }
    const rare = item('kettle_hat', 'rare', ['hale', 'iron_bound']);
    expect(labelText(rare, 'compact')).toBe('Kettle Hat');
    const magic = item('arming_sword', 'magic', [AFFIXES.find((a) => a.kind === 'prefix')!.id, AFFIXES.find((a) => a.kind === 'suffix')!.id]);
    expect(labelText(magic, 'compact')).toBe('Arming Sword');
  });

  it('every base × every affix name: drawable and within the plate; truncation keeps the base name first and ends in "..."', () => {
    const prefixes = AFFIXES.filter((a) => a.kind === 'prefix');
    const suffixes = AFFIXES.filter((a) => a.kind === 'suffix');
    const longest = (xs: typeof AFFIXES): string => [...xs].sort((a, b) => textWidth(b.name, 12) - textWidth(a.name, 12))[0].id;
    const lp = longest(prefixes), ls = longest(suffixes);
    let truncated = 0;
    for (const b of BASES) {
      const combos = [...prefixes.map((p) => [p.id, ls]), ...suffixes.map((s) => [lp, s.id])];
      for (const affixes of combos) {
        const it = item(b.id, 'magic', affixes);
        for (const size of SIZES) {
          const s = labelText(it, 'full', size);
          const ctx = `${b.id} ${affixes.join('+')} ${size}`;
          expectDrawable(s, ctx);
          expect(textWidth(s, LABEL_PT[size]), ctx).toBeLessThanOrEqual(maxTextWidth() + 1e-9);
          if (s !== itemTitle(it)) {
            truncated++;
            expect(s.endsWith(ELLIPSIS), ctx).toBe(true);
            expect(s.startsWith(b.names[0].slice(0, Math.min(b.names[0].length, 6))), `${ctx}: base name first ("${s}")`).toBe(true);
          }
        }
      }
    }
    // The long Magic titles really exercise the truncation.
    expect(truncated).toBeGreaterThan(50);
  });

  it('fitTitle: whole title when it fits; base first then suffix and prefix words; a base too long is cut by characters', () => {
    const p = { prefix: 'Exsanguinating', base: 'Knucklebone Wand', suffix: 'of the Second Step', whole: null };
    const wide = fitTitle(p, 1000, 12);
    expect(wide).toBe('Exsanguinating Knucklebone Wand of the Second Step');
    const narrow = fitTitle(p, 150, 12);
    expect(narrow.startsWith('Knucklebone Wand')).toBe(true);
    expect(narrow.endsWith('...')).toBe(true);
    expect(textWidth(narrow, 12)).toBeLessThanOrEqual(150);
    const tiny = fitTitle(p, 60, 12);
    expect(tiny.endsWith('...')).toBe(true);
    expect(textWidth(tiny, 12)).toBeLessThanOrEqual(60);
  });
});

describe('device font metrics (LootLayer measures the installed FONT_LABEL)', () => {
  it('with any width model the strings stay drawable: truncation only removes characters and appends "."', () => {
    // A Times-like narrow table (what the CI browser's fallback serif measures) and a very wide one.
    const narrow: Record<string, number> = {}, wide: Record<string, number> = {};
    for (const c of fontCharset()) { narrow[c] = c === ' ' ? 0.25 : c >= 'A' && c <= 'Z' ? 0.7 : 0.5; wide[c] = 1.1; }
    try {
      for (const table of [narrow, wide]) {
        setLabelFontMetrics(table);
        for (const it of [...sampleItems(), ...namedItems()]) {
          // Full labels come from the title; compact ones from the base name (or "Veiled relic").
          const title = itemTitle(it) + (BASES.find((b) => b.id === it.baseId)?.names[0] ?? '');
          for (const size of SIZES) for (const mode of ['full', 'compact'] as const) {
            const s = labelText(it, mode, size);
            expectDrawable(s, `${it.uid} ${mode} ${size}`);
            expect(textWidth(s, LABEL_PT[size])).toBeLessThanOrEqual(maxTextWidth() + 1e-9);
            for (const c of s) expect(title.includes(c) || c === '.', `${s} vs ${title}`).toBe(true);
          }
        }
      }
      // The narrow table fits more: no truncation of a short Magic title at 12 pt.
      setLabelFontMetrics(narrow);
      expect(labelText(item('hood', 'magic', ['gilded']), 'full')).toBe('Gilded Hollow Hood');
    } finally {
      setLabelFontMetrics(null);
    }
  });
});

describe('the encounter rule (SPEC §7.6)', () => {
  it('while sealed only Rare+ labels, compact; after the clear every rarity, full', () => {
    for (const r of ['common', 'magic', 'rare', 'legendary', 'set', 'mythic'] as Rarity[]) {
      expect(labelMode(r, true)).toBe(isRarePlus(r) ? 'compact' : null);
      expect(labelMode(r, false)).toBe('full');
    }
  });

  it('rarity styles: colour + a distinct frame shape per rarity; beams only Rare+; Magic a 0.5 u ring', () => {
    const shapes = new Set(Object.values(RARITY_STYLE).map((s) => s.shape));
    expect(shapes.size).toBe(6);
    expect(RARITY_STYLE.common.ground).toBe('pip');
    expect(RARITY_STYLE.magic.ringU).toBe(0.5);
    expect(RARITY_STYLE.rare.beamU).toBe(1.8);
    expect(RARITY_STYLE.legendary.beamU).toBe(3.6);
    expect(RARITY_STYLE.mythic.beamU).toBe(4);
    expect([RARITY_STYLE.rare.lightU, RARITY_STYLE.legendary.lightU, RARITY_STYLE.mythic.lightU]).toEqual([1.6, 2.6, 3.2]);
    expect(RARITY_STYLE.legendary.pulseSec).toBe(1.2);
  });
});

const W = 852, H = 393;
const ZONES: LabelZones = (() => {
  const z = framingZonesFromLayout(computeLayout({ width: W, height: H, safe: { top: 0, right: 59, bottom: 21, left: 59 }, controlScale: 1, leftHanded: false }), HUD_BAND_BOTTOM, true);
  return { circles: z.circles, hudBottom: z.hudBottom, width: W, height: H };
})();

function slots(specs: { gid: number; rank: number; d: number; x: number; y: number; w?: number }[]): LabelSlot[] {
  return specs.map((s) => { const k = makeSlot(); k.gid = s.gid; k.rank = s.rank; k.dist2 = s.d; k.sx = s.x; k.sy = s.y; k.w = s.w ?? 90; k.h = plateHeight(12); return k; });
}

const rectOf = (s: LabelSlot): { x: number; y: number; w: number; h: number } => ({ x: s.sx + s.dx, y: s.sy + s.dy, w: s.w, h: s.h });
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('placement (≤ 12 + "+N", ≤ 3 nudges, priority order)', () => {
  it('sorts by rarity, then distance, then gid (deterministic)', () => {
    const s = slots([{ gid: 5, rank: 0, d: 1, x: 0, y: 0 }, { gid: 2, rank: 2, d: 9, x: 0, y: 0 }, { gid: 3, rank: 2, d: 4, x: 0, y: 0 }, { gid: 1, rank: 0, d: 1, x: 0, y: 0 }, { gid: 4, rank: 5, d: 50, x: 0, y: 0 }]);
    sortSlots(s, s.length);
    expect(s.map((k) => k.gid)).toEqual([4, 3, 2, 1, 5]);
  });

  it('20 items in a pile: at most 12 labels, the rest in "+N", no overlaps, ≤ 3 nudges, Rare+ first', () => {
    const specs = Array.from({ length: 20 }, (_, i) => ({ gid: i + 1, rank: i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0, d: i, x: 300 + (i % 4) * 30, y: 260 + Math.floor(i / 4) * 4 }));
    const s = slots(specs);
    sortSlots(s, s.length);
    const out: PlaceResult = { placed: 0, overflow: 0, badgeX: 0, badgeY: 0 };
    placeLabels(s, s.length, { circles: [], hudBottom: 0, width: W, height: H }, out);
    expect(out.placed).toBeLessThanOrEqual(LABEL_MAX);
    expect(out.placed + out.overflow).toBe(20);
    expect(out.overflow).toBeGreaterThan(0);
    const placed = s.filter((k) => k.placed);
    for (const k of placed) expect(k.nudge).toBeLessThanOrEqual(LABEL_NUDGES);
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) expect(overlap(rectOf(placed[i]), rectOf(placed[j]))).toBe(false);
    // Priority: the first (highest) slot is always placed, and most of the Rares are (they may run out of nudges).
    expect(s[0].placed).toBe(true);
    expect(s[0].rank).toBe(2);
    expect(s.filter((k) => k.rank === 2 && k.placed).length).toBeGreaterThanOrEqual(3);
    expect(out.badgeY).toBeLessThan(260 + 20);
  });

  it('a lone label sits centred 18 pt above its item and inside the viewport', () => {
    const s = slots([{ gid: 1, rank: 0, d: 0, x: 400, y: 250, w: 80 }]);
    placeLabels(s, 1, { circles: [], hudBottom: 0, width: W, height: H }, { placed: 0, overflow: 0, badgeX: 0, badgeY: 0 });
    const r = rectOf(s[0]);
    expect(r.x + r.w / 2).toBeCloseTo(400, 6);
    expect(r.y + r.h).toBeCloseTo(250 - LABEL_ANCHOR_UP, 6);
    const edge = slots([{ gid: 2, rank: 0, d: 0, x: 3, y: 250, w: 120 }]);
    placeLabels(edge, 1, { circles: [], hudBottom: 0, width: W, height: H }, { placed: 0, overflow: 0, badgeX: 0, badgeY: 0 });
    expect(rectOf(edge[0]).x).toBeGreaterThanOrEqual(4);
  });
});

describe('fade zones and taps (SPEC §7.6, §4.10)', () => {
  it('labels over a control circle, the bag, the cluster hull or the top HUD band fade; open ground does not', () => {
    for (const c of ZONES.circles) expect(rectInZones(c.x - 10, c.y - 6, 20, 12, ZONES), `circle at ${c.x},${c.y}`).toBe(true);
    expect(rectInZones(400, 20, 80, 17, ZONES)).toBe(true);
    expect(rectInZones(380, 180, 90, 17, ZONES)).toBe(false);
    // Centre of the button cluster (between the buttons) counts as inside the hull.
    const cl = ZONES.circles.filter((c) => c.group === 'cluster');
    const cx = cl.reduce((a, c) => a + c.x, 0) / cl.length, cy = cl.reduce((a, c) => a + c.y, 0) / cl.length;
    expect(rectInZones(cx - 2, cy - 2, 4, 4, ZONES)).toBe(true);
    expect(pointInZones(426, 200, ZONES)).toBe(false);
  });

  it('a label hit area is at least 44 × 44 pt; the item circle is 56 pt across', () => {
    expect(labelHitDist2(100, 100 + HIT_MIN_PT / 2 - 1 - 8.5, 60, 100 - 8.5, 80, 17)).toBeGreaterThanOrEqual(0);
    expect(labelHitDist2(100, 100 + HIT_MIN_PT / 2 + 1, 60, 100 - 8.5, 80, 17)).toBe(-1);
    // Narrow label (+N badge): still 44 pt wide.
    expect(labelHitDist2(100 + 21, 100, 95, 92, 10, 16)).toBeGreaterThanOrEqual(0);
    expect(circleHitDist2(100 + HIT_CIRCLE_D / 2 - 0.5, 100, 100, 100)).toBeGreaterThanOrEqual(0);
    expect(circleHitDist2(100 + HIT_CIRCLE_D / 2 + 0.5, 100, 100, 100)).toBe(-1);
  });

  it('while sealed only items ≤ 3 u from the hero are tappable; outside encounters any item of the room', () => {
    const r = SEALED_HIT_RANGE_U;
    expect(tappable(true, (r - 0.01) ** 2, true)).toBe(true);
    expect(tappable(true, (r + 0.01) ** 2, true)).toBe(false);
    expect(tappable(false, 400, true)).toBe(true);
    expect(tappable(false, 0, false)).toBe(false);
  });
});
