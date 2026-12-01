/**
 * Secrets (SPEC §6.2, §6.5 step 7, §6.9; M2_PLAN §3.7 C1, §3.8 `dungeon-secret`): exactly one reliquary per floor,
 * reachable only through its trapdoor — no door edges, one 'secretLink' from a combat / transit / treasure host off
 * main-path indices 0–1 (a branch room with p 0.7), the trapdoor on one of the host template's `H`, outside its door
 * lanes, the arrival and ladder inside the reliquary. The runtime half (hidden tell, slam reveal, exits, ladder
 * arrival) is in tests/dungeon-director.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { killEntity } from '../src/sim/combat';
import { interactables, roomProgress } from '../src/sim/dungeon/director';
import { generateFloor } from '../src/sim/dungeon/generate';
import { roomFootprint } from '../src/sim/dungeon/layout';
import { floorMap } from '../src/sim/dungeon/stamp';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { Entity, Vec2 } from '../src/sim/types';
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
        // Inc 3 (SPEC §6.9; ENCOUNTER_VERSION 2): floors 2–3 guard the reliquary with 3 "ossuary keepers" husks.
        if (f === 1) expect(sec.encounter).toBeNull();
        else expect(sec.encounter!.packs.map((p) => p.defs.map((d) => d.defId))).toEqual([['husk', 'husk', 'husk']]);
        if (sec.encounter) for (const d of sec.encounter.packs[0].defs) expect(sec.spawns.some((s) => s.id === d.socket)).toBe(true);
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

  it('Inc 3 (SPEC §6.9, cut item 5 done): on floors 2–3 three keeper husks rise ≥ 4 u from the hero; the chest stays locked until they die', () => {
    for (const [seed, floor] of [[8, 2], [9, 3], [10, 1]] as const) {
      const l = generateFloor(seed, 1, floor);
      const { w, hero } = makeChamberWorld({ layout: l, roomId: l.secret.roomId, start: { arrival: 'trapdoor', secretRevealed: true } });
      const chest = (): string => interactables(w).find((v) => v.kind === 'chest')!.state;
      const foes = (): Entity[] => w.entities.filter((e) => e.kind === 'enemy' && e.alive && !e.remove);
      const spawnGaps: number[] = [];
      for (let n = 0; n < 240; n++) {
        hero!.health!.hp = hero!.health!.max;
        stepWorld(w, emptyIntent(), SIM_DT);
        for (const f of w.drainFx()) if (f.type === 'spawn') spawnGaps.push(Math.hypot(f.pos.x - hero!.pos.x, f.pos.y - hero!.pos.y));
      }
      if (floor === 1) { expect(foes(), `floor ${floor}`).toEqual([]); expect(chest()).toBe('idle'); continue; }
      expect(foes().map((e) => e.ai!.defId), `floor ${floor}`).toEqual(['husk', 'husk', 'husk']);
      expect(spawnGaps).toHaveLength(3);
      for (const g of spawnGaps) expect(g).toBeGreaterThanOrEqual(4 - 1e-6);
      expect(chest()).toBe('locked');
      for (const e of foes()) killEntity(w, e, hero!, null);
      for (let n = 0; n < 10; n++) stepWorld(w, emptyIntent(), SIM_DT);
      expect(chest()).toBe('idle');
      expect(roomProgress(w)).toMatchObject({ roomId: l.secret.roomId, cleared: true, killedSpawns: [0, 1, 2] });
    }
  });
});
