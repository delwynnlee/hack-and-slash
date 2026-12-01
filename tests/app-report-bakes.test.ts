/**
 * Report v3 bake figures of an expedition (SPEC §9 "Render", room rows; QA Q13, Q16). Owners: D (BakeStats), F (session).
 *
 *  - A room row's "bake ms" is the bake its launch performed (BakeStats.seq advanced since the launch began): a
 *    floor-view door crossing bakes nothing and reports 0, not the floor's entry bake again, nor a re-bake made in the
 *    room before it (a context-loss restore; verifier follow-up) (Q13).
 *  - "chamber bake p50/max (N bakes)" reads whole-map bakes only: a floor-view entry bake is on the "Floor view" line (Q13).
 *  - bakes, LRU drops and the bake p50/max count from the expedition's start: the title / Chapel backdrop's arena bake and
 *    an earlier expedition's drops stay out of this expedition's report (Q16).
 * Real ExpeditionSession, real Renderer + MapView (stub Pixi renderer, injected clock: 10 ms per chunk render).
 */
import { Container, Texture, TextureSource, type Renderer as PixiRenderer } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import type { ProfileService } from '../src/app/profile/types';
import { ExpeditionSession } from '../src/app/session/ExpeditionSession';
import type { SessionHost } from '../src/app/session/types';
import { M2Telemetry, type M2RenderStats } from '../src/app/telemetry/m2';
import { MemoryStorage } from '../src/persist/storage';
import { MapView } from '../src/render/map/MapView';
import type { TextureBank } from '../src/render/paint/bank';
import { Renderer } from '../src/render/Renderer';
import { createArenaMap } from '../src/sim/arena';
import { generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { roomMap } from '../src/sim/dungeon/stamp';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { World } from '../src/sim/world';

vi.mock('../src/render/map/outerZone', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/map/outerZone')>();
  const { Container: C } = await import('pixi.js');
  return { ...m, buildOuterZone: () => ({ container: new C(), bounds: { x0: 0, y0: 0, x1: 0, y1: 0 }, destroy: (): void => {} }) };
});

function stubBank(): TextureBank {
  const cache = new Map<string, Texture>();
  const tex = (k: string): Texture => {
    let t = cache.get(k);
    if (!t) { t = new Texture({ source: new TextureSource({ width: 64, height: 64 }) }); t.label = k; cache.set(k, t); }
    return t;
  };
  return { tex, entry: () => null } as unknown as TextureBank;
}

function profile(): ProfileService {
  const p = createProfileService({ mode: 'normal', storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 11 });
  p.load();
  return p;
}

interface Row { roomId: number; bakeMs: number; swapMs: number }
interface Rep { rooms: Row[]; render: { bakeP50: number | null; maxMs: number; bakes: number; lruDrops: number; recentMs: number[]; floor: { bakes: number; entryMaxMs: number } | null } | null }

/** The real Renderer + MapView behind a SessionHost (Renderer.setWorld's order: bounds, snap, bake). */
function rig(msPerChunk = 10) {
  const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
  const mv = new MapView(stubBank(), new Container(), new Container());
  const clock = { t: 0, per: msPerChunk };
  mv.now = () => clock.t;
  const pr = { render: (): void => { clock.t += clock.per; } } as unknown as PixiRenderer;
  const ri = r as unknown as { sys: unknown; bakeMap(w: World): void; updateFloorBounds(w: World, info: unknown): number };
  ri.sys = { mapView: mv, app: { renderer: pr } };
  r.camera.setViewport(874, 402);
  let telem: { m2: { report(): Rep } | null } | null = null;
  const h = { clock: 0, suspended: false };
  const host = {
    launchWorld: (w: World) => {
      ri.updateFloorBounds(w, mapDungeonInfo(w.map));
      const p = w.player()!.pos;
      r.camera.snapFraming(p.x, p.y);
      ri.bakeMap(w);
      return 1;
    },
    beginTelemetry: () => { telem = { m2: null, finished: false, observe: () => undefined, meta: { id: 'x' }, trackFades: () => undefined, fadeInEnded: () => undefined } as never; return telem as never; },
    closeTelemetry: () => undefined, telemetry: null, report: () => null, enterResults: () => undefined, quitToTitle: () => undefined,
    detach: () => undefined,
    ui: { showResults: () => undefined, showStairsSummary: () => undefined } as never,
    renderer: r,
    audio: { play: () => undefined, bakeBusyMs: 0, pendingBakes: 0 } as never, stats: {} as never, features: { enabled: () => true }, profile: null,
    now: () => h.clock, fade: () => undefined, suspend: () => { h.suspended = true; }, unsuspend: () => { h.suspended = false; },
  } as unknown as SessionHost;
  return { r, mv, pr, clock, h, host, report: (): Rep => telem!.m2!.report() };
}

describe('report v3 bake figures: room rows and the Render line', () => {
  it('floor view: a door crossing bakes nothing (row bake 0), and the entry bake is not a "chamber bake" (Q13)', () => {
    const { r, mv, h, host, report } = rig();
    const s = new ExpeditionSession({ profile: profile(), settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'floor', runSeed: 7, debugDrops: false });
    s.start(host);
    const entryMs = r.bakeStats().entryBakeMs;
    expect(entryMs).toBeGreaterThan(0);
    const w = s.world;
    const info = mapDungeonInfo(w.map)!;
    const entry = s.layout.rooms.find((q) => q.id === s.doc.current.roomId)!;
    const next = entry.doors[0].to;
    const rect = info.rooms.find((q) => q.roomId === next)!;
    const hero = w.player()!;
    hero.pos.x = hero.prevPos.x = rect.x + rect.w / 2;
    hero.pos.y = hero.prevPos.y = rect.y + rect.h / 2;
    for (let i = 0; i < 10; i++) { h.clock += 16; stepWorld(w, emptyIntent(), SIM_DT); s.afterFrame(h.clock, 16, w.drainFx() as never[]); }
    const rep = report();
    expect(mv.floorBakes).toBe(1);
    expect(rep.rooms.map((x) => [x.roomId, x.bakeMs])).toEqual([[entry.id, entryMs], [next, 0]]);
    // The Render line: no chamber bake in a floor-view run; the entry bake is on the Floor view line.
    expect(rep.render).toMatchObject({ bakes: 0, bakeP50: null, maxMs: 0 });
    expect(rep.render!.floor).toMatchObject({ bakes: 1, entryMaxMs: entryMs });
  });

  it('floor view: a re-bake in the room before (context-loss restore) is not the next door crossing\'s bake (Q13)', () => {
    const { r, mv, clock, h, host, report } = rig();
    const s = new ExpeditionSession({ profile: profile(), settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'floor', runSeed: 7, debugDrops: false });
    s.start(host);
    const entryMs = r.bakeStats().entryBakeMs;
    const w = s.world;
    // A WebGL context loss in the entry room: the restore re-bakes the floor in place (Renderer.render's floorLost path).
    clock.per = 20;
    mv.invalidateFloor();
    (r as unknown as { bakeMap(w: World): void }).bakeMap(w);
    const rebakeMs = r.bakeStats().entryBakeMs;
    expect(mv.floorBakes).toBe(2);
    expect(rebakeMs).toBeGreaterThan(entryMs);
    const info = mapDungeonInfo(w.map)!;
    const entry = s.layout.rooms.find((q) => q.id === s.doc.current.roomId)!;
    const next = entry.doors[0].to;
    const rect = info.rooms.find((q) => q.roomId === next)!;
    const hero = w.player()!;
    hero.pos.x = hero.prevPos.x = rect.x + rect.w / 2;
    hero.pos.y = hero.prevPos.y = rect.y + rect.h / 2;
    for (let i = 0; i < 10; i++) { h.clock += 16; stepWorld(w, emptyIntent(), SIM_DT); s.afterFrame(h.clock, 16, w.drainFx() as never[]); }
    const rep = report();
    // The door crossing bakes nothing: its row is 0; the re-bake is on the Floor view line, not on a room row.
    expect(rep.rooms.map((x) => [x.roomId, x.bakeMs])).toEqual([[entry.id, entryMs], [next, 0]]);
    expect(rep.render!.floor).toMatchObject({ bakes: 2, entryMaxMs: rebakeMs });
  });

  it('chamber: the backdrop arena and an earlier drop stay out of the expedition\'s bakes, p50/max and LRU drops (Q16)', () => {
    const { mv, pr, clock, host, report } = rig();
    // Before the expedition: two 2 × 1 chambers over budget (an earlier expedition: one drop), then the title backdrop
    // (the courtyard arena) baked slowly — the slowest bake of the renderer's lifetime.
    const big: ReturnType<typeof roomMap>[] = [];
    for (const seed of [555, 13, 7932, 2000023]) for (const f of [1, 2, 3]) {
      const l = generateFloor(seed, 5, f);
      for (const room of l.rooms) if (room.cells.w * room.cells.h === 2 && big.length < 2) big.push(roomMap(l, room.id));
    }
    expect(big.length).toBe(2);
    mv.bake(big[0], pr, 1.5); mv.bake(big[1], pr, 1.5);
    expect(mv.lru.drops).toBe(1);
    clock.per = 50;
    mv.bake(createArenaMap(), pr, 1.5);
    const arenaMs = mv.bakeTiming.lastMs;
    clock.per = 10;
    const s = new ExpeditionSession({ profile: profile(), settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'chamber', runSeed: 7, debugDrops: false });
    s.start(host);
    const entryMs = mv.bakeTiming.lastMs;
    expect(entryMs).toBeLessThan(arenaMs);
    const rep = report();
    expect(rep.rooms.map((x) => x.bakeMs)).toEqual([entryMs]);
    expect(rep.render).toMatchObject({ bakes: 1, lruDrops: 0, maxMs: entryMs, bakeP50: entryMs, recentMs: [entryMs] });
  });

  it('M2Telemetry folds every bake since the base, also several between two samples; no base = lifetime figures', () => {
    const stats = (bakes: number, recentMs: number[], lruDrops = 0): M2RenderStats => ({ bakes, lastMs: recentMs.at(-1) ?? 0, maxMs: Math.max(0, ...recentMs), recentMs, residentRtMB: 0, lruDrops });
    let cur = stats(3, [300, 200, 100], 2);
    const m = new M2Telemetry('expedition', 1, 1, false);
    m.setSources({ render: () => cur });
    m.setRenderBase(cur);
    cur = stats(5, [300, 200, 100, 40, 60], 2);
    m.noteRender(cur);
    cur = stats(6, [300, 200, 100, 40, 60, 50], 3);
    expect(m.report().render).toMatchObject({ bakes: 3, lruDrops: 1, maxMs: 60, bakeP50: 50, recentMs: [40, 60, 50] });
    const life = new M2Telemetry('courtyard', 1, 1, false);
    life.setSources({ render: () => cur });
    expect(life.report().render).toMatchObject({ bakes: 6, lruDrops: 3, maxMs: 300 });
  });
});
