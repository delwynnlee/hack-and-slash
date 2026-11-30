/**
 * Bake-probe inputs (SPEC §9 Inc 1 chamber probe; pure parts of src/render/probe). The GPU timings themselves run
 * on the device (Settings → Device tests → Dungeon bake probe); this checks what is baked, the Inc 2 sparse-floor probe's
 * walk and its gate verdict. DOM-free.
 */
import { describe, expect, it } from 'vitest';
import { fallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { CHAMBER_SIZE, median, probeChamberMap } from '../src/render/probe/chamber';
import { FLOOR_GATE, floorGateOf, probeWalk } from '../src/render/probe/sparseProbe';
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
  it('walks every room once in door order from the entry, the hero at each room centre', () => {
    const layout = fallbackLayout(0, 1, 1);
    const info = mapDungeonInfo(floorMap(layout))!;
    const walk = probeWalk(info);
    expect(walk.length).toBe(layout.rooms.length - 1); // every room but the secret (reached by the trapdoor, not a door)
    expect(walk[0].roomId).toBe(layout.rooms.find((r) => r.role === 'entry')!.id);
    expect(new Set(walk.map((w) => w.roomId)).size).toBe(walk.length);
    // Each step after the first is a door neighbour of an earlier step.
    for (let i = 1; i < walk.length; i++) {
      const prev = new Set(walk.slice(0, i).map((w) => w.roomId));
      expect(layout.edges.some((e) => e.kind === 'door' && ((e.a === walk[i].roomId && prev.has(e.b)) || (e.b === walk[i].roomId && prev.has(e.a))))).toBe(true);
    }
    for (const w of walk) {
      const r = info.rooms.find((q) => q.roomId === w.roomId)!;
      expect(w.hero).toEqual({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    }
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
