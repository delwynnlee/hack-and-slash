/**
 * Isometric painting helpers shared by floor, wall and prop painters: tile-space → canvas mapping,
 * shaded iso boxes (top / +y face / +x face) and stone-block courses on vertical faces.
 */
import type { Rng } from '../../core/rng';
import { crescent, linear, poly, speckle } from '../paint/canvas';

/** Tile diamond: 64 × 32 points plus a 1-point bleed margin on every side. */
export const TILE_W = 66;
export const TILE_H = 34;

/** Map tile-local (u, v) ∈ [0,1]² (world x, y within the tile) to canvas points; (ox, oy) = top corner. */
export function tileXY(u: number, v: number, ox = 33, oy = 1): [number, number] {
  return [ox + (u - v) * 32, oy + (u + v) * 16];
}

export function rgbStr(r: number, g: number, b: number, a = 1): string {
  return `rgba(${Math.round(Math.max(0, Math.min(255, r)))},${Math.round(Math.max(0, Math.min(255, g)))},${Math.round(Math.max(0, Math.min(255, b)))},${a})`;
}

export function shade(c: [number, number, number], k: number, a = 1): string {
  return rgbStr(c[0] * k, c[1] * k, c[2] * k, a);
}

/**
 * Shaded iso box. (cx, gy) = canvas point of the footprint centre at ground level; footprint wx × wy
 * world units; height h units. Returns the three face paths for further detailing.
 */
export function isoBox(ctx: CanvasRenderingContext2D, cx: number, gy: number, wx: number, wy: number, h: number, col: [number, number, number], rng?: Rng): { top: Path2D; left: Path2D; right: Path2D } {
  const P = (dx: number, dy: number, z: number): [number, number] => [cx + (dx - dy) * 32, gy + (dx + dy) * 16 - z * 32];
  const hx = wx / 2, hy = wy / 2;
  const T = [P(-hx, -hy, h), P(hx, -hy, h), P(hx, hy, h), P(-hx, hy, h)];
  const Rg = P(hx, -hy, 0), Bg = P(hx, hy, 0), Lg = P(-hx, hy, 0);
  const top = poly([...T[0], ...T[1], ...T[2], ...T[3]]);
  const right = poly([...T[1], ...T[2], ...Bg, ...Rg]);
  const left = poly([...T[2], ...T[3], ...Lg, ...Bg]);
  ctx.fillStyle = linear(ctx, T[3][0], T[0][1], T[1][0], T[2][1], [[0, shade(col, 1.25)], [1, shade(col, 1.02)]]);
  ctx.fill(top);
  ctx.fillStyle = linear(ctx, 0, T[2][1] - 4, 0, Bg[1], [[0, shade(col, 0.82)], [1, shade(col, 0.55)]]);
  ctx.fill(left);
  ctx.fillStyle = linear(ctx, 0, T[2][1] - 4, 0, Bg[1], [[0, shade(col, 0.58)], [1, shade(col, 0.36)]]);
  ctx.fill(right);
  // Edge light along the top rim and the near vertical corner.
  ctx.strokeStyle = rgbStr(255, 240, 220, 0.25);
  ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(...T[3]); ctx.lineTo(...T[0]); ctx.lineTo(...T[1]); ctx.stroke();
  ctx.strokeStyle = rgbStr(255, 240, 220, 0.12);
  ctx.beginPath(); ctx.moveTo(...T[2]); ctx.lineTo(...Bg); ctx.stroke();
  if (rng) {
    const bx: [number, number, number, number] = [Lg[0], T[0][1], Rg[0] - Lg[0], Bg[1] - T[0][1]];
    speckle(ctx, left, rng, 12, 'rgba(0,0,0,0.25)', 0.3, 0.8, bx);
    speckle(ctx, right, rng, 12, 'rgba(0,0,0,0.25)', 0.3, 0.8, bx);
    speckle(ctx, top, rng, 10, 'rgba(255,240,220,0.08)', 0.3, 0.8, bx);
  }
  ctx.strokeStyle = 'rgba(8,6,6,0.75)';
  ctx.lineWidth = 0.7;
  for (const f of [top, left, right]) ctx.stroke(f);
  return { top, left, right };
}

/**
 * Stone courses on a vertical iso face. The face runs from (x0, y0) to (x1, y1) along its top edge and
 * hangs `h` points down. Draws mortar lines and per-block tonal variation clipped to `clip`.
 */
export function courses(ctx: CanvasRenderingContext2D, clip: Path2D, x0: number, y0: number, x1: number, y1: number, h: number, rowH: number, blocksPerRow: number, rng: Rng, lit: number): void {
  ctx.save();
  ctx.clip(clip);
  const rows = Math.ceil(h / rowH);
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * 0.5 / blocksPerRow;
    for (let b = -1; b <= blocksPerRow; b++) {
      const s0 = Math.max(0, b / blocksPerRow + off), s1 = Math.min(1, (b + 1) / blocksPerRow + off);
      if (s1 <= s0) continue;
      const t0 = r * rowH, t1 = Math.min(h, (r + 1) * rowH);
      const ax = x0 + (x1 - x0) * s0, ay = y0 + (y1 - y0) * s0;
      const bx = x0 + (x1 - x0) * s1, by = y0 + (y1 - y0) * s1;
      const block = poly([ax, ay + t0, bx, by + t0, bx, by + t1, ax, ay + t1]);
      const k = rng.range(-0.1, 0.1);
      ctx.fillStyle = k > 0 ? `rgba(255,240,220,${k * lit})` : `rgba(0,0,0,${-k * 1.6})`;
      ctx.fill(block);
      crescent(ctx, block, 0, 0.9, `rgba(255,235,210,${0.16 * lit})`, 1);
      ctx.strokeStyle = 'rgba(8,6,5,0.6)';
      ctx.lineWidth = 0.55;
      ctx.stroke(block);
    }
  }
  ctx.restore();
}
