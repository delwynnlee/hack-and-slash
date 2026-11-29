/**
 * Ground-loot labels: text, truncation, placement, fade zones and tap hit-testing (pure, DOM-free; tested by
 * tests/render-loot-layout.test.ts). Owner: stream D. LootLayer.ts draws what this module decides.
 *
 * Rules (SPEC §7.6, §4.10):
 *  - Text: the item's title ("<prefix> <base> <suffix>" for Magic, the base name for Common / Rare, the
 *    named item's name, "Veiled relic" for a veiled Legendary / Mythic). Labels are ≤ 150 pt wide; a title
 *    that does not fit keeps the BASE NAME FIRST, then as many affix words as fit, and ends with the ASCII
 *    "..." (the bitmap font has no "…", "·" or "–"). Compact labels (Rare+ during a sealed encounter) show
 *    the frame shape and the base name only.
 *  - During a sealed encounter only Rare+ labels (compact); after the clear every unfiltered label.
 *  - Placement in priority order (rarity, then distance to the hero), ≤ 3 upward nudges of label height
 *    + 2 pt to avoid earlier labels, at most 12 labels, then a "+N" badge.
 *  - A label inside a control hull (visual radius + pad, or the larger touch hit radius: a touch there is the
 *    control's) or the top HUD band is drawn at 30 % and is not hit-testable there.
 *  - Taps: the label rect inflated to ≥ 44 pt (both axes), or a 56 pt circle around the item; during a
 *    sealed encounter only items ≤ 3 u from the hero, otherwise any item of the current room.
 *
 * Width model: `textWidth` is a conservative per-character advance table of the label font (Georgia bold,
 * installed at 22 px with letter spacing 1, drawn at 12 or 15 pt). The truncation uses it, so the same
 * strings come out in tests and on the device; the plate is then sized to the drawn BitmapText.
 */
import { AFFIXES } from '../../content/items/affixes';
import { BASES } from '../../content/items/bases';
import { NAMED } from '../../content/items/named';
import { VEILED_TITLE } from '../../content/items/names';
import type { ItemInstance } from '../../sim/items/types';
import type { Rarity } from '../../sim/types';
import { isRarePlus, RARITY_STYLE } from './style';

export type LabelSize = 'standard' | 'large';
export type LabelMode = 'full' | 'compact';

/** Label font size in points (Settings.lootLabels). */
export const LABEL_PT: Readonly<Record<LabelSize, number>> = { standard: 12, large: 15 };
/** Widest label plate (points). */
export const LABEL_MAX_W = 150;
/** The label's bottom edge sits this far above the item's ground point (points). */
export const LABEL_ANCHOR_UP = 18;
/** Labels shown at once; the rest are counted in the "+N" badge. */
export const LABEL_MAX = 12;
/** Upward nudges tried when a label would overlap an earlier one. */
export const LABEL_NUDGES = 3;
/** Gap added to the label height per nudge (points). */
export const LABEL_NUDGE_GAP = 2;
/** Opacity of a label inside a control hull or HUD band. */
export const LABEL_FADED_ALPHA = 0.3;
/** Plate padding: left (before the shape), shape size, gap shape → text, right padding (points). */
export const PLATE_PAD_L = 4;
export const SHAPE_PT = 10;
export const SHAPE_GAP = 3;
export const PLATE_PAD_R = 6;
/** Plate height = font size + this (points). */
export const PLATE_PAD_Y = 5;
/** Recompute placement when the camera moved more than this (points). */
export const RELAYOUT_MOVE_PT = 4;
/** Minimum hit extent of a label (points, both axes) and the item circle diameter. */
export const HIT_MIN_PT = 44;
export const HIT_CIRCLE_D = 56;
/** During a sealed encounter only items this close to the hero (world units) are tappable. */
export const SEALED_HIT_RANGE_U = 3;
/** ASCII truncation mark. */
export const ELLIPSIS = '...';

// ───────────────────────────── width model ─────────────────────────────

/** Advance widths in em of the label font (Georgia bold), conservative; unknown characters use 0.8. */
const ADV: Record<string, number> = {
  A: 0.76, B: 0.73, C: 0.7, D: 0.8, E: 0.7, F: 0.65, G: 0.78, H: 0.88, I: 0.43, J: 0.55, K: 0.78, L: 0.65, M: 0.97,
  N: 0.82, O: 0.8, P: 0.68, Q: 0.8, R: 0.76, S: 0.62, T: 0.68, U: 0.8, V: 0.74, W: 1.05, X: 0.76, Y: 0.7, Z: 0.66,
  a: 0.58, b: 0.62, c: 0.51, d: 0.63, e: 0.55, f: 0.38, g: 0.56, h: 0.65, i: 0.34, j: 0.32, k: 0.62, l: 0.33, m: 0.97,
  n: 0.66, o: 0.6, p: 0.63, q: 0.62, r: 0.48, s: 0.48, t: 0.38, u: 0.66, v: 0.56, w: 0.82, x: 0.57, y: 0.55, z: 0.5,
  ' ': 0.26, '.': 0.3, ',': 0.3, ':': 0.32, ';': 0.32, '!': 0.36, '?': 0.5, '+': 0.62, '-': 0.38, '%': 0.86,
  '/': 0.42, '(': 0.42, ')': 0.42, "'": 0.27, '"': 0.46, '&': 0.8,
};
/** The installed font's letter spacing (1 px at 22 px) in em, plus a 4 % safety margin on every glyph. */
const SPACING_EM = 1 / 22;
const SAFETY = 1.04;

/**
 * Measured advances (em, spacing included) of the font actually installed on this device, set once by LootLayer
 * from the BitmapFont (Georgia bold on iOS; another serif elsewhere). Null = the static table above (tests, and
 * the fallback). Truncation only ever removes characters and appends ".", so the drawable-charset guarantee of
 * the tests holds for any width model; only where the "..." falls may differ between devices.
 */
let measured: Readonly<Record<string, number>> | null = null;
const MEASURED_SAFETY = 1.02;

export function setLabelFontMetrics(table: Readonly<Record<string, number>> | null): void { measured = table; }

/** Estimated drawn width (points) of `s` in the label font at `pt` points. */
export function textWidth(s: string, pt: number): number {
  let em = 0;
  if (measured) {
    for (const c of s) em += measured[c] ?? 0.8;
    return em * pt * MEASURED_SAFETY;
  }
  for (const c of s) em += (c >= '0' && c <= '9' ? 0.62 : ADV[c] ?? 0.8) + SPACING_EM;
  return em * pt * SAFETY;
}

/** Widest text that fits a plate of LABEL_MAX_W. */
export function maxTextWidth(): number { return LABEL_MAX_W - PLATE_PAD_L - SHAPE_PT - SHAPE_GAP - PLATE_PAD_R; }

/** Plate width for a text width. */
export function plateWidth(textW: number): number { return Math.min(LABEL_MAX_W, PLATE_PAD_L + SHAPE_PT + SHAPE_GAP + textW + PLATE_PAD_R); }
/** Plate height for a font size. */
export function plateHeight(pt: number): number { return pt + PLATE_PAD_Y; }

// ───────────────────────────── text ─────────────────────────────

const baseById = new Map(BASES.map((b) => [b.id, b] as const));
const affixById = new Map(AFFIXES.map((a) => [a.id, a] as const));
const namedById = new Map(NAMED.map((n) => [n.id, n] as const));

/** The pieces of an item's title (mirrors sim/items/describe.ts `itemTitle`; the test checks parity). */
export interface LabelParts { prefix: string | null; base: string; suffix: string | null; whole: string | null }

export function labelParts(item: ItemInstance): LabelParts {
  if (item.veiled) return { prefix: null, base: VEILED_TITLE, suffix: null, whole: VEILED_TITLE };
  const named = item.namedId ? namedById.get(item.namedId) : undefined;
  const def = baseById.get(item.baseId);
  const base = def ? def.names[item.baseTier - 1] : item.baseId;
  if (named) return { prefix: null, base, suffix: null, whole: named.name };
  if (item.rarity !== 'magic') return { prefix: null, base, suffix: null, whole: null };
  let prefix: string | null = null, suffix: string | null = null;
  for (const a of item.affixes) {
    const f = affixById.get(a.family);
    if (!f) continue;
    if (f.kind === 'prefix' && prefix === null) prefix = f.name;
    if (f.kind === 'suffix' && suffix === null) suffix = f.name;
  }
  return { prefix, base, suffix, whole: null };
}

/** The untruncated title (equals `itemTitle(item)`). */
export function fullTitle(p: LabelParts): string {
  if (p.whole !== null) return p.whole;
  return [p.prefix, p.base, p.suffix].filter((s): s is string => !!s).join(' ');
}

/**
 * Cut `s` to fit `maxW` (points) with a trailing "...", never splitting inside the ellipsis. `force`: always end
 * in "..." (the caller dropped words after `s`).
 */
export function truncateChars(s: string, maxW: number, pt: number, force = false): string {
  if (!force && textWidth(s, pt) <= maxW) return s;
  if (force && textWidth(s + ELLIPSIS, pt) <= maxW) return s + ELLIPSIS;
  let n = s.length;
  while (n > 0 && textWidth(s.slice(0, n).trimEnd() + ELLIPSIS, pt) > maxW) n--;
  return n > 0 ? s.slice(0, n).trimEnd() + ELLIPSIS : ELLIPSIS;
}

/**
 * Fit a title into `maxW`: the whole title when it fits; otherwise the base name first, then as many words
 * of the suffix and then the prefix as fit, ending in "..."; a base name that alone does not fit is cut
 * character by character. Named items and "Veiled relic" are cut by characters.
 */
export function fitTitle(p: LabelParts, maxW: number, pt: number): string {
  const full = fullTitle(p);
  if (textWidth(full, pt) <= maxW) return full;
  if (p.whole !== null) return truncateChars(p.whole, maxW, pt);
  if (textWidth(p.base + ELLIPSIS, pt) > maxW) return truncateChars(p.base, maxW, pt, true);
  let acc = p.base;
  const rest = [...(p.suffix ? p.suffix.split(' ') : []), ...(p.prefix ? p.prefix.split(' ') : [])];
  for (const w of rest) {
    const next = `${acc} ${w}`;
    if (textWidth(next + ELLIPSIS, pt) > maxW) break;
    acc = next;
  }
  return acc + ELLIPSIS;
}

/** Label mode of an item: compact Rare+ while sealed, full after the clear (null = no label). */
export function labelMode(rarity: Rarity, sealed: boolean): LabelMode | null {
  if (!sealed) return 'full';
  return isRarePlus(rarity) ? 'compact' : null;
}

/** The exact string LootLayer draws for an item. */
export function labelText(item: ItemInstance, mode: LabelMode, size: LabelSize = 'standard'): string {
  const pt = LABEL_PT[size];
  const p = labelParts(item);
  if (mode === 'compact') return item.veiled ? truncateChars(VEILED_TITLE, maxTextWidth(), pt) : truncateChars(p.base, maxTextWidth(), pt);
  return fitTitle(p, maxTextWidth(), pt);
}

/** Label priority (higher first): rarity rank. */
export function rarityRank(r: Rarity): number { return RARITY_STYLE[r].rank; }

// ───────────────────────────── placement ─────────────────────────────

export interface Rect { x: number; y: number; w: number; h: number }
/**
 * A screen circle (points) labels must keep out of; circles sharing a group are merged into their hull. `hit`: the
 * control's touch hit radius (camera.ts framingZonesFromLayout); labels fade inside max(r, hit), so no full-opacity
 * label overlaps a point TouchController gives to the control (fix round 2, UI-3).
 */
export interface ZoneCircle { x: number; y: number; r: number; group?: string; hit?: number }
/** Screen zones of the HUD: control circles (+ pad, with their hit radii) and the bottom of the top HUD band. */
export interface LabelZones { circles: readonly ZoneCircle[]; hudBottom: number; width: number; height: number }

/** One label candidate (filled by LootLayer each layout; reused, no allocation). */
export interface LabelSlot {
  gid: number;
  rank: number;
  /** Squared world distance to the hero. */
  dist2: number;
  /** Item ground point on screen (points). */
  sx: number;
  sy: number;
  w: number;
  h: number;
  /** Results: placed, nudge count, faded, final rect top-left (offset from the ground point). */
  placed: boolean;
  nudge: number;
  faded: boolean;
  dx: number;
  dy: number;
}

export function makeSlot(): LabelSlot {
  return { gid: 0, rank: 0, dist2: 0, sx: 0, sy: 0, w: 0, h: 0, placed: false, nudge: 0, faded: false, dx: 0, dy: 0 };
}

/** Sort comparator: rarity rank desc, then distance asc, then gid asc (deterministic). */
export function slotBefore(a: LabelSlot, b: LabelSlot): boolean {
  if (a.rank !== b.rank) return a.rank > b.rank;
  if (a.dist2 !== b.dist2) return a.dist2 < b.dist2;
  return a.gid < b.gid;
}

/** In-place insertion sort of slots[0..n) by `slotBefore` (n ≤ 64; no allocation). */
export function sortSlots(slots: LabelSlot[], n: number): void {
  for (let i = 1; i < n; i++) {
    const s = slots[i];
    let j = i - 1;
    while (j >= 0 && slotBefore(s, slots[j])) { slots[j + 1] = slots[j]; j--; }
    slots[j + 1] = s;
  }
}

function overlaps(ax: number, ay: number, aw: number, ah: number, b: LabelSlot): boolean {
  const bx = b.sx + b.dx, by = b.sy + b.dy;
  return ax < bx + b.w && ax + aw > bx && ay < by + b.h && ay + ah > by;
}

/** Horizontal offset that keeps a label of width w centred on sx but inside the viewport (4 pt margin). */
function clampDx(sx: number, w: number, viewW: number): number {
  const x = Math.max(4, Math.min(viewW - 4 - w, sx - w / 2));
  return x - sx;
}

export interface PlaceResult { placed: number; overflow: number; badgeX: number; badgeY: number }

/**
 * Place sorted slots[0..n): ≤ LABEL_MAX labels, each tried at its anchor and up to LABEL_NUDGES higher;
 * the rest go to the "+N" badge (anchored above the first unplaced item). Sets placed / nudge / dx / dy /
 * faded on every slot. `out` is reused.
 */
export function placeLabels(slots: LabelSlot[], n: number, zones: LabelZones, out: PlaceResult): PlaceResult {
  let placed = 0, firstUnplaced = -1;
  for (let i = 0; i < n; i++) {
    const s = slots[i];
    s.placed = false; s.faded = false; s.nudge = 0;
    s.dx = clampDx(s.sx, s.w, zones.width);
    if (placed < LABEL_MAX) {
      for (let k = 0; k <= LABEL_NUDGES; k++) {
        const dy = -LABEL_ANCHOR_UP - s.h - k * (s.h + LABEL_NUDGE_GAP);
        const x = s.sx + s.dx, y = s.sy + dy;
        let hit = false;
        for (let j = 0; j < i && !hit; j++) if (slots[j].placed && overlaps(x, y, s.w, s.h, slots[j])) hit = true;
        if (!hit) { s.placed = true; s.nudge = k; s.dy = dy; break; }
      }
    }
    if (s.placed) { placed++; s.faded = rectInZones(s.sx + s.dx, s.sy + s.dy, s.w, s.h, zones); }
    else if (firstUnplaced < 0) firstUnplaced = i;
  }
  out.placed = placed;
  out.overflow = n - placed;
  if (firstUnplaced >= 0) {
    const s = slots[firstUnplaced];
    out.badgeX = Math.max(4, Math.min(zones.width - 4, s.sx));
    out.badgeY = s.sy - LABEL_ANCHOR_UP;
  } else { out.badgeX = 0; out.badgeY = 0; }
  return out;
}

// ───────────────────────────── zones ─────────────────────────────

/** The button cluster's group name in camera.ts `framingZonesFromLayout` (merged into one hull). */
const CLUSTER_GROUP = 'cluster';

/** Fade radius of a zone circle: the visual radius + pad, or the touch hit radius where that is larger. */
function zoneRadius(c: ZoneCircle): number { return c.hit !== undefined && c.hit > c.r ? c.hit : c.r; }

function rectHitsCircle(x: number, y: number, w: number, h: number, c: ZoneCircle): boolean {
  const nx = Math.max(x, Math.min(x + w, c.x)), ny = Math.max(y, Math.min(y + h, c.y));
  const r = zoneRadius(c);
  return (nx - c.x) * (nx - c.x) + (ny - c.y) * (ny - c.y) < r * r;
}

/** Point inside the convex hull of a group's circle centres (the thumb sweeps the gaps between buttons). */
function inGroupHull(px: number, py: number, circles: readonly ZoneCircle[], group: string): boolean {
  // Gift-wrap-free test: the point is inside the hull iff it is not strictly on the outer side of some
  // supporting line through two centres with every other centre on one side. n ≤ 8, so O(n³) is fine.
  let n = 0;
  for (const c of circles) if (c.group === group) n++;
  if (n < 3) return false;
  for (const a of circles) {
    if (a.group !== group) continue;
    for (const b of circles) {
      if (b === a || b.group !== group) continue;
      let allLeft = true;
      for (const c of circles) {
        if (c.group !== group || c === a || c === b) continue;
        if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0) { allLeft = false; break; }
      }
      if (allLeft && (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x) < 0) return false;
    }
  }
  return true;
}

/** True when the rect touches a control circle, lies (partly) in a cluster hull, or overlaps the top HUD band. */
export function rectInZones(x: number, y: number, w: number, h: number, z: LabelZones): boolean {
  if (y < z.hudBottom) return true;
  for (const c of z.circles) if (rectHitsCircle(x, y, w, h, c)) return true;
  const g = CLUSTER_GROUP;
  return inGroupHull(x, y, z.circles, g) || inGroupHull(x + w, y, z.circles, g) || inGroupHull(x, y + h, z.circles, g)
    || inGroupHull(x + w, y + h, z.circles, g) || inGroupHull(x + w / 2, y + h / 2, z.circles, g);
}

/** True when a screen point lies in a control circle or the top HUD band. */
export function pointInZones(x: number, y: number, z: LabelZones): boolean {
  if (y < z.hudBottom) return true;
  for (const c of z.circles) {
    const r = zoneRadius(c);
    if ((x - c.x) * (x - c.x) + (y - c.y) * (y - c.y) < r * r) return true;
  }
  return false;
}

// ───────────────────────────── hit-testing ─────────────────────────────

/** Squared distance from (x, y) to a label rect inflated to ≥ HIT_MIN_PT on both axes, or −1 when outside. */
export function labelHitDist2(x: number, y: number, rx: number, ry: number, rw: number, rh: number): number {
  const w = Math.max(rw, HIT_MIN_PT), h = Math.max(rh, HIT_MIN_PT);
  const cx = rx + rw / 2, cy = ry + rh / 2;
  if (Math.abs(x - cx) > w / 2 || Math.abs(y - cy) > h / 2) return -1;
  return (x - cx) * (x - cx) + (y - cy) * (y - cy);
}

/** Squared distance from (x, y) to an item's screen point when inside its 56 pt circle, or −1. */
export function circleHitDist2(x: number, y: number, sx: number, sy: number): number {
  const d2 = (x - sx) * (x - sx) + (y - sy) * (y - sy);
  const r = HIT_CIRCLE_D / 2;
  return d2 <= r * r ? d2 : -1;
}

/** Whether an item may be tapped: in the current room, and ≤ 3 u from the hero while sealed. */
export function tappable(sealed: boolean, heroDist2: number, sameRoom: boolean): boolean {
  if (!sameRoom) return false;
  return !sealed || heroDist2 <= SEALED_HIT_RANGE_U * SEALED_HIT_RANGE_U;
}
