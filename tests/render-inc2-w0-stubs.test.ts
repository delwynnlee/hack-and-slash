/**
 * Inc 2 W0 delta, stream D (M2_PLAN §3.4; SPEC §2.9 W0 stub rules, §6.10; Inc 1 precedent 4a34088 — D had no W0 stub
 * file in Inc 1). Seeded by the lead; OWNER: stream D. Pins the documented defaults D replaces in Inc 2 — when you
 * replace one, edit only this file:
 *  - `staticSolid(map)` FINAL: `map.wallMask ?? map.solid`, the array itself (no copy). D migrates every render wall read
 *    to it (MapView walls / chunk bounds / floor Rng seed, floorBakeKey, decal seeds, buildWalls, outerPlan.ts,
 *    Renderer.mapBounds) and then adds the `render-mapkey` guard against `.solid[` reads elsewhere in src/render;
 *  - `Renderer.bakeStats()` Inc 2 fields at their pre-bake values; `streamChunks` REPLACED by D (floor view only: ≤ 1
 *    chunk on a frame under FLOOR_STREAM_WORK_CAP_MS; its timings in bakeStats().stream); `markTransitionFrame`
 *    REPLACED by D (the governor drops the synthetic SIM_DT sample of the frame after a swap);
 *  - the W0 rectangle stamp's maps carry what the rock plan and walls branch on (theme 'ossuary', a wallMask, the room
 *    rects in `mapDungeonInfo`), on the authored fixture floors.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { OSSUARY_THEME } from '../src/content/dungeons/ossuary/theme';
import { FLOOR_STREAM_WORK_CAP_MS } from '../src/render/constants';
import { staticSolid } from '../src/render/map/staticSolid';
import { Renderer } from '../src/render/Renderer';
import { createArenaMap } from '../src/sim/arena';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import { SIM_DT } from '../src/sim/step';
import { fixtureLayout } from './fixtures/layouts';

describe('staticSolid (D; final)', () => {
  it('returns the static wall layout: wallMask when present, else solid — the same array, never a copy', () => {
    const arena = createArenaMap();
    expect(staticSolid(arena)).toBe(arena.solid);
    const m = roomMap(fixtureLayout(1), 2);
    expect(staticSolid(m)).toBe(m.wallMask);
    // A sealed door changes `solid` only: the render view of the walls is unchanged.
    const door = fixtureLayout(1).rooms[2].doors[0];
    const o = mapDungeonInfo(m)!.origin;
    const before = [...staticSolid(m)];
    for (const t of door.tiles) m.solid[(t.y - o.y) * m.width + (t.x - o.x)] = 1;
    expect([...staticSolid(m)]).toEqual(before);
    expect([...m.solid]).not.toEqual(before);
  });
});

describe('Renderer Inc 2 W0 additions (D)', () => {
  it('bakeStats: the Inc 2 fields at their W0 values before any bake', () => {
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    expect(r.bakeStats()).toMatchObject({
      key: '', presentation: null, lastCached: false, residentFloors: 0, stream: { chunks: 0, lastMs: 0, maxMs: 0 },
      burst: { frames: 0, chunks: 0, maxChunks: 0, maxMs: 0 }, entryBakeMs: 0, liveChunks: 0, lruDrops: 0,
    });
  });

  it('streamChunks (D, Inc 2): floor view only, ≤ 1 chunk on a frame whose work stayed under the cap, timings in bakeStats', () => {
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    expect(FLOOR_STREAM_WORK_CAP_MS).toBe(6);
    // Before init (and outside the floor view) nothing streams.
    expect([r.streamChunks(0), r.streamChunks(5.9), r.streamChunks(20)]).toEqual([0, 0, 0]);
    // A floor view with chunks queued: the MapView's sparse floor renders one per call and reports its ms.
    const queue = [2.5, 3.5, -1];
    const calls: number[] = [];
    const internals = r as unknown as { sys: unknown; bakedPresentation: string | null };
    internals.sys = { app: { renderer: {} }, mapView: { streamSparse: (): number => { const ms = queue.shift() ?? -1; calls.push(ms); return ms; } } };
    internals.bakedPresentation = 'chamber';
    expect(r.streamChunks(1)).toBe(0); // a chamber never streams
    internals.bakedPresentation = 'floor';
    expect(r.streamChunks(FLOOR_STREAM_WORK_CAP_MS)).toBe(0); // at the cap: skipped, nothing asked
    expect(r.streamChunks(Number.NaN)).toBe(0);
    expect(calls).toEqual([]);
    expect([r.streamChunks(5.9), r.streamChunks(0.5), r.streamChunks(0.5)]).toEqual([1, 1, 0]); // the queue settled
    expect(calls).toEqual([2.5, 3.5, -1]);
    const st = (r as unknown as { streamStats: { chunks: number; lastMs: number; maxMs: number } }).streamStats;
    expect(st).toEqual({ chunks: 2, lastMs: 3.5, maxMs: 3.5 });
  });

  it('markTransitionFrame (D, Inc 2): the synthetic SIM_DT of the frame after a swap never enters the governor window', () => {
    // The real sequence (Game.ts, inc2-F-s1): frame S runs `launchWorld(…, { clock: 'transition' })` inside its work (the
    // bake and the teardown); its realDt is the interval BEFORE the swap, a real measurement. launchWorld calls
    // markTransitionFrame. Frame S+1's real interval holds the bake (report v3's transition bucket), but Game.ts hands the
    // renderer realDt = SIM_DT (SwapTiming: the stepper runs exactly one step) — not a measurement. The governor drops
    // that one sample; without the skip a fake 16.7 ms frame would enter its window after every chamber swap.
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    const gov = (r as unknown as { governor: { sample(dt: number): boolean } }).governor;
    const samples: number[] = [];
    gov.sample = (dt: number): boolean => { samples.push(dt); return false; };
    const govern = (r as unknown as { governFrame(w: { time: number }, dt: number): void }).governFrame.bind(r);
    const w = { time: 1 };
    govern(w, 0.024); // a gameplay frame
    expect(r.transitionFrameMarked).toBe(false);
    w.time = 1.02;
    govern(w, 0.025); // frame S: the swap runs inside it, after its realDt was measured
    r.markTransitionFrame(); // launchWorld(…, 'transition')
    expect(r.transitionFrameMarked).toBe(true);
    w.time = 1.04;
    govern(w, SIM_DT); // frame S+1: the synthetic step, skipped
    expect(r.transitionFrameMarked).toBe(false);
    w.time = 1.06;
    govern(w, 0.023); // S+2 onward: sampled again
    expect(samples).toEqual([0.024, 0.025, 0.023]);
  });
});

describe('what D bakes from in Inc 2 (the W0 stamp on the fixture floors)', () => {
  it('chamber and floor maps: theme ossuary, the Ossuary ambient, a wallMask, room rects and presentation in mapDungeonInfo', () => {
    for (const n of [1, 2, 3] as const) {
      const l = fixtureLayout(n);
      const f = floorMap(l);
      expect(f.theme).toBe('ossuary');
      expect(f.ambientColor).toBe(OSSUARY_THEME.ambient);
      expect(f.wallMask).toBeInstanceOf(Uint8Array);
      expect(mapDungeonInfo(f)?.presentation).toBe('floor');
      expect(mapDungeonInfo(f)?.rooms).toHaveLength(l.rooms.length);
      for (const r of l.rooms) {
        const m = roomMap(l, r.id);
        expect(m.width).toBe(16 * r.cells.w + 2);
        expect(m.height).toBe(16 * r.cells.h + 2);
        expect(mapDungeonInfo(m)).toMatchObject({ presentation: 'chamber', roomId: r.id });
      }
    }
  });
});
