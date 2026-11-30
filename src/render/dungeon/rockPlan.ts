/**
 * Ossuary rock plan (pure, DOM-free; tests/render-rockplan.test.ts). Owner: stream D. SPEC §6.10: `planOuterZone`
 * branches on `theme 'ossuary'` to this plan (OUTER_ZONE_VERSION 4, ring 6 u): the Ossuary is carved out of rock, so
 * everything that is not walkable floor or an edge wall is rock mass — stacked dark stone with bone and root veins and
 * ember cracks — out to a 6 u ring around the map, fading to soot #1C1A1B (also the clear colour), and a corridor stub
 * continues out of every door gap that reaches the map edge (a chamber's door lanes) and fades into the dark.
 *
 * Shape: the same `OuterPlan` the courtyard's outer zone uses (outerZone.ts builds both), with Ossuary item kinds:
 *  - ground: 'rock' on every non-walkable tile of the map that has no floor-backed wall block over it (rock deeper than
 *    the edge walls, and the rock under a floor-less edge wall) and on every tile within `ring` of the map's rectangle;
 *    'stub' on corridor-stub tiles;
 *  - decals: 'vein' (bone or root vein, variant 0–1 bone, 2 root), 'ember' (a glowing crack; ≤ 3 become smoulders);
 *  - objects: 'stack' (stacked stone blocks: tall ones only behind the back walls, `tallAllowed`) and low 'rubble' on
 *    the camera side at `lowClearance` like the courtyard's;
 *  - `shade` of a rock item = `rockShade(d)` of its distance d (tiles, chamfer) to the nearest walkable or stub tile:
 *    1 at the wall foot, soot-dark by the ring; `paths` = the stub tiles; no fog, no hazes.
 * Every placement is seeded from the map content through `staticSolid` (a sealed door changes nothing here).
 */
import { Rng } from '../../core/rng';
import type { MapData } from '../../sim/types';
import { lowClearance, mapRect, outerDistance, tallAllowed, type OuterItem, type OuterKind, type OuterPlan } from '../map/outerPlan';
import { staticSolid } from '../map/staticSolid';
import { planWalls, walkableAt } from '../map/walls';

/** Rock painted beyond the map (world units, SPEC §6.10). */
export const ROCK_RING = 6;
/** Tiles a corridor stub runs out of a door gap at the map edge. */
export const STUB_LEN = 5;
/** Distance weight of one stub step (a stub fades as it runs out). */
const STUB_STEP_COST = 0.7;
/** At most this many ember cracks become smoulders (warm light + rising embers at runtime) per map. */
export const MAX_SMOULDERS = 3;
/** Heights (u) of the stacked stone variants. */
export const STACK_HEIGHTS = [1.9, 1.4, 0.9] as const;

/** Brightness of rock at distance d (tiles) from walkable ground: 1 at the wall foot → 0.22 (≈ soot) at the ring. */
export function rockShade(d: number, ring = ROCK_RING): number {
  const t = Math.max(0, Math.min(1, (d - 0.5) / Math.max(1e-6, ring - 0.5)));
  return 1 - 0.78 * (t * (2 - t));
}

/** The distance field grid: map tiles plus `pad` tiles on every side. */
export interface RockField { x0: number; y0: number; w: number; h: number; d: Float32Array; stub: Uint8Array }

/**
 * Chamfer distance (1, √2) from every walkable map tile (0) and every corridor-stub tile (k · STUB_STEP_COST at step k)
 * over the map grown by `pad` tiles. `stub[i]` = step of a stub tile (0 = none).
 */
export function rockField(m: MapData, pad = ROCK_RING + 1): RockField {
  const walls = staticSolid(m);
  const x0 = -pad, y0 = -pad, w = m.width + 2 * pad, h = m.height + 2 * pad;
  const d = new Float32Array(w * h).fill(Infinity);
  const stub = new Uint8Array(w * h);
  const at = (x: number, y: number): number => (y - y0) * w + (x - x0);
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) if (walkableAt(m, walls, x, y)) d[at(x, y)] = 0;
  // Corridor stubs: a walkable tile on the map's rim continues straight out.
  const rim: [number, number, number, number][] = [];
  for (let x = 0; x < m.width; x++) { rim.push([x, 0, 0, -1], [x, m.height - 1, 0, 1]); }
  for (let y = 0; y < m.height; y++) { rim.push([0, y, -1, 0], [m.width - 1, y, 1, 0]); }
  for (const [x, y, dx, dy] of rim) {
    if (!walkableAt(m, walls, x, y)) continue;
    for (let k = 1; k <= STUB_LEN; k++) {
      const sx = x + dx * k, sy = y + dy * k, i = at(sx, sy);
      if (sx < x0 || sy < y0 || sx >= x0 + w || sy >= y0 + h) break;
      stub[i] = stub[i] ? Math.min(stub[i], k) : k;
      d[i] = Math.min(d[i], k * STUB_STEP_COST);
    }
  }
  const R2 = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) {
      v = Math.min(v, d[i - w] + 1);
      if (x > 0) v = Math.min(v, d[i - w - 1] + R2);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + R2);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + 1);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + R2);
      if (x > 0) v = Math.min(v, d[i + w - 1] + R2);
    }
    d[i] = v;
  }
  return { x0, y0, w, h, d, stub };
}

const item = (kind: OuterKind, x: number, y: number, variant: number, rng: Rng, shade: number, scale = 1, alpha = 1): OuterItem =>
  ({ kind, x, y, variant, flip: rng.chance(0.5), shade, scale, alpha });

/** Lay out the rock around and inside an Ossuary map (deterministic for its static content). */
export function planRock(m: MapData, ring = ROCK_RING): OuterPlan {
  const rect = mapRect(m) ?? { x0: 0, y0: 0, x1: m.width, y1: m.height };
  const plan: OuterPlan = { style: 'rock', rect, ring, ground: [], decals: [], objects: [], fog: [], smoulders: [], hazes: [], paths: [] };
  const walls = staticSolid(m);
  let seed = 0;
  for (let i = 0; i < m.floor.length; i++) seed = (seed * 31 + m.floor[i] * 7 + walls[i]) | 0;
  const rng = new Rng(`rock:${m.width}x${m.height}:${seed}`);
  const f = rockField(m, Math.ceil(ring) + 1);
  const at = (x: number, y: number): number => (y - f.y0) * f.w + (x - f.x0);
  // Edge walls that keep a floor tile under their block (the stamp's wall ring) need no rock under them.
  const blocked = new Set<number>();
  for (const wt of planWalls(m)) if (m.floor[wt.y * m.width + wt.x] !== 0) blocked.add(wt.y * m.width + wt.x);
  const inMap = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < m.width && y < m.height;

  const embers: { x: number; y: number; d: number }[] = [];
  for (let y = f.y0; y < f.y0 + f.h; y++) {
    for (let x = f.x0; x < f.x0 + f.w; x++) {
      const i = at(x, y);
      const d = f.d[i];
      const cx = x + 0.5, cy = y + 0.5;
      if (f.stub[i]) {
        plan.ground.push(item('stub', cx, cy, rng.int(0, 7), rng, rockShade(d, ring) * 0.95));
        plan.paths.push({ x: cx, y: cy });
        continue;
      }
      if (inMap(x, y) ? walkableAt(m, walls, x, y) || blocked.has(y * m.width + x) : outerDistance(rect, cx, cy) > ring) continue;
      const sh = rockShade(Math.min(d, ring), ring);
      plan.ground.push(item('rock', cx, cy, rng.int(0, 3), rng, sh));
      const r = rng.next();
      const jx = rng.range(-0.25, 0.25), jy = rng.range(-0.25, 0.25);
      if (d < 3.5 && r < 0.11) plan.decals.push(item('vein', cx + jx, cy + jy, rng.int(0, 2), rng, sh));
      else if (d >= 1 && d < 4.5 && r < 0.13) { plan.decals.push(item('ember', cx + jx, cy + jy, rng.int(0, 1), rng, 1)); embers.push({ x: cx + jx, y: cy + jy, d }); }
    }
  }

  // Smoulders: the ember cracks nearest the room (well spread), lit and smoking at runtime.
  embers.sort((a, b) => a.d - b.d);
  for (const e of embers) {
    if (plan.smoulders.length >= MAX_SMOULDERS) break;
    if (plan.smoulders.some((s) => Math.hypot(s.x - e.x, s.y - e.y) < 6)) continue;
    plan.smoulders.push({ x: e.x, y: e.y });
  }

  // Stacked stone behind the back walls (silhouetted depth), low rubble on the camera side.
  const taken: { x: number; y: number; r: number }[] = [];
  const free = (x: number, y: number, r: number): boolean => !taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r)
    && !plan.paths.some((p) => Math.hypot(p.x - x, p.y - y) < 1.4 + r);
  const fieldD = (x: number, y: number): number => {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < f.x0 || ty < f.y0 || tx >= f.x0 + f.w || ty >= f.y0 + f.h) return Infinity;
    return f.d[at(tx, ty)];
  };
  const place = (kind: OuterKind, x: number, y: number, r: number, variant: number, height: number): void => {
    const d = fieldD(x, y);
    if (!(d >= 1.2) || d > ring - 0.8) return;
    if (inMap(Math.floor(x), Math.floor(y))) return;
    const tall = tallAllowed(rect, x, y);
    if (!tall && d < lowClearance(height)) return;
    if (!free(x, y, r)) return;
    taken.push({ x, y, r });
    plan.objects.push(item(kind, x, y, variant, rng, rockShade(d, ring) * 1.05));
  };
  const W = rect.x1 - rect.x0, H = rect.y1 - rect.y0;
  const n = Math.round((W + H) * 0.9);
  for (let i = 0; i < n; i++) {
    const side = rng.chance(0.5);
    const out = rng.range(1.3, ring - 1);
    const along = rng.range(-1, (side ? H : W) + 1);
    const x = side ? rect.x0 - out : rect.x0 + along, y = side ? rect.y0 + along : rect.y0 - out;
    const v = rng.int(0, 2);
    place('stack', x, y, 0.55 + (2 - v) * 0.12, v, STACK_HEIGHTS[v]);
  }
  for (let i = 0; i < Math.round(n * 0.6); i++) {
    const side = rng.chance(0.5);
    const out = rng.range(1.5, ring - 1);
    const along = rng.range(0, (side ? H : W) + ring * 0.5);
    const x = side ? rect.x1 + out : rect.x0 + along, y = side ? rect.y0 + along : rect.y1 + out;
    place('rubble', x, y, 0.5, rng.int(0, 1), 0.4);
  }
  plan.objects.sort((a, b) => a.x + a.y - (b.x + b.y));
  return plan;
}
