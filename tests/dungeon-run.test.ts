/**
 * The dungeon.sim floor runner in `npm test` (fast guard; the sweep and the P50 / P90 bounds are dungeon.sim): a bot
 * walks a generated floor's full-clear tour through chamber worlds — doors, the reliquary detour, the stairs / the
 * sealed gate — and the RoomStart / RoomProgress / exitTarget round trip keeps every room cleared once.
 */
import { describe, expect, it } from 'vitest';
import { generateFloor } from '../src/sim/dungeon/generate';
import { DUNGEON_PACE } from './balance/dungeonPace';
import { LOW_PACE_WARN_SEC, TARGET_FLOOR_SEC, floorTour, runFloor } from './balance/dungeonRun';

describe('dungeon floor runner (B; dungeon.sim)', () => {
  it('the tour starts at the entry, visits every regular room through adjacent doors and ends at the exit', () => {
    for (const s of [1, 2, 3]) {
      const l = generateFloor(s, 1, 1 + (s % 3));
      const t = floorTour(l, true);
      expect(t[0]).toBe(l.entry);
      expect(t.at(-1)).toBe(l.exit);
      // Every room but the Vigil's arena (floor 3, GEN_VERSION 2: the floor ends at the antechamber; boss.sim fights it).
      for (const r of l.rooms) if (r.role === 'boss') expect(t).not.toContain(r.id); else expect(t).toContain(r.id);
      for (let i = 1; i < t.length; i++) {
        const a = t[i - 1], b = t[i];
        expect(l.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a)), `${a} -> ${b}`).toBe(true);
      }
    }
  });

  it('a reactive bot clears Descent I and V floors (incl. the reliquary) and takes the exit', () => {
    for (const [d, s] of [[1, 3], [5, 7]] as const) {
      const l = generateFloor(2000 + s, d, 1 + (s % 3));
      const r = runFloor('reactive', l, s, { secret: true, immortal: true });
      expect(r.done, r.note).toBe(true);
      expect(r.roomsCleared).toBe(r.regularRooms);
      expect(r.visits.some((v) => v.role === 'secret')).toBe(true);
      expect(r.kills).toBeGreaterThan(15);
      expect(r.seconds).toBeLessThan(300);
      expect(r.ladderRefalls).toBe(0);
    }
  });

  it('QA Q1/Q22: after the ladder the bot walks on to the next door without falling back through the trapdoor (counted, not hidden)', () => {
    // dungeon.sim seeds where the ladder arrival used to re-arm the trapdoor at once (D I s2 / D V s2: floor 3).
    for (const [d, s] of [[1, 2], [5, 2]] as const) {
      const r = runFloor('reactive', generateFloor(1000 + s, d, 1 + (s % 3)), s, { secret: true, immortal: true });
      expect(r.done, r.note).toBe(true);
      expect(r.visits.some((v) => v.role === 'secret')).toBe(true);
      expect(r.ladderRefalls).toBe(0);
      expect(r.unplannedTrapdoorExits).toBe(0);
    }
  });

  it('tests/balance/dungeonPace.ts is the committed dungeon.sim output (A imports it)', () => {
    expect(DUNGEON_PACE.floors).toBe(128);
    expect(DUNGEON_PACE.roles.combat.firstSec).toBeGreaterThan(0);
    expect(DUNGEON_PACE.botFloorSecP50 * DUNGEON_PACE.humanPace).toBeLessThanOrEqual(300);
    // Review B-7: the file carries the human estimate, the SPEC target and the low-pace warning (P50 under 3:30), so
    // A's per-hour rates cannot inherit a short floor silently.
    expect(DUNGEON_PACE.humanFloorSecP50).toBeCloseTo(DUNGEON_PACE.botFloorSecP50 * DUNGEON_PACE.humanPace, 0);
    expect(DUNGEON_PACE.targetFloorSecP50).toBe(TARGET_FLOOR_SEC.p50);
    expect(DUNGEON_PACE.lowPaceWarning != null).toBe(DUNGEON_PACE.humanFloorSecP50! < LOW_PACE_WARN_SEC);
  });
});
