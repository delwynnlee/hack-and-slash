/**
 * Wall blocks (SPEC §6.10; M2_PLAN §3.8 `render-walls`). Owner: stream D.
 *
 * Walls come from the static wall layout only, only for wall tiles 8-adjacent to walkable ground, full height at the
 * back and short on the camera side (judged locally, so one floor-view room never makes its neighbour's wall full),
 * bucketed per room. The arena keeps exactly its Inc 1 wall set.
 */
import { describe, expect, it } from 'vitest';
import { planWalls, walkableAt, FRONT_SCAN } from '../src/render/map/walls';
import { staticSolid } from '../src/render/map/staticSolid';
import { createArenaMap } from '../src/sim/arena';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import type { MapData } from '../src/sim/types';
import { fixtureLayout } from './fixtures/layouts';

/** The Inc 1 MapView.buildWalls rule: every solid tile; full when anything walkable lies beyond toward +x or +y. */
function inc1Walls(m: MapData): { x: number; y: number; full: boolean }[] {
  const out: { x: number; y: number; full: boolean }[] = [];
  const walk = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < m.width && y < m.height && m.solid[y * m.width + x] === 0 && m.floor[y * m.width + x] !== 0;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    if (m.solid[y * m.width + x] !== 1) continue;
    let full = false;
    for (let k = 1; x + k < m.width; k++) if (walk(x + k, y)) full = true;
    for (let k = 1; y + k < m.height; k++) if (walk(x, y + k)) full = true;
    out.push({ x, y, full });
  }
  return out;
}

describe('wall plan', () => {
  it('the arena keeps its Inc 1 wall blocks exactly (set and heights)', () => {
    const m = createArenaMap();
    expect(planWalls(m).map(({ x, y, full }) => ({ x, y, full }))).toEqual(inc1Walls(m));
  });

  it('an Ossuary chamber gets blocks only on edge walls: rock deeper in the mass is the rock plan\'s', () => {
    const l = fixtureLayout(1);
    for (const r of l.rooms) {
      const m = roomMap(l, r.id);
      const walls = staticSolid(m);
      const blocks = planWalls(m);
      const set = new Set(blocks.map((b) => b.y * m.width + b.x));
      let solidCount = 0;
      for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
        const i = y * m.width + x;
        if (walls[i] !== 1) { expect(set.has(i)).toBe(false); continue; }
        solidCount++;
        let edge = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && walkableAt(m, walls, x + dx, y + dy)) edge = true;
        expect(set.has(i), `${r.id}: ${x},${y}`).toBe(edge);
      }
      expect(blocks.length).toBeLessThan(solidCount);
      // The 12 × 12 W0 interior is ringed by walls: the back (low x / low y) rows are full, the camera-side rows short.
      const back = blocks.filter((b) => b.x === 2 && b.y > 2 && b.y < m.height - 3);
      const front = blocks.filter((b) => b.x === m.width - 3 && b.y > 2 && b.y < m.height - 3);
      expect(back.length).toBeGreaterThan(0);
      expect(back.every((b) => b.full)).toBe(true);
      expect(front.every((b) => !b.full)).toBe(true);
    }
  });

  it('floor view: a room\'s camera-side wall stays short although the next room lies beyond it', () => {
    const l = fixtureLayout(1);
    const m = floorMap(l);
    const rooms = mapDungeonInfo(m)!.rooms;
    const blocks = planWalls(m, rooms);
    // Two rooms side by side (x) whose door lane joins them.
    let checked = 0;
    for (const a of rooms) {
      const b = rooms.find((r) => r.y === a.y && r.x === a.x + a.w);
      if (!b) continue;
      const eastWallX = a.x + a.w - 2;
      const east = blocks.filter((w) => w.x === eastWallX && w.y > a.y + 2 && w.y < a.y + a.h - 3);
      expect(east.length).toBeGreaterThan(0);
      for (const w of east) expect(w.full, `room ${a.roomId} east wall ${w.x},${w.y}`).toBe(false);
      checked++;
    }
    expect(checked).toBeGreaterThan(2);
    expect(FRONT_SCAN).toBeLessThan(4);
  });

  it('floor view: every block is bucketed into a room; buckets hold only walls in or next to that room', () => {
    for (const n of [1, 2, 3] as const) {
      const l = fixtureLayout(n);
      const m = floorMap(l);
      const rooms = mapDungeonInfo(m)!.rooms;
      const blocks = planWalls(m, rooms);
      expect(blocks.length).toBeGreaterThan(0);
      for (const b of blocks) {
        const r = rooms.find((q) => q.roomId === b.roomId);
        expect(r, `${b.x},${b.y}`).toBeDefined();
        expect(b.x).toBeGreaterThanOrEqual(r!.x - 1); expect(b.x).toBeLessThan(r!.x + r!.w + 1);
        expect(b.y).toBeGreaterThanOrEqual(r!.y - 1); expect(b.y).toBeLessThan(r!.y + r!.h + 1);
      }
      // A floor needs far fewer blocks than it has wall tiles (≈ 1 per edge tile, ≤ 300 per room + neighbours).
      const perRoom = new Map<number, number>();
      for (const b of blocks) perRoom.set(b.roomId, (perRoom.get(b.roomId) ?? 0) + 1);
      for (const [, c] of perRoom) expect(c).toBeLessThan(150);
    }
  });
});
