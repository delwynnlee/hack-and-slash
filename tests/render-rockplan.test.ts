/**
 * The Ossuary rock plan (SPEC §6.10; M2_PLAN §3.8 `render-rockplan`). Owner: stream D.
 *
 * `planOuterZone` branches on theme 'ossuary' to the rock plan (OUTER_ZONE_VERSION 4, ring 6 u): rock on every tile
 * that is neither walkable nor under a floor-backed wall block, out to the ring, darkening to soot; corridor stubs out
 * of every door gap at the map edge; veins, ember cracks (≤ 3 smoulders), stacked stone behind the back walls only.
 */
import { describe, expect, it } from 'vitest';
import { floorBakeKey } from '../src/render/map/bakeKey';
import { lowClearance, OUTER_ZONE_VERSION, planOuterZone, tallAllowed } from '../src/render/map/outerPlan';
import { staticSolid } from '../src/render/map/staticSolid';
import { planWalls, walkableAt } from '../src/render/map/walls';
import { MAX_SMOULDERS, planRock, ROCK_RING, rockField, rockShade, STACK_HEIGHTS, STUB_LEN } from '../src/render/dungeon/rockPlan';
import { createArenaMap } from '../src/sim/arena';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import { fixtureLayout } from './fixtures/layouts';

const layout = fixtureLayout(1);
const tileKey = (x: number, y: number): string => `${Math.floor(x)},${Math.floor(y)}`;

describe('rock plan (chamber)', () => {
  it('replaces the courtyard outer zone on Ossuary maps only, and is deterministic for the content', () => {
    expect(OUTER_ZONE_VERSION).toBe(4);
    const m = roomMap(layout, layout.entry);
    const p = planOuterZone(m);
    expect(p.ring).toBe(ROCK_RING);
    expect(p.ground.every((g) => g.kind === 'rock' || g.kind === 'stub')).toBe(true);
    expect(JSON.stringify(planOuterZone(roomMap(layout, layout.entry)))).toBe(JSON.stringify(p));
    expect(planOuterZone(createArenaMap()).ground.some((g) => g.kind === 'earth')).toBe(true);
    expect(planOuterZone(createArenaMap()).ground.some((g) => g.kind === 'rock')).toBe(false);
    expect(floorBakeKey(m, 1.5)).toContain(':o4:');
  });

  it('rock covers every non-walkable tile without a floor-backed wall block, inside the map and out to the ring', () => {
    for (const r of layout.rooms) {
      const m = roomMap(layout, r.id);
      const p = planRock(m);
      const walls = staticSolid(m);
      const rock = new Set(p.ground.filter((g) => g.kind === 'rock').map((g) => tileKey(g.x, g.y)));
      const stub = new Set(p.ground.filter((g) => g.kind === 'stub').map((g) => tileKey(g.x, g.y)));
      const blocks = new Set(planWalls(m).filter((w) => m.floor[w.y * m.width + w.x] !== 0).map((w) => `${w.x},${w.y}`));
      for (let y = -ROCK_RING; y < m.height + ROCK_RING; y++) {
        for (let x = -ROCK_RING; x < m.width + ROCK_RING; x++) {
          const k = `${x},${y}`;
          const inside = x >= 0 && y >= 0 && x < m.width && y < m.height;
          if (inside && walkableAt(m, walls, x, y)) { expect(rock.has(k) || stub.has(k), `walkable ${k}`).toBe(false); continue; }
          if (inside && blocks.has(k)) { expect(rock.has(k), `block ${k}`).toBe(false); continue; }
          if (stub.has(k)) continue;
          const outside = Math.hypot(Math.max(0, -x - 0.5, x + 0.5 - m.width), Math.max(0, -y - 0.5, y + 0.5 - m.height));
          if (outside <= ROCK_RING) expect(rock.has(k), `room ${r.id}: rock at ${k}`).toBe(true);
        }
      }
    }
  });

  it('runs a corridor stub out of every door gap of the chamber, kept clear of standing rock', () => {
    for (const r of layout.rooms) {
      const m = roomMap(layout, r.id);
      const o = mapDungeonInfo(m)!.origin;
      const p = planRock(m);
      const stub = new Set(p.ground.filter((g) => g.kind === 'stub').map((g) => tileKey(g.x, g.y)));
      const step = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;
      for (const d of r.doors) {
        const [dx, dy] = step[d.edge];
        for (const t of d.tiles) {
          // Walk the lane to the map edge, then STUB_LEN tiles beyond.
          let x = t.x - o.x, y = t.y - o.y;
          while (x + dx >= 0 && y + dy >= 0 && x + dx < m.width && y + dy < m.height) { x += dx; y += dy; }
          for (let k = 1; k <= STUB_LEN; k++) expect(stub.has(`${x + dx * k},${y + dy * k}`), `room ${r.id} door ${d.id} step ${k}`).toBe(true);
        }
      }
      expect(p.paths.length).toBe(stub.size);
      for (const o2 of p.objects) for (const q of p.paths) expect(Math.hypot(o2.x - q.x, o2.y - q.y)).toBeGreaterThan(1.3);
    }
  });

  it('darkens with distance from walkable ground to soot at the ring; stubs fade as they run out', () => {
    expect(rockShade(0.5)).toBeCloseTo(1, 5);
    expect(rockShade(ROCK_RING)).toBeLessThan(0.25);
    for (let d = 0; d < ROCK_RING; d += 0.5) expect(rockShade(d + 0.5)).toBeLessThanOrEqual(rockShade(d));
    const m = roomMap(layout, layout.entry);
    const f = rockField(m);
    const p = planRock(m);
    for (const g of p.ground) {
      const i = (Math.floor(g.y) - f.y0) * f.w + (Math.floor(g.x) - f.x0);
      expect(g.shade).toBeCloseTo(rockShade(Math.min(f.d[i], ROCK_RING)) * (g.kind === 'stub' ? 0.95 : 1), 5);
    }
    const far = p.ground.filter((g) => g.kind === 'rock' && g.shade < 0.3).length;
    expect(far).toBeGreaterThan(50);
  });

  it('veins and ember cracks sit on rock; at most 3 well-spread smoulders, each on an ember crack', () => {
    for (const r of layout.rooms) {
      const p = planRock(roomMap(layout, r.id));
      const rock = new Set(p.ground.filter((g) => g.kind === 'rock').map((g) => tileKey(g.x, g.y)));
      for (const d of p.decals) {
        expect(['vein', 'ember']).toContain(d.kind);
        expect(rock.has(tileKey(d.x, d.y)) || rock.has(tileKey(d.x + 0.3, d.y)) || rock.has(tileKey(d.x - 0.3, d.y)) || rock.has(tileKey(d.x, d.y + 0.3)) || rock.has(tileKey(d.x, d.y - 0.3))).toBe(true);
      }
      expect(p.smoulders.length).toBeLessThanOrEqual(MAX_SMOULDERS);
      for (const s of p.smoulders) expect(p.decals.some((d) => d.kind === 'ember' && d.x === s.x && d.y === s.y)).toBe(true);
      for (let i = 0; i < p.smoulders.length; i++) for (let j = 0; j < i; j++) {
        expect(Math.hypot(p.smoulders[i].x - p.smoulders[j].x, p.smoulders[i].y - p.smoulders[j].y)).toBeGreaterThanOrEqual(6);
      }
      expect(p.fog).toEqual([]);
      expect(p.hazes).toEqual([]);
    }
  });

  it('stacked stone stands behind the back walls only; the camera side gets low rubble far enough out; nothing in the map', () => {
    let stacks = 0;
    for (const r of layout.rooms) {
      const m = roomMap(layout, r.id);
      const p = planRock(m);
      for (const o of p.objects) {
        expect(o.x < 0 || o.y < 0 || o.x >= m.width || o.y >= m.height, `${o.kind} at ${o.x},${o.y}`).toBe(true);
        if (o.kind === 'stack') stacks++;
        if (tallAllowed(p.rect, o.x, o.y)) continue;
        const h = o.kind === 'stack' ? STACK_HEIGHTS[o.variant] : 0.4;
        const d = Math.max(o.x - p.rect.x1, o.y - p.rect.y1, p.rect.x0 - o.x, p.rect.y0 - o.y);
        expect(d + 1.5, `${o.kind} too close to a camera-side wall`).toBeGreaterThanOrEqual(lowClearance(h) - 1e-9);
      }
      for (let i = 1; i < p.objects.length; i++) expect(p.objects[i].x + p.objects[i].y).toBeGreaterThanOrEqual(p.objects[i - 1].x + p.objects[i - 1].y);
    }
    expect(stacks).toBeGreaterThan(layout.rooms.length * 2);
  });
});

describe('rock plan (floor view map)', () => {
  it('fills the rock between rooms and the unused cells; no stubs (no door reaches the floor edge)', () => {
    for (const n of [1, 2, 3] as const) {
      const l = fixtureLayout(n);
      const m = floorMap(l);
      const p = planRock(m);
      expect(p.ground.some((g) => g.kind === 'stub')).toBe(false);
      const rock = new Set(p.ground.filter((g) => g.kind === 'rock').map((g) => tileKey(g.x, g.y)));
      const walls = staticSolid(m);
      const blocks = new Set(planWalls(m).filter((w) => m.floor[w.y * m.width + w.x] !== 0).map((w) => `${w.x},${w.y}`));
      for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
        if (walkableAt(m, walls, x, y) || blocks.has(`${x},${y}`)) continue;
        expect(rock.has(`${x},${y}`), `${n}: ${x},${y}`).toBe(true);
      }
    }
  });
});
