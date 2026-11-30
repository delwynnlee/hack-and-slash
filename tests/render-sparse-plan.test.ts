/**
 * Floor-view sparse chunk plan (SPEC §6.10 "Floor view render"; M2_PLAN §3.8 `render-sparse-plan`). Owner: stream D.
 *
 * The floor of a floor-view world is never baked whole: only the 512-point chunks touching a room rect dilated by 2
 * tiles exist, at res 1.25; at most SPARSE_LRU = 16 are live. For 50 seeds × 3 floors (`generateFloor`; on a branch
 * where `generateFloor` is still the W0 stub that is only the 3 authored layouts with the seed swapped in, and the
 * sweep becomes the real check once B's generator merges — it was run against inc2-B-fix 12d5f94), every room:
 *  - its own chunks fit the LRU with room to spare (≤ 11), so the camera never frames an evicted chunk of the room;
 *  - a walk through every room in door order, the hero at the room centre and at each door gap, keeps ≤ 16 chunks
 *    live, and once streaming settles every sparse chunk the phone viewport shows around the hero is resident;
 *  - every walkable tile of the floor lies in a sparse chunk (nothing walkable is left unbaked).
 * Wall budget: the depth-sorted layer holds the wall blocks the camera view meets (MapView.activateView, sparsePlan
 * "sorted-layer activation"), ≤ 300 at every room centre, door gap and interior spot on the phone and on a 4:3 tablet.
 * The first cut (current room + its door neighbours) reached 344 on generated floors (review D-fix 1).
 * Camera bounds: the current room ⊕ 1.5 u; in a door lane the union with the room across it.
 */
import { Container, type Renderer as PixiRenderer } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { MapView } from '../src/render/map/MapView';
import type { TextureBank } from '../src/render/paint/bank';
import { Renderer } from '../src/render/Renderer';
import type { World } from '../src/sim/world';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { ISO_X, ISO_Y } from '../src/render/constants';
import { roomCameraBounds, ROOM_CAMERA_PAD } from '../src/render/map/bounds';
import { CHUNK, chunkBytes } from '../src/render/map/chunks';
import {
  boxMeets, type IsoRect, laneNeighbour, PROP_BOX, rectChunks, SPARSE_DILATE, SPARSE_LRU, SPARSE_RES, SparseResidency, sparsePlan,
  WALL_BOX, wallAnchor, wantedChunks,
} from '../src/render/map/sparsePlan';
import { staticSolid } from '../src/render/map/staticSolid';
import { planWalls } from '../src/render/map/walls';
import { generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { floorMap } from '../src/sim/dungeon/stamp';
import type { MapData } from '../src/sim/types';

/** The phone viewport in iso points at the default zoom (852 × 393 pt at zoom ≈ 0.83), the feet at 0.47 of the height. */
const VIEW = { w: 852 / 0.83, h: 393 / 0.83, anchorY: 0.47, margin: 90 };

/** A 4:3 tablet: fitZoom keeps 16 tiles across (1024 pt), so the view is taller (768 pt). */
const TABLET = { w: 1024, h: 768, anchorY: 0.47, margin: 90 };

function viewRect(hero: { x: number; y: number }, v: { w: number; h: number; anchorY: number; margin: number } = VIEW): IsoRect {
  const ix = (hero.x - hero.y) * ISO_X, iy = (hero.x + hero.y) * ISO_Y;
  return {
    x0: ix - v.w / 2 - v.margin, x1: ix + v.w / 2 + v.margin,
    y0: iy - v.h * v.anchorY - v.margin, y1: iy + v.h * (1 - v.anchorY) + v.margin,
  };
}

function viewChunks(plan: ReturnType<typeof sparsePlan>, hero: { x: number; y: number }): string[] {
  const { x0, y0, x1, y1 } = viewRect(hero);
  const out: string[] = [];
  for (const c of plan.chunks.values()) if (c.x0 < x1 && c.x0 + CHUNK > x0 && c.y0 < y1 && c.y0 + CHUNK > y0) out.push(c.key);
  return out;
}

const SEEDS = Array.from({ length: 50 }, (_, i) => i * 7919 + 13);
const floors: { seed: number; floor: number; map: MapData }[] = [];
for (const seed of SEEDS) for (const floor of [1, 2, 3]) floors.push({ seed, floor, map: floorMap(generateFloor(seed, 1 + (seed % 5), floor)) });

/** Settle the residency toward `wanted` (one bake per frame), checking the cap on every step. */
function settle(res: SparseResidency, wanted: string[]): number {
  let frames = 0;
  res.touch(wanted);
  for (let s = res.step(wanted); s; s = res.step(wanted)) {
    if (s.evict) { expect(wanted).not.toContain(s.evict); res.remove(s.evict); }
    res.add(s.bake);
    expect(res.size).toBeLessThanOrEqual(SPARSE_LRU);
    frames++;
  }
  return frames;
}

describe('sparse chunk plan', () => {
  it('constants: res 1.25, dilate 2 tiles, LRU 16 (≤ 26 MB resident)', () => {
    expect([SPARSE_RES, SPARSE_DILATE, SPARSE_LRU]).toEqual([1.25, 2, 16]);
    expect((SPARSE_LRU * chunkBytes(SPARSE_RES)) / (1024 * 1024)).toBeLessThanOrEqual(26);
  });

  it('rectChunks: exactly the grid chunks whose square meets the dilated rect\'s iso rhombus', () => {
    const r = { x: 17, y: 1, w: 16, h: 16 };
    const keys = rectChunks(r).map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    // Every corner of the dilated rect lies in one of them; a chunk far away does not.
    for (const [x, y] of [[15, -1], [35, -1], [35, 19], [15, 19]]) {
      const ix = (x - y) * ISO_X, iy = (x + y) * ISO_Y;
      const k = `${Math.floor(ix / CHUNK - 1e-9)},${Math.floor(iy / CHUNK - 1e-9)}`;
      expect(keys).toContain(k);
    }
    expect(keys).not.toContain('10,10');
  });

  it(`50 seeds × 3 floors: own chunks ≤ 11 per room, every walkable tile covered, ≤ ${SPARSE_LRU} chunks live on a walk`, () => {
    let maxOwn = 0, maxLive = 0, walks = 0;
    for (const { map } of floors) {
      const info = mapDungeonInfo(map)!;
      expect(info.presentation).toBe('floor');
      const plan = sparsePlan(info);
      for (const r of info.rooms) {
        const own = plan.byRoom.get(r.roomId)!;
        maxOwn = Math.max(maxOwn, own.length);
        expect(own.length).toBeLessThanOrEqual(r.w > 16 || r.h > 16 ? 11 : 8);
      }
      // Every walkable tile centre (and its sprite's anchor diamond) lies in a sparse chunk.
      const walls = staticSolid(map);
      const uncovered: string[] = [];
      for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
        const i = y * map.width + x;
        if (walls[i] !== 0 || map.floor[i] === 0) continue;
        const ix = (x - y) * ISO_X, iy = (x + y + 1) * ISO_Y;
        if (!plan.chunks.has(`${Math.floor(ix / CHUNK)},${Math.floor(iy / CHUNK)}`)) uncovered.push(`${x},${y}`);
      }
      expect(uncovered).toEqual([]);
      // Walk every room in door order: centre, then each door gap.
      const res = new SparseResidency();
      const order: number[] = [info.layout.rooms[0].id];
      for (let i = 0; i < order.length; i++) for (const n of plan.neighbours.get(order[i]) ?? []) if (!order.includes(n)) order.push(n);
      for (const roomId of order) {
        const r = info.rooms.find((q) => q.roomId === roomId)!;
        const room = info.layout.rooms.find((q) => q.id === roomId)!;
        const spots = [{ x: r.x + r.w / 2, y: r.y + r.h / 2 }, ...room.doors.map((d) => ({
          x: (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5 - info.origin.x, y: (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 - info.origin.y,
        }))];
        for (const hero of spots) {
          const wanted = wantedChunks(plan, roomId, hero, viewRect(hero));
          expect(wanted.length).toBeLessThanOrEqual(SPARSE_LRU);
          settle(res, wanted);
          maxLive = Math.max(maxLive, res.size);
          const missing = [...plan.byRoom.get(roomId)!, ...viewChunks(plan, hero)].filter((k) => !res.has(k));
          expect(missing, `room ${roomId}: own / view chunks not resident`).toEqual([]);
          walks++;
        }
      }
    }
    expect(maxOwn).toBeLessThanOrEqual(11);
    expect(maxLive).toBeLessThanOrEqual(SPARSE_LRU);
    expect(walks).toBeGreaterThan(150 * 12);
  }, 30_000);

  it('the residency never evicts a wanted chunk and fills nearest-first', () => {
    const res = new SparseResidency(3);
    expect(res.step(['a', 'b'])).toEqual({ bake: 'a', evict: null });
    res.add('a'); res.add('b'); res.add('c');
    expect(res.step(['a', 'b', 'c'])).toBeNull();
    expect(res.step(['a', 'b', 'd'])).toEqual({ bake: 'd', evict: 'c' });
    expect(res.step(['a', 'b', 'c', 'd'])).toBeNull(); // nothing may be evicted: the cap wins
    res.clear();
    expect(res.size).toBe(0);
  });
});

describe('floor-view sorted layer (walls by view, SPEC §6.10 ≤ 300)', () => {
  it('every room centre, door gap and interior spot: the wall blocks the view meets stay ≤ 300 (phone, 4:3 tablet)', () => {
    let maxPhone = 0, maxTablet = 0, maxPhoneAll = 0, spots = 0;
    for (const { map } of floors) {
      const info = mapDungeonInfo(map)!;
      const walls = planWalls(map).map((w) => wallAnchor(w.x, w.y));
      const props = map.props.filter((p) => p.kind !== 'bones').map((p) => ({ ix: (p.pos.x - p.pos.y) * ISO_X, iy: (p.pos.x + p.pos.y) * ISO_Y }));
      for (const r of info.rooms) {
        const room = info.layout.rooms.find((q) => q.id === r.roomId)!;
        const here = [{ x: r.x + r.w / 2, y: r.y + r.h / 2 }, ...room.doors.map((d) => ({
          x: (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5 - info.origin.x, y: (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 - info.origin.y,
        }))];
        for (let a = 0; a < 4; a++) here.push({ x: r.x + 2 + (r.w - 4) * ((a * 0.37) % 1), y: r.y + 2 + (r.h - 4) * ((a * 0.61) % 1) });
        for (const h of here) {
          const phone = viewRect(h), tablet = viewRect(h, TABLET);
          const nPhone = walls.filter((w) => boxMeets(w.ix, w.iy, WALL_BOX, phone)).length;
          maxPhone = Math.max(maxPhone, nPhone);
          maxPhoneAll = Math.max(maxPhoneAll, nPhone + props.filter((p) => boxMeets(p.ix, p.iy, PROP_BOX, phone)).length);
          maxTablet = Math.max(maxTablet, walls.filter((w) => boxMeets(w.ix, w.iy, WALL_BOX, tablet)).length);
          spots++;
        }
      }
    }
    expect(maxPhone).toBeLessThanOrEqual(300);
    expect(maxTablet).toBeLessThanOrEqual(300);
    // Walls and props together on the phone (the sorted layer's static sprites).
    expect(maxPhoneAll).toBeLessThanOrEqual(300);
    expect(maxPhone).toBeGreaterThan(50);
    expect(spots).toBeGreaterThan(150 * 12 * 6);
  }, 30_000);
});

describe('floor-view camera bounds', () => {
  it('current room ⊕ 1.5 u; in a door lane the union with the room across it', () => {
    const map = floors[0].map;
    const info = mapDungeonInfo(map)!;
    const room = info.layout.rooms[0];
    const r = info.rooms.find((q) => q.roomId === room.id)!;
    expect(roomCameraBounds(info.rooms, room.id)).toEqual({
      x0: r.x - ROOM_CAMERA_PAD, y0: r.y - ROOM_CAMERA_PAD, x1: r.x + r.w + ROOM_CAMERA_PAD, y1: r.y + r.h + ROOM_CAMERA_PAD, margin: 0,
    });
    expect(laneNeighbour(info, room.id, { x: r.x + r.w / 2, y: r.y + r.h / 2 })).toBeNull();
    const d = room.doors[0];
    const gap = { x: (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5 - info.origin.x, y: (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 - info.origin.y };
    expect(laneNeighbour(info, room.id, gap)).toBe(d.to);
    const o = info.rooms.find((q) => q.roomId === d.to)!;
    const u = roomCameraBounds(info.rooms, room.id, d.to)!;
    expect(u.x0).toBe(Math.min(r.x, o.x) - ROOM_CAMERA_PAD);
    expect(u.x1).toBe(Math.max(r.x + r.w, o.x + o.w) + ROOM_CAMERA_PAD);
    expect(u.y0).toBe(Math.min(r.y, o.y) - ROOM_CAMERA_PAD);
    expect(u.y1).toBe(Math.max(r.y + r.h, o.y + o.h) + ROOM_CAMERA_PAD);
  });
});

describe('Renderer floor view wiring (no GL)', () => {
  it('camera bounds follow the room under the hero, the union in a door lane, and the next room once across', () => {
    const { w, hero, layout } = makeChamberWorld({ presentation: 'floor' });
    const info = mapDungeonInfo(w.map)!;
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    const update = (r as unknown as { updateFloorBounds(w: World, i: typeof info): number }).updateFloorBounds.bind(r);
    const room = layout.rooms.find((q) => q.id === layout.entry)!;
    const rect = info.rooms.find((q) => q.roomId === room.id)!;
    hero!.pos.x = rect.x + rect.w / 2; hero!.pos.y = rect.y + rect.h / 2;
    expect(update(w, info)).toBe(room.id);
    expect(r.camera.bounds).toEqual(roomCameraBounds(info.rooms, room.id));
    const d = room.doors[0];
    hero!.pos.x = (d.tiles[0].x + d.tiles[1].x) / 2 + 0.5 - info.origin.x;
    hero!.pos.y = (d.tiles[0].y + d.tiles[1].y) / 2 + 0.5 - info.origin.y;
    const here = update(w, info);
    expect(r.camera.bounds).toEqual(roomCameraBounds(info.rooms, here, here === room.id ? d.to : room.id));
    const o = info.rooms.find((q) => q.roomId === d.to)!;
    hero!.pos.x = o.x + o.w / 2; hero!.pos.y = o.y + o.h / 2;
    expect(update(w, info)).toBe(d.to);
    expect(r.camera.bounds).toEqual(roomCameraBounds(info.rooms, d.to));
  });

  it('MapView refuses a full bake of a floor-view map (≈ 40–50 chunks): the sparse baker owns it', () => {
    const { w } = makeChamberWorld({ presentation: 'floor' });
    const mv = new MapView({} as TextureBank, new Container(), new Container());
    mv.bake(w.map, {} as PixiRenderer, 1.5);
    expect(mv.refusedFloorBakes).toBe(1);
    expect(mv.bakedKey).toBe('');
    expect(mv.residentBytes()).toBe(0);
    expect(mv.liveSparseChunks).toBe(0);
  });
});
