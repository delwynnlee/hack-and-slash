/**
 * Secrets (SPEC §6.2, §6.5 step 7, §6.9; M2_PLAN §3.7 C1, §3.8 `dungeon-secret`): exactly one reliquary per floor,
 * reachable only through its trapdoor — no door edges, one 'secretLink' from a combat / transit / treasure host off
 * main-path indices 0–1 (a branch room with p 0.7), the trapdoor on one of the host template's `H`, outside its door
 * lanes, the arrival and ladder inside the reliquary. The runtime half (hidden tell, slam reveal, exits, ladder
 * arrival) is in tests/dungeon-director.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { interactables } from '../src/sim/dungeon/director';
import { generateFloor } from '../src/sim/dungeon/generate';
import { roomFootprint } from '../src/sim/dungeon/layout';
import { floorMap } from '../src/sim/dungeon/stamp';
import type { Vec2 } from '../src/sim/types';
import { makeChamberWorld } from './helpers/dungeonWorld';

const inside = (p: Vec2, r: { x0: number; y0: number; x1: number; y1: number }): boolean => p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1;

describe('the secret reliquary (C1: exactly 1 per floor, only via its trapdoor)', () => {
  it('300 floors: one secret, no doors, one link from a legal host; branch hosts ≈ 70 %', () => {
    let branch = 0, n = 0;
    for (let s = 1; s <= 100; s++) {
      for (const f of [1, 2, 3]) {
        const l = generateFloor(5000 + s, 3, f);
        n++;
        const secrets = l.rooms.filter((r) => r.role === 'secret');
        expect(secrets).toHaveLength(1);
        const sec = secrets[0];
        expect(sec.id).toBe(l.secret.roomId);
        expect(sec.doors).toEqual([]);
        expect(sec.encounter).toBeNull();
        expect(l.edges.filter((e) => e.kind === 'door' && (e.a === sec.id || e.b === sec.id))).toEqual([]);
        expect(l.edges.filter((e) => e.kind === 'secretLink')).toEqual([expect.objectContaining({ a: l.secret.hostId, b: sec.id })]);
        const host = l.rooms.find((r) => r.id === l.secret.hostId)!;
        expect(['combat', 'transit', 'treasure']).toContain(host.role);
        expect(l.mainPath.slice(0, 2)).not.toContain(host.id);
        if (!host.critical) branch++;
        expect(inside(l.secret.trapdoor, roomFootprint(l, host.id))).toBe(true);
        const fp = roomFootprint(l, sec.id);
        expect(inside(l.secret.arrival, fp) && inside(l.secret.ladder, fp)).toBe(true);
        expect(Math.hypot(l.secret.arrival.x - l.secret.ladder.x, l.secret.arrival.y - l.secret.ladder.y)).toBeGreaterThan(1);
        // The trapdoor stays clear of the host's door lanes (2 wide × 2 deep inside every door).
        for (const d of host.doors) for (const t of d.tiles) expect(Math.hypot(l.secret.trapdoor.x - (t.x + 0.5), l.secret.trapdoor.y - (t.y + 0.5))).toBeGreaterThan(2);
      }
    }
    expect(branch / n).toBeGreaterThan(0.6);
    expect(branch / n).toBeLessThan(0.85);
  });

  it('the floor map walls the reliquary off; the trapdoor and the ladder are walkable', () => {
    for (const s of [1, 2, 3, 4]) {
      const l = generateFloor(s, 2, 1 + (s % 3));
      const m = floorMap(l);
      const fp = roomFootprint(l, l.secret.roomId);
      // Every tile on the footprint's outer ring is rock: no corridor reaches the reliquary.
      for (let x = fp.x0; x < fp.x1; x++) for (const y of [fp.y0, fp.y1 - 1]) expect(m.solid[y * m.width + x]).toBe(1);
      for (let y = fp.y0; y < fp.y1; y++) for (const x of [fp.x0, fp.x1 - 1]) expect(m.solid[y * m.width + x]).toBe(1);
      for (const p of [l.secret.trapdoor, l.secret.ladder, l.secret.arrival]) expect(m.solid[Math.floor(p.y) * m.width + Math.floor(p.x)]).toBe(0);
    }
  });

  it('a reliquary chamber lists no doors: the ladder is its only way out', () => {
    const l = generateFloor(8, 1, 2);
    const views = interactables(makeChamberWorld({ layout: l, roomId: l.secret.roomId, start: { arrival: 'trapdoor', secretRevealed: true } }).w);
    expect(views.filter((v) => v.kind === 'door')).toEqual([]);
    expect(views.map((v) => v.kind).sort()).toEqual(['chest', 'ladder']);
  });
});
