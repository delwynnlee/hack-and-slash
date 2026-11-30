/**
 * Bake-probe inputs (SPEC §9 Inc 1 chamber probe; pure parts of src/render/probe). The GPU timings themselves run
 * on the device (Settings → Device tests → Dungeon bake probe); this checks what is baked, the Inc 2 sparse-floor probe's
 * door tour and its gate verdict. DOM-free. The probe itself runs in node in render-floorview-node (stub renderer).
 */
import { describe, expect, it } from 'vitest';
import { fallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { CHAMBER_SIZE, median, probeChamberMap } from '../src/render/probe/chamber';
import { FLOOR_GATE, floorGateOf, probeTour, TOUR_STEP_U, TOUR_VIEW, tourView } from '../src/render/probe/sparseProbe';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { floorMap } from '../src/sim/dungeon/stamp';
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

describe('sparse-floor probe (Inc 2: the real sparse baker on an authored 13-room floor)', () => {
  it('tours every room over its real doors: entry first, centre → door gap → next centre and back, ≤ 0.5 u steps', () => {
    for (const f of [1, 2, 3]) {
      const layout = fallbackLayout(0, 1, f);
      const info = mapDungeonInfo(floorMap(layout))!;
      const tour = probeTour(info);
      const entry = layout.rooms.find((r) => r.role === 'entry')!;
      const er = info.rooms.find((q) => q.roomId === entry.id)!;
      expect(tour[0]).toEqual({ roomId: entry.id, hero: { x: er.x + er.w / 2, y: er.y + er.h / 2 }, crossing: false });
      // Every room but the secret (reached by the trapdoor, not a door); the tour ends where it began.
      expect(new Set(tour.map((s) => s.roomId)).size).toBe(layout.rooms.length - 1);
      expect(tour[tour.length - 1].hero).toEqual(tour[0].hero);
      let crossings = 0;
      for (let i = 1; i < tour.length; i++) {
        const a = tour[i - 1], b = tour[i];
        expect(Math.hypot(b.hero.x - a.hero.x, b.hero.y - a.hero.y)).toBeLessThanOrEqual(TOUR_STEP_U + 1e-9);
        const r = info.rooms.find((q) => q.roomId === b.roomId)!;
        expect(b.hero.x >= r.x && b.hero.x <= r.x + r.w && b.hero.y >= r.y && b.hero.y <= r.y + r.h).toBe(true);
        expect(b.crossing).toBe(b.roomId !== a.roomId);
        if (b.crossing) {
          crossings++;
          // Every crossing is between door neighbours (never through rock or the secret link).
          expect(layout.edges.some((e) => e.kind === 'door' && ((e.a === a.roomId && e.b === b.roomId) || (e.b === a.roomId && e.a === b.roomId)))).toBe(true);
        }
      }
      // A depth-first tour crosses each tree door twice (in and back).
      expect(crossings).toBe(2 * (layout.rooms.length - 2));
    }
  });

  it('tourView: the phone view (16 tiles across) with the 90-point margin, centred on the hero', () => {
    const v = tourView({ x: 10, y: 4 });
    expect(v.x1 - v.x0).toBe(TOUR_VIEW.w + 2 * TOUR_VIEW.margin);
    expect(v.y1 - v.y0).toBe(TOUR_VIEW.h + 2 * TOUR_VIEW.margin);
    expect((v.x0 + v.x1) / 2).toBe((10 - 4) * 32);
    expect((v.y0 + v.y1) / 2).toBe((10 + 4) * 16);
  });

  it('gate verdict: passes only with every probe threshold met (SPEC §6.1) and no cap hit', () => {
    const ok = { entryMs: 180, entryChunks: 14, chunkMedianMs: 1.2, chunkMaxMs: 3.1, peakRtMB: 25.0, liveChunksMax: 16, capped: false };
    expect(floorGateOf(ok)).toEqual({ source: 'sparse', ...ok, pass: true });
    expect(FLOOR_GATE).toEqual({ entryMs: 250, chunkMs: 4, rtMB: 32 });
    expect(floorGateOf({ ...ok, entryMs: 251 }).pass).toBe(false);
    expect(floorGateOf({ ...ok, chunkMaxMs: 4.01 }).pass).toBe(false);
    expect(floorGateOf({ ...ok, peakRtMB: 32.1 }).pass).toBe(false);
    expect(floorGateOf({ ...ok, liveChunksMax: 17 }).pass).toBe(false);
    expect(floorGateOf({ ...ok, capped: true }).pass).toBe(false);
  });

  it('median', () => {
    expect(median([])).toBe(0);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});
