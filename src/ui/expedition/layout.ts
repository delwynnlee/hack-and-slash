/**
 * Thumb-column layouts of the Inc 2 menus (SPEC §7.1, §7.2, §7.9): the Chapel, the Forge, the stairs summary (with its
 * "Leave it?" step) and the floor map. Pure rectangle maths like `ui/items/layout.ts` (the inventory), tested DOM-free
 * in tests/ui-chapel.test.ts, tests/ui-forge.test.ts, tests/ui-stairs.test.ts and tests/ui-floormap.test.ts at
 * 874 × 402 and 852 × 393, both hands: every control inside the thumb column (the 380 pt beside the thumb-side inset),
 * ≥ 44 × 44 pt, no overlaps, nothing below the usable bottom; the far side holds read-only content only.
 *
 * Right-handed at 874 × 402 (thumb column x 432–812, usable bottom 381; 852 × 393: x 413–793, bottom 372):
 *
 *   Chapel                                           | thumb column
 *    far side: hero card (read-only), wallet,        |  row 1 (y 4–48): "Chapel" eyebrow · [Title 88]
 *    footer: last expedition (clipped flow);         |  Continue 376 × 56 (only with a saved expedition)
 *    save-health row pinned at the bottom (22 pt)    |
 *                                                    |  "Descent" label · picker I–V (5 × 72 × 60, gap 4)
 *                                                    |  Descend 376 × 56
 *                                                    |  [Inventory 186] [Forge 186] × 48   (bottom − 4)
 *   Forge                                            |
 *    far side: wallet · detail (before / after,      |  row 1: [Salvage 88][Enhance 88] · [Bag 56][Worn 56] · [✕ 44]
 *    cost, cost ladder, salvage preview)             |  grid 8 × 5 at pitch 44 (y 54–274, the inventory's)
 *                                                    |  action bar y 280–332: [Select junk 92][All Commons 92][Salvage 184]
 *                                                    |                     or [Enhance 376]; status line below
 *   Stairs / "Leave it?"                             |
 *    far side + column top: the summary (read-only)  |  Descend / Go back 376 × 56;  Rest / Leave it 376 × 52 (bottom − 4)
 *   Floor map                                        |
 *    the map (read-only, both sides)                 |  [✕ 44] row 1, outer end
 *
 * Left-handed mirrors every rect; a row of buttons keeps its reading order (Descent I stays leftmost, Inventory before
 * Forge, the tabs Salvage · Enhance), as the inventory's chips do.
 */
import { INV, type Insets, type Rect } from '../items/layout';

export type { Insets, Rect };

export interface MenuLayoutInput { width: number; height: number; safe: Insets; leftHanded: boolean }

/** Shared frame of every thumb-column menu. */
export interface MenuFrame {
  width: number;
  height: number;
  leftHanded: boolean;
  /** Usable bottom (height − bottom inset). */
  bottom: number;
  thumb: Rect;
  far: Rect;
}

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** Chapel constants (pt). */
export const CHAPEL = {
  TOP: 4,
  ROW1_H: 44,
  BACK_W: 88,
  ROW_W: 376,
  PRIMARY_H: 56,
  PICK_W: 72,
  PICK_H: 60,
  PICK_GAP: 4,
  LABEL_H: 16,
  PAIR_W: 186,
  PAIR_H: 48,
  PAIR_GAP: 4,
  GAP: 8,
  BOTTOM_MARGIN: 4,
  /** Far side: the hero card's height; the footer takes the rest down to the save-health row. */
  HERO_H: 196,
  /**
   * Far side: the save-health row ("Not saved" seal, SPEC §7.13), pinned at the bottom OUTSIDE the footer's clipped
   * flow (review fix: a long arrival notice pushed the seal out of the footer's overflow-hidden box).
   */
  SAVE_H: 22,
  SAVE_GAP: 4,
} as const;

/** Forge constants (pt). Row 1 = 88 + 2 + 88 + 6 + 56 + 2 + 56 + 6 + 44 = 348 pt. */
export const FORGE = {
  TAB_W: 88,
  TAB_GAP: 2,
  VIEW_W: 56,
  GROUP_GAP: 6,
  CLOSE_W: 44,
  SELECT_W: 92,
  SALVAGE_W: 184,
  BAR_GAP: 4,
} as const;

/** Stairs constants (pt). */
export const STAIRS = { PRIMARY_H: 56, SECONDARY_H: 52, ROW_W: 376, GAP: 8, BOTTOM_MARGIN: 4 } as const;

function frameOf(width: number, height: number, safe: Insets, leftHanded: boolean): MenuFrame {
  const bottom = height - safe.bottom;
  const colRight = width - safe.right;
  const thumb = rect(colRight - INV.COLUMN, safe.top, INV.COLUMN, bottom - safe.top);
  const far = rect(safe.left, safe.top, Math.max(0, thumb.x - INV.FAR_GAP - safe.left), bottom - safe.top);
  return { width, height, leftHanded, bottom, thumb, far };
}

const mirror = (r: Rect, width: number): Rect => ({ x: width - r.x - r.w, y: r.y, w: r.w, h: r.h });

/**
 * Mirror a row of rects (built left to right in index order) keeping its reading order: the row's mirrored span,
 * re-packed from its left edge in index order with the original gaps (index 0 stays leftmost).
 */
function mirrorRow(row: readonly Rect[], width: number): Rect[] {
  if (row.length === 0) return [];
  let x = Math.min(...row.map((r) => mirror(r, width).x));
  return row.map((r, i) => {
    const out = { x, y: r.y, w: r.w, h: r.h };
    const next = row[i + 1];
    if (next) x += r.w + (next.x - (r.x + r.w));
    return out;
  });
}

/** The right-handed layout computed with the insets swapped, then mirrored (rows keep their reading order). */
function handed<T extends MenuFrame>(input: MenuLayoutInput, build: (width: number, height: number, safe: Insets) => T, rows: readonly (keyof T)[]): T {
  const { width, height, safe, leftHanded } = input;
  if (!leftHanded) return build(width, height, safe);
  const r = build(width, height, { top: safe.top, bottom: safe.bottom, left: safe.right, right: safe.left });
  const out: Record<string, unknown> = { ...(r as object), leftHanded: true };
  for (const key of Object.keys(r) as (keyof T & string)[]) {
    const v = r[key] as unknown;
    if (rows.includes(key) && Array.isArray(v)) out[key] = mirrorRow(v as Rect[], width);
    else if (Array.isArray(v)) out[key] = (v as Rect[]).map((x) => mirror(x, width));
    else if (v && typeof v === 'object' && 'x' in (v as object) && 'w' in (v as object)) out[key] = mirror(v as Rect, width);
  }
  return out as T;
}

// ───────────────────────────── Chapel (SPEC §7.2) ─────────────────────────────

export interface ChapelLayout extends MenuFrame {
  /** Row 1: the read-only "Chapel" eyebrow (inner part of the row) and Title (back) at the column's outer end. */
  eyebrow: Rect;
  back: Rect;
  /** Continue (56 pt primary), shown only with a saved expedition. */
  cont: Rect;
  /** "Descent" label (read-only) above the picker. */
  pickerLabel: Rect;
  /** Descents I–V in reading order. */
  descents: Rect[];
  /** Descend (56 pt primary). */
  descend: Rect;
  /** Inventory · Forge (reading order). */
  pair: Rect[];
  /** Far side: the hero card (top), the footer (notice, last expedition) and the save-health row at the usable bottom. */
  hero: Rect;
  footer: Rect;
  save: Rect;
}

function chapelRight(width: number, height: number, safe: Insets): ChapelLayout {
  const f = frameOf(width, height, safe, false);
  const top = safe.top + CHAPEL.TOP;
  const x0 = f.thumb.x + (INV.COLUMN - CHAPEL.ROW_W) / 2;
  const back = rect(x0 + CHAPEL.ROW_W - CHAPEL.BACK_W, top, CHAPEL.BACK_W, CHAPEL.ROW1_H);
  const eyebrow = rect(x0, top, CHAPEL.ROW_W - CHAPEL.BACK_W - CHAPEL.GAP, CHAPEL.ROW1_H);
  const base = f.bottom - CHAPEL.BOTTOM_MARGIN;
  const pairY = base - CHAPEL.PAIR_H;
  const pair = [rect(x0, pairY, CHAPEL.PAIR_W, CHAPEL.PAIR_H), rect(x0 + CHAPEL.PAIR_W + CHAPEL.PAIR_GAP, pairY, CHAPEL.PAIR_W, CHAPEL.PAIR_H)];
  const descend = rect(x0, pairY - CHAPEL.GAP - CHAPEL.PRIMARY_H, CHAPEL.ROW_W, CHAPEL.PRIMARY_H);
  const pickY = descend.y - CHAPEL.GAP - CHAPEL.PICK_H;
  const descents = Array.from({ length: 5 }, (_, i) => rect(x0 + i * (CHAPEL.PICK_W + CHAPEL.PICK_GAP), pickY, CHAPEL.PICK_W, CHAPEL.PICK_H));
  const pickerLabel = rect(x0, pickY - 2 - CHAPEL.LABEL_H, CHAPEL.ROW_W, CHAPEL.LABEL_H);
  // Continue sits above the picker; on a short screen it never climbs into row 1.
  const contY = Math.max(top + CHAPEL.ROW1_H + CHAPEL.GAP, pickerLabel.y - CHAPEL.GAP - CHAPEL.PRIMARY_H);
  const cont = rect(x0, contY, CHAPEL.ROW_W, CHAPEL.PRIMARY_H);
  const save = rect(f.far.x, base - CHAPEL.SAVE_H, f.far.w, CHAPEL.SAVE_H);
  const hero = rect(f.far.x, top, f.far.w, Math.min(CHAPEL.HERO_H, Math.max(0, save.y - CHAPEL.SAVE_GAP - top)));
  const footerTop = hero.y + hero.h + CHAPEL.GAP;
  const footer = rect(f.far.x, footerTop, f.far.w, Math.max(0, save.y - CHAPEL.SAVE_GAP - footerTop));
  return { ...f, eyebrow, back, cont, pickerLabel, descents, descend, pair, hero, footer, save };
}

/** The Chapel layout for a viewport (left-handed: mirrored; the picker and the pair keep their reading order). */
export function chapelLayout(input: MenuLayoutInput): ChapelLayout {
  return handed(input, chapelRight, ['descents', 'pair']);
}

/** Every Chapel control with an id (`cont` only when a saved expedition shows Continue). */
export function chapelControls(l: ChapelLayout, withContinue: boolean): { id: string; r: Rect }[] {
  const out: { id: string; r: Rect }[] = [{ id: 'back', r: l.back }];
  if (withContinue) out.push({ id: 'continue', r: l.cont });
  l.descents.forEach((r, i) => out.push({ id: `descent:${i + 1}`, r }));
  out.push({ id: 'descend', r: l.descend }, { id: 'inventory', r: l.pair[0] }, { id: 'forge', r: l.pair[1] });
  return out;
}

// ───────────────────────────── Forge (SPEC §7.9) ─────────────────────────────

export interface ForgeLayout extends MenuFrame {
  /** Row 1: tabs Salvage · Enhance (reading order), the Bag · Worn view toggle (reading order), ✕. */
  tabs: Rect[];
  views: Rect[];
  close: Rect;
  /** The item grid (the inventory's 8 × 5 at pitch 44) and its 40 pitch squares (row-major, reading order). */
  grid: Rect;
  cells: Rect[];
  /** Salvage tab action bar: Select junk · All Commons · Salvage (reading order). */
  salvageBar: Rect[];
  /** Enhance tab: one 376 pt button. */
  enhance: Rect;
  status: Rect;
  /** Far side: wallet (top) and detail (before / after, cost, ladder, salvage preview). */
  wallet: Rect;
  detail: Rect;
}

function forgeRight(width: number, height: number, safe: Insets): ForgeLayout {
  const f = frameOf(width, height, safe, false);
  const top = safe.top + INV.TOP;
  const row1W = 2 * FORGE.TAB_W + FORGE.TAB_GAP + FORGE.GROUP_GAP + 2 * FORGE.VIEW_W + FORGE.TAB_GAP + FORGE.GROUP_GAP + FORGE.CLOSE_W;
  let x = f.thumb.x + (INV.COLUMN - row1W) / 2;
  const tabs = [rect(x, top, FORGE.TAB_W, INV.ROW1_H), rect(x + FORGE.TAB_W + FORGE.TAB_GAP, top, FORGE.TAB_W, INV.ROW1_H)];
  x += 2 * FORGE.TAB_W + FORGE.TAB_GAP + FORGE.GROUP_GAP;
  const views = [rect(x, top, FORGE.VIEW_W, INV.ROW1_H), rect(x + FORGE.VIEW_W + FORGE.TAB_GAP, top, FORGE.VIEW_W, INV.ROW1_H)];
  x += 2 * FORGE.VIEW_W + FORGE.TAB_GAP + FORGE.GROUP_GAP;
  const close = rect(x, top, FORGE.CLOSE_W, INV.ROW1_H);
  const gridW = INV.COLS * INV.PITCH, gridH = INV.ROWS * INV.PITCH;
  const gx = f.thumb.x + (INV.COLUMN - gridW) / 2, gy = safe.top + INV.GRID_TOP;
  const grid = rect(gx, gy, gridW, gridH);
  const cells: Rect[] = [];
  for (let r = 0; r < INV.ROWS; r++) for (let c = 0; c < INV.COLS; c++) cells.push(rect(gx + c * INV.PITCH, gy + r * INV.PITCH, INV.PITCH, INV.PITCH));
  const by = safe.top + INV.BAR_TOP;
  const bx = f.thumb.x + (INV.COLUMN - CHAPEL.ROW_W) / 2;
  const salvageBar = [
    rect(bx, by, FORGE.SELECT_W, INV.BAR_H),
    rect(bx + FORGE.SELECT_W + FORGE.BAR_GAP, by, FORGE.SELECT_W, INV.BAR_H),
    rect(bx + 2 * (FORGE.SELECT_W + FORGE.BAR_GAP), by, FORGE.SALVAGE_W, INV.BAR_H),
  ];
  const enhance = rect(bx, by, CHAPEL.ROW_W, INV.BAR_H);
  const statusTop = safe.top + INV.STATUS_TOP;
  const status = rect(f.thumb.x + 2, statusTop, INV.COLUMN - 4, Math.max(0, Math.min(36, f.bottom - 2 - statusTop)));
  const wallet = rect(f.far.x, top, f.far.w, INV.WALLET_H);
  const detailTop = safe.top + INV.DETAIL_TOP;
  const detail = rect(f.far.x, detailTop, f.far.w, Math.max(0, f.bottom - 4 - detailTop));
  return { ...f, tabs, views, close, grid, cells, salvageBar, enhance, status, wallet, detail };
}

/** The Forge layout (left-handed: mirrored; tabs, views, the salvage bar and the grid keep their reading order). */
export function forgeLayout(input: MenuLayoutInput): ForgeLayout {
  const l = handed(input, forgeRight, ['tabs', 'views', 'salvageBar']);
  if (!input.leftHanded) return l;
  // Grid cells: index 0 stays the top-left cell (reading order) inside the mirrored grid box.
  const cells: Rect[] = [];
  for (let r = 0; r < INV.ROWS; r++) for (let c = 0; c < INV.COLS; c++) cells.push(rect(l.grid.x + c * INV.PITCH, l.grid.y + r * INV.PITCH, INV.PITCH, INV.PITCH));
  return { ...l, cells };
}

/** Every Forge control shown on `tab` with an id. */
export function forgeControls(l: ForgeLayout, tab: 'salvage' | 'enhance'): { id: string; r: Rect }[] {
  const out: { id: string; r: Rect }[] = [
    { id: 'tab:salvage', r: l.tabs[0] }, { id: 'tab:enhance', r: l.tabs[1] },
    { id: 'view:bag', r: l.views[0] }, { id: 'view:worn', r: l.views[1] }, { id: 'close', r: l.close },
  ];
  l.cells.forEach((r, i) => out.push({ id: `cell:${i}`, r }));
  if (tab === 'salvage') {
    out.push({ id: 'selectJunk', r: l.salvageBar[0] }, { id: 'selectCommons', r: l.salvageBar[1] }, { id: 'salvage', r: l.salvageBar[2] });
  } else out.push({ id: 'enhance', r: l.enhance });
  return out;
}

// ───────────────────────────── Stairs summary and "Leave it?" (SPEC §1.4, §7.2) ─────────────────────────────

export interface StairsLayout extends MenuFrame {
  /** Descend (summary) / Go back ("Leave it?"): 56 pt primary. */
  primary: Rect;
  /** Rest at the Chapel (summary) / Leave it ("Leave it?"): 52 pt, at the bottom of the column. */
  secondary: Rect;
  /** Read-only summary card: the far side plus the column above the buttons. */
  card: Rect;
  /** Read-only text above the buttons inside the thumb column (the "Leave it?" question, the floor name). */
  note: Rect;
}

function stairsRight(width: number, height: number, safe: Insets): StairsLayout {
  const f = frameOf(width, height, safe, false);
  const top = safe.top + CHAPEL.TOP;
  const x0 = f.thumb.x + (INV.COLUMN - STAIRS.ROW_W) / 2;
  const base = f.bottom - STAIRS.BOTTOM_MARGIN;
  const secondary = rect(x0, base - STAIRS.SECONDARY_H, STAIRS.ROW_W, STAIRS.SECONDARY_H);
  const primary = rect(x0, secondary.y - STAIRS.GAP - STAIRS.PRIMARY_H, STAIRS.ROW_W, STAIRS.PRIMARY_H);
  const note = rect(x0, top, STAIRS.ROW_W, Math.max(0, primary.y - STAIRS.GAP - top));
  const card = rect(f.far.x, top, f.far.w, Math.max(0, base - top));
  return { ...f, primary, secondary, card, note };
}

export function stairsLayout(input: MenuLayoutInput): StairsLayout {
  return handed(input, stairsRight, []);
}

export function stairsControls(l: StairsLayout): { id: string; r: Rect }[] {
  return [{ id: 'primary', r: l.primary }, { id: 'secondary', r: l.secondary }];
}

// ───────────────────────────── Floor map (SPEC §7.2) ─────────────────────────────

export interface FloorMapLayout extends MenuFrame {
  /** ✕ (back to the pause menu) at the outer end of row 1 of the thumb column. */
  close: Rect;
  /** Title row (read-only): floor name and Descent, beside ✕. */
  title: Rect;
  /** The map box (read-only), both sides, below row 1. */
  map: Rect;
}

function floorMapRight(width: number, height: number, safe: Insets): FloorMapLayout {
  const f = frameOf(width, height, safe, false);
  const top = safe.top + CHAPEL.TOP;
  const x0 = f.thumb.x + (INV.COLUMN - CHAPEL.ROW_W) / 2;
  const close = rect(x0 + CHAPEL.ROW_W - INV.CLOSE_W, top, INV.CLOSE_W, INV.ROW1_H);
  const title = rect(f.far.x, top, close.x - CHAPEL.GAP - f.far.x, INV.ROW1_H);
  const mapTop = top + INV.ROW1_H + CHAPEL.GAP;
  const map = rect(f.far.x, mapTop, close.x + close.w - f.far.x, Math.max(0, f.bottom - 4 - mapTop));
  return { ...f, close, title, map };
}

export function floorMapLayout(input: MenuLayoutInput): FloorMapLayout {
  return handed(input, floorMapRight, []);
}
