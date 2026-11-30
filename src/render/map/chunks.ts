/**
 * Floor chunk geometry (pure, DOM-free; tests/render-chamber-budget.test.ts, tests/render-sparse-plan.test.ts). Owner:
 * stream D.
 *
 * A floor bake renders 512-point chunk RenderTextures of the iso plane: near chunks (within OUTER_NEAR of the map) at the
 * floor resolution, far ones at FAR_CHUNK_RES of it. `chamberChunkPlan` is exactly the chunk set MapView.bake creates for
 * a map (the drawn floor tiles plus the outer / rock ring, as the composition's bounds), so its byte total is what a
 * chamber bake makes resident — the input of the chamber LRU (bakeLru.ts) before anything is created.
 */
import type { MapData } from '../../sim/types';
import { ISO_X, ISO_Y } from '../constants';
import { OUTER_NEAR, type OuterPlan, type OuterRect } from './outerPlan';

/** Chunk edge (points). */
export const CHUNK = 512;
/** Chunks wholly in the far outer zone are baked at this share of the floor resolution. */
export const FAR_CHUNK_RES = 0.5;
/** Points of iso plane per falloff-texture pixel (outerZone.ts; its texture bounds are part of the composition). */
export const FALLOFF_STEP = 8;

/** Device bytes of one 512-point chunk RenderTexture at a resolution (RGBA8). */
export function chunkBytes(res: number): number {
  const px = Math.ceil(CHUNK * res);
  return px * px * 4;
}

export function expandRect(r: OuterRect, k: number): OuterRect {
  return { x0: r.x0 - k, y0: r.y0 - k, x1: r.x1 + k, y1: r.y1 + k };
}

/**
 * Whether the iso-plane rectangle [u0, u1] × [v0, v1] overlaps the iso image (a rhombus) of the world
 * rectangle r. Separating-axis test on the two shapes' edge normals.
 */
export function isoRectHitsWorldRect(u0: number, v0: number, u1: number, v1: number, r: OuterRect): boolean {
  // Unrolled (no allocation): the rhombus corners and the four axes.
  const px0 = (r.x0 - r.y0) * ISO_X, py0 = (r.x0 + r.y0) * ISO_Y;
  const px1 = (r.x1 - r.y0) * ISO_X, py1 = (r.x1 + r.y0) * ISO_Y;
  const px2 = (r.x1 - r.y1) * ISO_X, py2 = (r.x1 + r.y1) * ISO_Y;
  const px3 = (r.x0 - r.y1) * ISO_X, py3 = (r.x0 + r.y1) * ISO_Y;
  const sep = (ax: number, ay: number): boolean => {
    const a = px0 * ax + py0 * ay, b = px1 * ax + py1 * ay, c = px2 * ax + py2 * ay, d = px3 * ax + py3 * ay;
    const pmin = Math.min(a, b, c, d), pmax = Math.max(a, b, c, d);
    const e = u0 * ax + v0 * ay, f = u1 * ax + v0 * ay, g = u1 * ax + v1 * ay, h = u0 * ax + v1 * ay;
    const qmin = Math.min(e, f, g, h), qmax = Math.max(e, f, g, h);
    return pmax < qmin || qmax < pmin;
  };
  return !(sep(1, 0) || sep(0, 1) || sep(ISO_Y, ISO_X) || sep(-ISO_Y, ISO_X));
}

/** Iso-plane AABB of the world rectangle expanded by `ring` units. */
export function ringIsoBounds(r: OuterRect, ring: number): { x0: number; y0: number; x1: number; y1: number } {
  const x0 = r.x0 - ring, y0 = r.y0 - ring, x1 = r.x1 + ring, y1 = r.y1 + ring;
  return { x0: (x0 - y1) * ISO_X, x1: (x1 - y0) * ISO_X, y0: (x0 + y0) * ISO_Y, y1: (x1 + y1) * ISO_Y };
}

/** Iso bounds of the outer zone's falloff texture (the composition's outermost sprite, outerZone.ts). */
export function outerIsoBounds(plan: Pick<OuterPlan, 'rect' | 'ring'>): { x0: number; y0: number; x1: number; y1: number } {
  const b = ringIsoBounds(plan.rect, plan.ring + 1);
  const w = Math.ceil((b.x1 - b.x0) / FALLOFF_STEP) + 1, h = Math.ceil((b.y1 - b.y0) / FALLOFF_STEP) + 1;
  return { x0: b.x0, y0: b.y0, x1: b.x0 + w * FALLOFF_STEP, y1: b.y0 + h * FALLOFF_STEP };
}

export interface ChunkCell { cx: number; cy: number; full: boolean; res: number; bytes: number }

/** Iso bounds of a map's drawn floor tiles (MapView's per-tile sprite margins), or null when nothing is drawn. */
export function floorIsoBounds(m: MapData): { x0: number; y0: number; x1: number; y1: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    if (m.floor[y * m.width + x] === 0) continue;
    const ix = (x - y) * ISO_X, iy = (x + y + 1) * ISO_Y;
    if (ix - 40 < minX) minX = ix - 40; if (ix + 40 > maxX) maxX = ix + 40;
    if (iy - 24 < minY) minY = iy - 24; if (iy + 70 > maxY) maxY = iy + 70;
  }
  return Number.isFinite(minX) ? { x0: minX, y0: minY, x1: maxX, y1: maxY } : null;
}

/**
 * The chunks a chamber bake of `m` creates at floor resolution `res` (MapView.bake): the chunk grid over the drawn floor
 * and the outer plan's falloff bounds, keeping chunks that touch the ring (rect ⊕ ring + 0.75); full resolution near the
 * map (rect ⊕ OUTER_NEAR), FAR_CHUNK_RES further out. Empty when the map draws no floor.
 */
export function chamberChunkPlan(m: MapData, plan: Pick<OuterPlan, 'rect' | 'ring'>, res: number): ChunkCell[] {
  const fb = floorIsoBounds(m);
  if (!fb) return [];
  const ob = outerIsoBounds(plan);
  const x0 = Math.floor(Math.min(fb.x0, ob.x0) / CHUNK) * CHUNK, y0 = Math.floor(Math.min(fb.y0, ob.y0) / CHUNK) * CHUNK;
  const x1 = Math.max(fb.x1, ob.x1), y1 = Math.max(fb.y1, ob.y1);
  const near = expandRect(plan.rect, OUTER_NEAR);
  const ring = expandRect(plan.rect, plan.ring + 0.75);
  const out: ChunkCell[] = [];
  for (let cy = y0; cy < y1; cy += CHUNK) {
    for (let cx = x0; cx < x1; cx += CHUNK) {
      if (!isoRectHitsWorldRect(cx, cy, cx + CHUNK, cy + CHUNK, ring)) continue;
      const full = isoRectHitsWorldRect(cx, cy, cx + CHUNK, cy + CHUNK, near);
      const r = full ? res : Math.max(0.5, res * FAR_CHUNK_RES);
      out.push({ cx, cy, full, res: r, bytes: chunkBytes(r) });
    }
  }
  return out;
}

/** Total device bytes of a chunk plan. */
export function planBytes(cells: readonly ChunkCell[]): number {
  let b = 0;
  for (const c of cells) b += c.bytes;
  return b;
}
