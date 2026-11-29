/**
 * Inventory layout (SPEC §7.1, §7.4): pure rectangle maths for the thumb-column layout, tested DOM-free in
 * tests/ui-inventory-layout.test.ts. The InventoryScreen positions every element from these rects (px = CSS pt).
 *
 * Right-handed at 874 × 402 (insets 62 / 62 / 21; 852 × 393 with 59 / 59 / 21 shifts the column to x 413–793):
 *
 *   far side: wallet, doll strip (10 buttons), detail       | thumb column (x 432–812), every other control
 *   (x 62–424)                                              |
 *    wallet                                       y 4–48    | row 1 (y 4–48): chips All · Weapons · Armour · Jewellery · Worn
 *    doll strip: 2 × 5 buttons, pitch 44          y 52–272  |                 (5 × 50) · Sort (56) · ✕ (44) = 370 pt
 *    detail 240 pt: tooltip (scrolls) · compare   y 52–377  | bag grid 8 × 5 at pitch 44 (352 × 220)     y 54–274
 *      (doll strip at the outer edge, detail beside it)     | action bar (52 pt, y 280–332): Primary 120 · Salvage 60 ·
 *                                                           |   Junk 60 · ★ 60 · Junk all 60 = 376 pt;  status line below
 *
 * Left-handed mirrors everything (thumb column at the left inset: 874 → x 62–442, 852 → x 59–439). Every
 * control lies inside the thumb column (`interactiveRects`) except the 10 doll squares (`dollRects`): since the
 * owner's Inc 1 iPhone session ("cannot tap on equipped item to view details") a worn item's square is a button
 * that shows its details. They sit at the screen edge of the far side, ≥ 240 pt (the detail panel) from the
 * thumb column, so they never crowd a thumb-column control; the Worn chip stays the one-handed way in.
 */

import type { EquipSlot } from '../../sim/items/types';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface InventoryLayoutInput { width: number; height: number; safe: Insets; leftHanded: boolean }

/** Doll strip squares, row-major 2 × 5: weapon offhand / helm amulet / chest belt / gloves boots / ring1 ring2. */
export const DOLL_ORDER: readonly EquipSlot[] = ['weapon', 'offhand', 'helm', 'amulet', 'chest', 'belt', 'gloves', 'boots', 'ring1', 'ring2'];

/** Chip ids of row 1, in display order. */
export const CHIP_IDS = ['all', 'weapons', 'armour', 'jewellery', 'worn'] as const;
export type ChipId = (typeof CHIP_IDS)[number];

/** Layout constants (SPEC §7.1, §7.4), all in points. */
export const INV = {
  /** Thumb column width beside the thumb-side inset. */
  COLUMN: 380,
  /** Grid pitch: a 42 pt cell plus a 2 pt gap; each cell's hit target is its full pitch square. */
  PITCH: 44,
  CELL: 42,
  COLS: 8,
  ROWS: 5,
  /** Menus keep a 4 pt top margin. */
  TOP: 4,
  ROW1_H: 44,
  CHIP_W: 50,
  CHIP_GAP: 2,
  SORT_W: 56,
  CLOSE_W: 44,
  ROW1_GAP: 6,
  GRID_TOP: 54,
  BAR_TOP: 280,
  BAR_H: 52,
  PRIMARY_W: 120,
  SMALL_W: 60,
  RING_W: 58,
  BAR_GAP: 4,
  STATUS_TOP: 336,
  /** Gap between the far side and the thumb column. */
  FAR_GAP: 8,
  WALLET_H: 44,
  DOLL_COLS: 2,
  DOLL_ROWS: 5,
  DOLL_TOP: 52,
  DOLL_GAP: 10,
  DETAIL_W: 240,
  DETAIL_TOP: 52,
  /** Detail bottom at 874 × 402 (377); never below the usable bottom − 4. */
  DETAIL_BOTTOM: 377,
} as const;

export interface InventoryLayout {
  width: number;
  height: number;
  leftHanded: boolean;
  /** Usable bottom (height − bottom inset). */
  bottom: number;
  thumb: Rect;
  far: Rect;
  chips: Rect[];
  sort: Rect;
  close: Rect;
  /** The 8 × 5 grid's bounding box and its 40 pitch squares (row-major). */
  grid: Rect;
  cells: Rect[];
  /** Action bar; `ring1` / `ring2` replace `primary` (same 120 pt) for a ring. */
  primary: Rect;
  ring1: Rect;
  ring2: Rect;
  salvage: Rect;
  junk: Rect;
  favourite: Rect;
  junkAll: Rect;
  /** Read-only status line (reasons, "Equipped …") under the action bar, inside the thumb column. */
  status: Rect;
  wallet: Rect;
  /** The 2 × 5 doll strip and its 10 squares (row-major: weapon offhand / helm amulet / chest belt / gloves boots / ring1 ring2). */
  doll: Rect;
  dollCells: Rect[];
  detail: Rect;
}

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** Right-handed layout for the given insets (the left-handed one is this, mirrored, with the insets swapped). */
function rightHanded(width: number, height: number, safe: Insets): InventoryLayout {
  const bottom = height - safe.bottom;
  const top = safe.top + INV.TOP;
  const colRight = width - safe.right;
  const thumb = rect(colRight - INV.COLUMN, safe.top, INV.COLUMN, bottom - safe.top);
  const farX = safe.left;
  const far = rect(farX, safe.top, Math.max(0, thumb.x - INV.FAR_GAP - farX), bottom - safe.top);

  // Row 1: chips · Sort · ✕ (370 pt), centred in the column.
  const row1W = CHIP_IDS.length * INV.CHIP_W + (CHIP_IDS.length - 1) * INV.CHIP_GAP + INV.ROW1_GAP + INV.SORT_W + INV.ROW1_GAP + INV.CLOSE_W;
  let x = thumb.x + (INV.COLUMN - row1W) / 2;
  const chips: Rect[] = [];
  for (let i = 0; i < CHIP_IDS.length; i++) {
    chips.push(rect(x, top, INV.CHIP_W, INV.ROW1_H));
    x += INV.CHIP_W + (i < CHIP_IDS.length - 1 ? INV.CHIP_GAP : INV.ROW1_GAP);
  }
  const sort = rect(x, top, INV.SORT_W, INV.ROW1_H);
  x += INV.SORT_W + INV.ROW1_GAP;
  const close = rect(x, top, INV.CLOSE_W, INV.ROW1_H);

  // Bag grid 8 × 5 at pitch 44, centred.
  const gridW = INV.COLS * INV.PITCH, gridH = INV.ROWS * INV.PITCH;
  const gx = thumb.x + (INV.COLUMN - gridW) / 2, gy = safe.top + INV.GRID_TOP;
  const grid = rect(gx, gy, gridW, gridH);
  const cells: Rect[] = [];
  for (let r = 0; r < INV.ROWS; r++) for (let c = 0; c < INV.COLS; c++) cells.push(rect(gx + c * INV.PITCH, gy + r * INV.PITCH, INV.PITCH, INV.PITCH));

  // Action bar: Primary 120 · Salvage · Junk · ★ · Junk all (60 each), 4 pt gaps = 376 pt, centred.
  const barW = INV.PRIMARY_W + 4 * INV.SMALL_W + 4 * INV.BAR_GAP;
  const by = safe.top + INV.BAR_TOP;
  let bx = thumb.x + (INV.COLUMN - barW) / 2;
  const primary = rect(bx, by, INV.PRIMARY_W, INV.BAR_H);
  const ring1 = rect(bx, by, INV.RING_W, INV.BAR_H);
  const ring2 = rect(bx + INV.PRIMARY_W - INV.RING_W, by, INV.RING_W, INV.BAR_H);
  bx += INV.PRIMARY_W + INV.BAR_GAP;
  const small = (): Rect => { const r = rect(bx, by, INV.SMALL_W, INV.BAR_H); bx += INV.SMALL_W + INV.BAR_GAP; return r; };
  const salvage = small(), junk = small(), favourite = small(), junkAll = small();
  const statusTop = safe.top + INV.STATUS_TOP;
  const status = rect(thumb.x + 2, statusTop, INV.COLUMN - 4, Math.max(0, Math.min(36, bottom - 2 - statusTop)));

  // Far side: wallet on top; doll strip at the outer (screen-edge) side; detail beside it.
  const wallet = rect(far.x, top, far.w, INV.WALLET_H);
  const dollW = INV.DOLL_COLS * INV.PITCH, dollH = INV.DOLL_ROWS * INV.PITCH;
  const doll = rect(far.x, safe.top + INV.DOLL_TOP, dollW, dollH);
  const dollCells: Rect[] = [];
  for (let r = 0; r < INV.DOLL_ROWS; r++) for (let c = 0; c < INV.DOLL_COLS; c++) dollCells.push(rect(doll.x + c * INV.PITCH, doll.y + r * INV.PITCH, INV.PITCH, INV.PITCH));
  const detailX = doll.x + dollW + INV.DOLL_GAP;
  const detailW = Math.max(0, Math.min(INV.DETAIL_W, far.x + far.w - detailX));
  const detailTop = safe.top + INV.DETAIL_TOP;
  const detailBottom = Math.min(safe.top + INV.DETAIL_BOTTOM, bottom - 4);
  const detail = rect(detailX, detailTop, detailW, Math.max(0, detailBottom - detailTop));

  return {
    width, height, leftHanded: false, bottom, thumb, far, chips, sort, close, grid, cells,
    primary, ring1, ring2, salvage, junk, favourite, junkAll, status, wallet, doll, dollCells, detail,
  };
}

function mirror(r: Rect, width: number): Rect { return { x: width - r.x - r.w, y: r.y, w: r.w, h: r.h }; }

/**
 * The inventory layout for a viewport. Left-handed: computed right-handed with the insets swapped, then
 * every rect mirrored (rows keep their visual order mirrored too: ✕ ends up in the top-left corner).
 */
export function inventoryLayout(input: InventoryLayoutInput): InventoryLayout {
  const { width, height, safe, leftHanded } = input;
  if (!leftHanded) return rightHanded(width, height, safe);
  const l = rightHanded(width, height, { top: safe.top, bottom: safe.bottom, left: safe.right, right: safe.left });
  const m = (r: Rect): Rect => mirror(r, width);
  // Mirroring a row-major list keeps indices: cell 0 is still the top-left cell of the GRID after we re-sort columns.
  const mirrorGrid = (list: Rect[], cols: number): Rect[] => {
    const out: Rect[] = [];
    for (let i = 0; i < list.length; i++) {
      const r = Math.floor(i / cols), c = i % cols;
      out.push(m(list[r * cols + (cols - 1 - c)]));
    }
    return out;
  };
  return {
    width, height, leftHanded: true, bottom: l.bottom,
    thumb: m(l.thumb), far: m(l.far),
    // Chips keep reading order left-to-right (All first), so mirror the row as a whole, then re-pack in order.
    chips: l.chips.map(m).reverse(),
    sort: m(l.sort), close: m(l.close), grid: m(l.grid),
    // Grid cells: index 0 stays the top-left cell (reading order), the grid box itself is mirrored.
    cells: mirrorGrid(l.cells, INV.COLS),
    primary: m(l.primary), ring1: m(l.ring2), ring2: m(l.ring1),
    salvage: m(l.salvage), junk: m(l.junk), favourite: m(l.favourite), junkAll: m(l.junkAll),
    status: m(l.status), wallet: m(l.wallet), doll: m(l.doll), dollCells: mirrorGrid(l.dollCells, INV.DOLL_COLS), detail: m(l.detail),
  };
}

/** Every interactive rect shown at once (`rings`: the ring pair replaces Primary), with a name, for tests and metrics. */
export function interactiveRects(l: InventoryLayout, rings = false): { id: string; r: Rect }[] {
  const out: { id: string; r: Rect }[] = [];
  CHIP_IDS.forEach((id, i) => out.push({ id: `chip:${id}`, r: l.chips[i] }));
  out.push({ id: 'sort', r: l.sort }, { id: 'close', r: l.close });
  l.cells.forEach((r, i) => out.push({ id: `cell:${i}`, r }));
  if (rings) out.push({ id: 'ring1', r: l.ring1 }, { id: 'ring2', r: l.ring2 });
  else out.push({ id: 'primary', r: l.primary });
  out.push({ id: 'salvage', r: l.salvage }, { id: 'junk', r: l.junk }, { id: 'favourite', r: l.favourite }, { id: 'junkAll', r: l.junkAll });
  return out;
}

/** The doll strip's 10 squares (far side, outer edge), each a full 44 × 44 pt pitch square, as `doll:<slot>`. */
export function dollRects(l: InventoryLayout): { id: string; r: Rect }[] {
  return l.dollCells.map((r, i) => ({ id: `doll:${DOLL_ORDER[i]}`, r }));
}

/** True when `p` lies inside `r` (edges inclusive). */
export function contains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/** True when two rects share interior area. */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;
}
