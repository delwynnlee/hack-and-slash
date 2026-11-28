/**
 * Bake-probe inputs (SPEC §9 Inc 1 chamber probe; pure parts of src/render/probe). The GPU timings themselves run
 * on the device (Settings → Device tests → Dungeon bake probe); this checks what is baked and how the sparse
 * floor is extrapolated. DOM-free.
 */
import { describe, expect, it } from 'vitest';
import {
  CHAMBER_SIZE, chunksForRooms, median, neighbours, probeChamberMap, SPARSE_CHUNK_PT, sparseFloorChunks, sparseFloorRooms,
} from '../src/render/probe/chamber';
import { floorBakeKey } from '../src/render/map/bakeKey';

describe('synthetic chamber', () => {
  it('is a deterministic 28 × 28 walled chamber with props, built without the generator', () => {
    const a = probeChamberMap(), b = probeChamberMap();
    expect(a.width).toBe(CHAMBER_SIZE);
    expect(a.height).toBe(CHAMBER_SIZE);
    expect(floorBakeKey(a, 1.5)).toBe(floorBakeKey(b, 1.5));
    for (let i = 0; i < CHAMBER_SIZE; i++) {
      expect(a.solid[i]).toBe(1);
      expect(a.solid[i * CHAMBER_SIZE]).toBe(1);
    }
    expect(a.solid[14 * CHAMBER_SIZE + 14]).toBe(0);
    expect(a.floor.every((v) => v > 0)).toBe(true);
    expect(a.props.length).toBeGreaterThan(10);
  });
});

describe('sparse-floor extrapolation (13 rooms, 512 pt chunks, rooms dilated by 2 tiles)', () => {
  it('has 13 rooms (two 2 × 1), non-overlapping, and a connected neighbour graph', () => {
    const f = sparseFloorRooms();
    expect(f.rooms).toHaveLength(13);
    expect(f.cells.filter((c) => c.w === 2)).toHaveLength(2);
    for (let i = 0; i < f.rooms.length; i++) for (let j = i + 1; j < f.rooms.length; j++) {
      const a = f.rooms[i], b = f.rooms[j];
      expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1, `${i} / ${j} overlap`).toBe(false);
    }
    const seen = new Set([0]);
    const stack = [0];
    while (stack.length) for (const n of neighbours(f.cells, stack.pop() as number)) if (!seen.has(n)) { seen.add(n); stack.push(n); }
    expect(seen.size).toBe(13);
  });

  it('chunk counts: one room needs a handful, the entry set fewer than the whole floor, never the bounding rect', () => {
    const one = chunksForRooms([{ x0: 1, y0: 1, x1: 19, y1: 19 }]);
    expect(one).toBeGreaterThanOrEqual(2);
    expect(one).toBeLessThanOrEqual(9);
    const c = sparseFloorChunks();
    expect(c.rooms).toBe(13);
    expect(c.entryRooms).toBeGreaterThanOrEqual(2);
    expect(c.entry).toBeLessThan(c.all);
    // The floor's iso bounding rect would need far more chunks than the sparse set.
    const f = sparseFloorRooms();
    const x1 = Math.max(...f.rooms.map((r) => r.x1)), y1 = Math.max(...f.rooms.map((r) => r.y1));
    const bboxChunks = Math.ceil(((x1 + y1) * 32) / SPARSE_CHUNK_PT) * Math.ceil(((x1 + y1) * 16) / SPARSE_CHUNK_PT);
    expect(c.all).toBeLessThan(bboxChunks);
  });

  it('median', () => {
    expect(median([])).toBe(0);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});
