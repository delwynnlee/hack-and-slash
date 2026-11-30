/**
 * Outer-zone layout (pure, no DOM — unit-tested in tests/render-map-outer.test.ts).
 *
 * What lies beyond the courtyard walls is painted world, not void (creative decision D1, polish
 * round 2): sunken, broken paving over dark earth that thins out with distance; behind the BACK walls
 * (the two edges at the top of the screen) a collapsed outer enclosure, broken column stumps, rubble
 * heaps and an old graveyard read as silhouetted depth; beyond the CAMERA-SIDE walls only flat or low
 * debris (rubble, bones, chains, roots), because everything outside is baked into the floor and would
 * otherwise wrongly cover a body standing at a short wall. Gate passages continue outward as paving.
 * A darkness falloff (outerZone.ts) takes everything to OUTER_FAR_COLOR at OUTER_RING units.
 *
 * Every placement is seeded from the map content, so the bake is identical every launch.
 */
import { Rng } from '../../core/rng';
import type { MapData } from '../../sim/types';
import { planRock } from '../dungeon/rockPlan';
import { staticSolid } from './staticSolid';

/** World units painted beyond the map's floor rectangle (the view never reaches much further). */
export const OUTER_RING = 9;
/** Chunks within this many units of the map are baked at full floor resolution, the rest at half. */
export const OUTER_NEAR = 2.75;
/** Colour the darkness falloff reaches at OUTER_RING; also the renderer's clear colour (seamless). */
export const OUTER_FAR_COLOR = 0x37323e;
/**
 * Bump when the outer zone's look changes (part of the floor bake key). 4: Inc 2, the Ossuary rock plan
 * (render/dungeon/rockPlan.ts) behind `theme 'ossuary'` (SPEC §6.10).
 */
export const OUTER_ZONE_VERSION = 4;

export interface OuterRect { x0: number; y0: number; x1: number; y1: number }

export type OuterKind =
  | 'abyss' | 'earth' | 'flag' | 'decal' | 'hole' | 'slabs' | 'roots' | 'chain' | 'bones' | 'fog'
  | 'heap' | 'rubble' | 'stump' | 'pillar' | 'ruin' | 'grave'
  /** Ossuary rock plan (render/dungeon/rockPlan.ts). */
  | 'rock' | 'stub' | 'vein' | 'ember' | 'stack';

export interface OuterItem {
  kind: OuterKind;
  x: number;
  y: number;
  variant: number;
  flip: boolean;
  /** 0..1 brightness multiplier (1 = as painted; the cool tint is applied at build time). */
  shade: number;
  scale: number;
  alpha: number;
}

export interface OuterPlan {
  /** 'rock' = the Ossuary rock plan (render/dungeon/rockPlan.ts); absent = the courtyard's outer zone. */
  style?: 'rock';
  rect: OuterRect;
  ring: number;
  /** Earth then paving, tile by tile (drawn first). */
  ground: OuterItem[];
  /** Flat marks over the ground. */
  decals: OuterItem[];
  /** Standing things, sorted back to front (x + y). */
  objects: OuterItem[];
  /** Baked soft fog banks (drawn over everything outside). */
  fog: OuterItem[];
  /** Render-only smouldering spots behind the back walls (a dim warm light and rising embers). */
  smoulders: { x: number; y: number }[];
  /** Render-only dim cool haze lights around the ring (keep the outside a dark place, not a hole). */
  hazes: { x: number; y: number }[];
  /** Outer tiles continuing a gate passage (paved, kept clear of tall objects). */
  paths: { x: number; y: number }[];
}

/**
 * Height (world units) of each standing kind. Beyond a camera-side wall an object of height h is only
 * placed at least LOW_CLEARANCE(h) units out, so its sprite never reaches up into the short wall stub
 * (drawn later, over the baked floor) or a body standing at that wall.
 */
export const OUTER_HEIGHT: Partial<Record<OuterKind, number>> = { heap: 0.8, rubble: 0.4, ruin: 2.3, stump: 1.7, pillar: 1.5, grave: 0.75 };
export const lowClearance = (h: number): number => 0.6 + 2 * h;

/** Standing objects whose sprites would reach a body at a camera-side wall are only allowed here. */
export function tallAllowed(r: OuterRect, x: number, y: number): boolean {
  return (x < r.x0 - 0.7 && y < r.y1 - 1.5) || (y < r.y0 - 0.7 && x < r.x1 - 1.5);
}

/** Euclidean distance (world units) from (x, y) to the rectangle (0 inside). */
export function outerDistance(r: OuterRect, x: number, y: number): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dy = Math.max(r.y0 - y, 0, y - r.y1);
  return Math.hypot(dx, dy);
}

/** The map's drawn rectangle (floor or wall tiles), in tiles. */
export function mapRect(m: MapData): OuterRect | null {
  const walls = staticSolid(m);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      const i = y * m.width + x;
      if (m.floor[i] === 0 && walls[i] === 0) continue;
      if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1;
      if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1;
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** Shade of outer ground at distance d: a little darker than the courtyard, darker still further out. */
export function groundShade(d: number): number {
  return Math.max(0.55, 0.82 - 0.03 * d);
}

const ITEM = (kind: OuterKind, x: number, y: number, variant: number, rng: Rng, shade: number, scale = 1, alpha = 1): OuterItem =>
  ({ kind, x, y, variant, flip: rng.chance(0.5), shade, scale, alpha });

/**
 * Lay out the outer zone of a map (deterministic for its content). An Ossuary map (`theme 'ossuary'`) gets the rock
 * plan instead (SPEC §6.10; render/dungeon/rockPlan.ts, ring 6 u).
 */
export function planOuterZone(m: MapData, ring = OUTER_RING): OuterPlan {
  if (m.theme === 'ossuary') return planRock(m);
  const rect = mapRect(m) ?? { x0: 0, y0: 0, x1: m.width, y1: m.height };
  const plan: OuterPlan = { rect, ring, ground: [], decals: [], objects: [], fog: [], smoulders: [], hazes: [], paths: [] };
  const walls = staticSolid(m);
  let seed = 0;
  for (let i = 0; i < m.floor.length; i++) seed = (seed * 31 + m.floor[i] * 7 + walls[i]) | 0;
  const rng = new Rng(`outer:${m.width}x${m.height}:${seed}`);
  const inside = (x: number, y: number): boolean => x >= rect.x0 && x < rect.x1 && y >= rect.y0 && y < rect.y1;
  const walkable = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) return false;
    const i = y * m.width + x;
    return m.floor[i] !== 0 && walls[i] === 0;
  };

  // Gate passages: walkable tiles on the rectangle's rim continue outward for a few tiles.
  const pathKey = new Map<string, number>();
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      if (!walkable(x, y)) continue;
      const dirs: [number, number][] = [];
      if (x === rect.x0) dirs.push([-1, 0]);
      if (x === rect.x1 - 1) dirs.push([1, 0]);
      if (y === rect.y0) dirs.push([0, -1]);
      if (y === rect.y1 - 1) dirs.push([0, 1]);
      for (const [dx, dy] of dirs) {
        for (let k = 1; k <= 6; k++) {
          const key = `${x + dx * k},${y + dy * k}`;
          if (!pathKey.has(key)) { pathKey.set(key, k); plan.paths.push({ x: x + dx * k + 0.5, y: y + dy * k + 0.5 }); }
        }
      }
    }
  }
  const nearPath = (x: number, y: number, r: number): boolean => plan.paths.some((p) => Math.hypot(p.x - x, p.y - y) < r);

  // Chasms inside the map stay a near-black pit (the renderer's clear colour is the outer murk).
  for (let ty = rect.y0; ty < rect.y1; ty++) {
    for (let tx = rect.x0; tx < rect.x1; tx++) {
      const i = ty * m.width + tx;
      if (m.floor[i] === 0 && walls[i] === 0) plan.ground.push({ kind: 'abyss', x: tx + 0.5, y: ty + 0.5, variant: 0, flip: false, shade: 0, scale: 1, alpha: 1 });
    }
  }

  // Ground: earth everywhere, paving that thins out with distance (and persists along gate passages).
  const R = Math.ceil(ring) + 1;
  for (let ty = rect.y0 - R; ty < rect.y1 + R; ty++) {
    for (let tx = rect.x0 - R; tx < rect.x1 + R; tx++) {
      if (inside(tx, ty)) continue;
      const cx = tx + 0.5, cy = ty + 0.5;
      const d = outerDistance(rect, cx, cy);
      if (d > ring + 0.75) continue;
      const sh = groundShade(d);
      plan.ground.push(ITEM('earth', cx, cy, rng.int(0, 2), rng, sh));
      const pk = pathKey.get(`${tx},${ty}`);
      const pFlag = pk !== undefined ? 0.95 - pk * 0.08 : Math.min(0.8, Math.max(0.04, 0.82 - 0.16 * d));
      if (rng.chance(pFlag)) plan.ground.push(ITEM('flag', cx, cy, rng.int(0, 7), rng, sh * (pk !== undefined ? 1.02 : 0.96)));
      // Flat marks.
      const r = rng.next();
      const jx = rng.range(-0.3, 0.3), jy = rng.range(-0.3, 0.3);
      if (r < 0.07 && d > 1.2) plan.decals.push(ITEM('hole', cx + jx, cy + jy, rng.int(0, 2), rng, sh));
      else if (r < 0.17) plan.decals.push(ITEM('slabs', cx + jx, cy + jy, rng.int(0, 2), rng, sh));
      else if (r < 0.31) plan.decals.push(ITEM('decal', cx + jx, cy + jy, rng.int(0, 8), rng, sh, 1, 0.85));
      else if (r < 0.335) plan.decals.push(ITEM('bones', cx + jx, cy + jy, rng.int(0, 1), rng, sh));
    }
  }

  // Standing things. `taken` keeps them from overlapping each other and the gate passages.
  const taken: { x: number; y: number; r: number }[] = [];
  const free = (x: number, y: number, r: number): boolean => !taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r);
  const place = (kind: OuterKind, x: number, y: number, r: number, variant: number, opts: { tall?: boolean; scale?: number; shade?: number; height?: number } = {}): boolean => {
    const d = outerDistance(rect, x, y);
    if (d < 0.6 || d > ring - 0.3) return false;
    if (opts.tall && !tallAllowed(rect, x, y)) return false;
    if (!tallAllowed(rect, x, y) && d < lowClearance(opts.height ?? OUTER_HEIGHT[kind] ?? 1)) return false;
    if (!free(x, y, r) || (opts.tall && nearPath(x, y, 1.6 + r))) return false;
    taken.push({ x, y, r });
    plan.objects.push(ITEM(kind, x, y, variant, rng, opts.shade ?? Math.max(0.42, 0.95 - d * 0.06), opts.scale ?? 1));
    return true;
  };

  // A collapsed outer enclosure ~3.5 u behind each back wall: runs of broken wall blocks with gaps.
  const back = 3.5;
  for (let t = rect.y0 - back; t < rect.y1 - 2; t++) {
    if (rng.chance(0.3)) continue;
    place('ruin', rect.x0 - back - 0.5 + rng.range(-0.08, 0.08), t + 0.5, 0.5, rng.int(0, 3), { tall: true });
  }
  for (let t = rect.x0 - back + 1; t < rect.x1 - 2; t++) {
    if (rng.chance(0.3)) continue;
    place('ruin', t + 0.5, rect.y0 - back - 0.5 + rng.range(-0.08, 0.08), 0.5, rng.int(0, 3), { tall: true });
  }
  // A broken colonnade 1.8 u behind the back walls.
  for (let t = rect.y0 + 2; t < rect.y1 - 2; t += rng.range(3.6, 5)) place(rng.chance(0.25) ? 'pillar' : 'stump', rect.x0 - 1.8, t, 0.6, rng.int(0, 2), { tall: true });
  for (let t = rect.x0 + 2; t < rect.x1 - 2; t += rng.range(3.6, 5)) place(rng.chance(0.25) ? 'pillar' : 'stump', t, rect.y0 - 1.8, 0.6, rng.int(0, 2), { tall: true });
  // Two smouldering heaps far behind the back walls (light + embers at runtime).
  const smoulder = (x: number, y: number): void => { if (place('heap', x, y, 0.9, 3, { tall: true, shade: 0.75 })) plan.smoulders.push({ x, y }); };
  smoulder(rect.x0 - 5.6, rect.y0 + (rect.y1 - rect.y0) * 0.27);
  smoulder(rect.x0 + (rect.x1 - rect.x0) * 0.7, rect.y0 - 5.6);
  // The old graveyard beyond the enclosure, and loose stumps for silhouettes further out.
  for (let i = 0; i < 70; i++) {
    const side = rng.chance(0.5);
    const along = rng.range(-ring + 1, (side ? rect.y1 - rect.y0 : rect.x1 - rect.x0) - 2);
    const out = rng.range(4.8, ring - 0.6);
    const x = side ? rect.x0 - out : rect.x0 + along, y = side ? rect.y0 + along : rect.y0 - out;
    const k = rng.next();
    if (k < 0.6) place('grave', x, y, 0.45, rng.int(0, 2), { tall: true });
    else if (k < 0.75) place('stump', x, y, 0.6, rng.int(0, 2), { tall: true });
    else place('heap', x, y, 0.8, rng.int(0, 2), { tall: true });
  }
  // Rubble heaps around the back (near the walls and in the enclosure's gaps).
  for (let i = 0; i < 26; i++) {
    const side = rng.chance(0.5);
    const along = rng.range(-2, (side ? rect.y1 - rect.y0 : rect.x1 - rect.x0) - 1);
    const out = rng.range(1, 4.6);
    place(rng.chance(0.6) ? 'heap' : 'rubble', side ? rect.x0 - out : rect.x0 + along, side ? rect.y0 + along : rect.y0 - out, 0.7, rng.int(0, 2), { tall: true });
  }
  // Beyond the camera-side walls: a low, broken outer kerb ~4 u out (ruin blocks of the lowest
  // variant), then low debris only — each kind far enough out that nothing reaches the wall stubs.
  for (let t = rect.y0 + 1; t < rect.y1 + 3; t++) {
    if (rng.chance(0.45)) continue;
    place('ruin', rect.x1 + 4 + 0.5 + rng.range(-0.08, 0.08), t + 0.5, 0.5, 3, { height: 0.8 });
  }
  for (let t = rect.x0 + 1; t < rect.x1 + 3; t++) {
    if (rng.chance(0.45)) continue;
    place('ruin', t + 0.5, rect.y1 + 4 + 0.5 + rng.range(-0.08, 0.08), 0.5, 3, { height: 0.8 });
  }
  for (let i = 0; i < 60; i++) {
    const side = rng.chance(0.5);
    const along = rng.range(0, (side ? rect.y1 - rect.y0 : rect.x1 - rect.x0) + ring * 0.6);
    const out = rng.range(1.7, ring - 0.8);
    const x = side ? rect.x1 + out : rect.x0 + along, y = side ? rect.y0 + along : rect.y1 + out;
    if (nearPath(x, y, 1.1)) continue;
    place(rng.chance(0.55) ? 'rubble' : 'heap', x, y, 0.6, rng.int(0, 2), { shade: Math.max(0.42, 0.9 - outerDistance(rect, x, y) * 0.06) });
  }
  plan.objects.sort((a, b) => a.x + a.y - (b.x + b.y));

  // Roots creeping from under every wall, chains lying in the debris.
  const rim = (out0: number, out1: number): { x: number; y: number } => {
    const e = rng.int(0, 3), t = rng.next(), o = rng.range(out0, out1);
    const w = rect.x1 - rect.x0, h = rect.y1 - rect.y0;
    if (e === 0) return { x: rect.x0 - o, y: rect.y0 + t * h };
    if (e === 1) return { x: rect.x0 + t * w, y: rect.y0 - o };
    if (e === 2) return { x: rect.x1 + o, y: rect.y0 + t * h };
    return { x: rect.x0 + t * w, y: rect.y1 + o };
  };
  for (let i = 0; i < 22; i++) {
    const p = rim(0.25, 1.6);
    if (nearPath(p.x, p.y, 1.2)) continue;
    plan.decals.push(ITEM('roots', p.x, p.y, rng.int(0, 2), rng, groundShade(outerDistance(rect, p.x, p.y)), rng.range(0.9, 1.3)));
  }
  for (let i = 0; i < 8; i++) {
    const p = rim(1.2, 5);
    if (nearPath(p.x, p.y, 1)) continue;
    plan.decals.push(ITEM('chain', p.x, p.y, rng.int(0, 1), rng, groundShade(outerDistance(rect, p.x, p.y))));
  }

  // Dim cool haze lights spaced around the ring, ~4.5 u out.
  {
    const w = rect.x1 - rect.x0, h = rect.y1 - rect.y0, out = 4.5, step = 8.5;
    for (let t = -out; t <= w + out + 1e-6; t += step) { plan.hazes.push({ x: rect.x0 + t, y: rect.y0 - out }, { x: rect.x0 + t, y: rect.y1 + out }); }
    for (let t = -out + step; t < h + out - 1e-6; t += step) { plan.hazes.push({ x: rect.x0 - out, y: rect.y0 + t }, { x: rect.x1 + out, y: rect.y0 + t }); }
  }

  // Baked fog banks over the middle distance.
  for (let i = 0; i < 16; i++) {
    const p = rim(2.5, ring - 1);
    plan.fog.push(ITEM('fog', p.x, p.y, 0, rng, 1, rng.range(3, 5.5), rng.range(0.07, 0.13)));
  }
  return plan;
}
