/**
 * The floor view and the chamber bake through the REAL MapView, InteractableLayer, EntityLayer and bake probe in node
 * (Inc 2 review D-fix 2–5; SPEC §6.1, §6.10; HANDOFF §2 D must-dos). Owner: stream D.
 *
 * Only the outer zone's canvas painting (DOM) is replaced, by an empty container (vi.mock below): tiles, decals, walls,
 * props, the chunk plan, the chamber LRU, the sparse residency and the probe are the shipped code. The stub Pixi
 * renderer counts renders and advances an injected clock by 1 ms per chunk render, so timings are exact.
 *
 *  - sorted layer (D-fix 1, 2): on a door tour of every floor, every wall block and prop the camera shows is in the
 *    depth-sorted layer, and the layer holds ≤ 300 walls (SPEC §6.10). Fails with the Inc 2 first cut (current room and
 *    its door neighbours only: on-screen rooms across a corner had floors but no walls);
 *  - re-rank on a camera glide with the hero standing still (scope gap: a stale wanted set);
 *  - bursts (D-fix 3): chunks focusSparse renders at once are timed per frame (MapView.burstTiming → BakeStats.burst),
 *    only on-screen chunks are urgent, and the probe's floor gate counts the worst burst frame;
 *  - chamber LRU (D-fix 4): `invalidateFloor` empties the LRU (context loss), a 2 × 1 pair above 48 MB destroys the
 *    older bake BEFORE creating the new one (LRU 1, one drop), a 1 × 1 pair stays resident (LRU 2, A → B → A reuses A);
 *  - InteractableLayer (D-fix 5): one view per (kind, id, roomId) on a floor world (both sides of every door), the
 *    portcullis from its edge, the door marker from `to`, the hidden trapdoor's ash drift and ember tell, the Ossuary
 *    chest (bone coffer) in an Ossuary world;
 *  - EntityLayer.cull (D-fix 5): a rig outside the cull rect is counted and hidden, the hero never is.
 */
import { Container, RenderTexture, Texture, TextureSource, type Renderer as PixiRenderer } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import { InteractableLayer, TELL_MOTE_SEC } from '../src/render/dungeon/InteractableLayer';
import { EntityLayer } from '../src/render/entities/EntityLayer';
import type { Emitters } from '../src/render/fx/Emitters';
import type { Ghosts } from '../src/render/fx/Ghosts';
import { LightBuffer } from '../src/render/lighting/Lighting';
import { CHAMBER_RT_BUDGET_MB, MB } from '../src/render/map/bakeLru';
import { MapView } from '../src/render/map/MapView';
import {
  ACTIVE_SLACK, boxMeets, type IsoRect, needsActivation, PROP_BOX, SPARSE_LRU, sparsePlan, WALL_BOX, wantedChunks,
} from '../src/render/map/sparsePlan';
import type { TextureBank } from '../src/render/paint/bank';
import { runChamberProbe } from '../src/render/probe/bakeProbe';
import { probeTour, TOUR_VIEW, tourView } from '../src/render/probe/sparseProbe';
import { Renderer } from '../src/render/Renderer';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { ISO_X, ISO_Y } from '../src/render/constants';
import { createArenaMap } from '../src/sim/arena';
import { interactables } from '../src/sim/dungeon/director';
import { generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import type { DungeonLayout, InteractableView } from '../src/sim/dungeon/types';
import { createEnemy } from '../src/sim/enemies/factory';
import { makeChamberWorld, makeDungeonWorld } from './helpers/dungeonWorld';

vi.mock('../src/render/map/outerZone', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/map/outerZone')>();
  const { Container: C } = await import('pixi.js');
  return { ...m, buildOuterZone: () => ({ container: new C(), bounds: { x0: 0, y0: 0, x1: 0, y1: 0 }, destroy: (): void => {} }) };
});

/** Texture bank stub: one labelled 64 × 64 texture per key (InteractableLayer.viewOf reports the label). */
function stubBank(): TextureBank {
  const cache = new Map<string, Texture>();
  const tex = (k: string): Texture => {
    let t = cache.get(k);
    if (!t) { t = new Texture({ source: new TextureSource({ width: 64, height: 64 }) }); t.label = k; cache.set(k, t); }
    return t;
  };
  return { tex, entry: () => null } as unknown as TextureBank;
}

/** Pixi renderer stub: each chunk render costs 1 ms on the injected clock. */
function clockRenderer(): { pr: PixiRenderer; clock: { t: number; renders: number } } {
  const clock = { t: 0, renders: 0 };
  const pr = { render: (): void => { clock.t += 1; clock.renders++; } } as unknown as PixiRenderer;
  return { pr, clock };
}

interface MvWall { sprite: Container; ix: number; iy: number }
interface MvProp { sprite: Container | null; ix: number; iy: number }
interface MvInternals { walls: MvWall[]; props: MvProp[]; sparse: { wanted: string[]; plan: ReturnType<typeof sparsePlan> } | null }
const internals = (mv: MapView): MvInternals => mv as unknown as MvInternals;

/** The camera's visible rect without MapView's 90-point margin. */
const inset = (r: IsoRect, m: number): IsoRect => ({ x0: r.x0 + m, y0: r.y0 + m, x1: r.x1 - m, y1: r.y1 - m });

/** The floors toured: the three authored floors and generated ones (B's generator once merged; the W0 stub before). */
function tourLayouts(): DungeonLayout[] {
  const out = [1, 2, 3].map((f) => fallbackLayout(0, 1, f));
  for (const seed of [13, 7932]) for (const f of [1, 2, 3]) out.push(generateFloor(seed, 1 + (seed % 5), f));
  return out;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('floor view: the sorted layer follows the camera view (D-fix 1, 2)', () => {
  it('on a door tour of every floor, every wall block and prop the camera shows is in the sorted layer; ≤ 300 walls', () => {
    let steps = 0, maxWalls = 0, checkedWalls = 0;
    const missing: string[] = [];
    for (const layout of tourLayouts()) {
      const map = floorMap(layout);
      const info = mapDungeonInfo(map)!;
      const sorted = new Container();
      const mv = new MapView(stubBank(), sorted, new Container());
      const { pr, clock } = clockRenderer();
      mv.now = () => clock.t;
      const lights = new LightBuffer();
      const tour = probeTour(info);
      expect(tour.length).toBeGreaterThan(100);
      tour.forEach((st, i) => {
        const view = tourView(st.hero);
        if (i === 0) mv.bakeSparse(map, pr, 1.25, st.roomId, st.hero, view);
        else mv.focusSparse(pr, st.roomId, st.hero, view);
        lights.reset();
        mv.update(1 / 60, i / 60, view, st.hero, lights, null);
        const shown = inset(view, TOUR_VIEW.margin);
        const iv = internals(mv);
        for (const w of iv.walls) {
          if (!boxMeets(w.ix, w.iy, WALL_BOX, shown)) continue;
          checkedWalls++;
          if (w.sprite.parent !== sorted) missing.push(`floor ${layout.floor} runSeed ${layout.runSeed}: wall at iso ${w.ix},${w.iy}, hero ${st.hero.x.toFixed(1)},${st.hero.y.toFixed(1)}`);
        }
        for (const p of iv.props) {
          if (!p.sprite || !boxMeets(p.ix, p.iy, PROP_BOX, shown)) continue;
          if (p.sprite.parent !== sorted || !p.sprite.visible) missing.push(`prop at iso ${p.ix},${p.iy}`);
        }
        maxWalls = Math.max(maxWalls, mv.activeWallCount);
        expect(mv.liveSparseChunks).toBeLessThanOrEqual(SPARSE_LRU);
        steps++;
      });
      expect(missing.slice(0, 5)).toEqual([]);
      // The hysteresis keeps re-activation well below one per tour sample (each sample is ≈ 7 frames apart).
      expect(mv.activations).toBeLessThan(tour.length);
      mv.clear();
    }
    expect(checkedWalls).toBeGreaterThan(steps * 40);
    expect(maxWalls).toBeLessThanOrEqual(300);
  }, 60_000);

  it('needsActivation: the layer is re-activated only once the view left its rect by ACTIVE_SLACK', () => {
    const act = { x0: 0, y0: 0, x1: 1200, y1: 650 };
    expect(needsActivation(null, act)).toBe(true);
    expect(needsActivation(act, act)).toBe(false);
    const move = (dx: number, dy: number): IsoRect => ({ x0: act.x0 + dx, y0: act.y0 + dy, x1: act.x1 + dx, y1: act.y1 + dy });
    expect(needsActivation(act, move(ACTIVE_SLACK, 0))).toBe(false);
    expect(needsActivation(act, move(-ACTIVE_SLACK, ACTIVE_SLACK))).toBe(false);
    expect(needsActivation(act, move(ACTIVE_SLACK + 1, 0))).toBe(true);
    expect(needsActivation(act, move(0, -ACTIVE_SLACK - 1))).toBe(true);
    // A wider view (a resize) needs a new activation too.
    expect(needsActivation(act, { x0: -50, y0: 0, x1: 1250, y1: 650 })).toBe(true);
  });
});

describe('floor view: wanted chunks follow a camera glide (scope gap)', () => {
  it('the hero stands still while the camera view moves: the chunks it brings on screen are re-ranked into the wanted set', () => {
    const map = floorMap(fallbackLayout(0, 1, 1));
    const info = mapDungeonInfo(map)!;
    const mv = new MapView(stubBank(), new Container(), new Container());
    const { pr } = clockRenderer();
    const start = probeTour(info)[0];
    mv.bakeSparse(map, pr, 1.25, start.roomId, start.hero, tourView(start.hero));
    // The camera glides 700 points to the right (new door-lane bounds) while the hero does not move.
    const v0 = tourView(start.hero);
    const glided = { x0: v0.x0 + 700, x1: v0.x1 + 700, y0: v0.y0, y1: v0.y1 };
    mv.focusSparse(pr, start.roomId, start.hero, glided);
    const sf = internals(mv).sparse!;
    expect(sf.wanted).toEqual(wantedChunks(sf.plan, start.roomId, start.hero, glided));
    const onScreen = [...sf.plan.chunks.values()].filter((c) => c.x0 < glided.x1 && c.x0 + 512 > glided.x0 && c.y0 < glided.y1 && c.y0 + 512 > glided.y0);
    expect(onScreen.length).toBeGreaterThan(0);
    for (const c of onScreen) expect(sf.wanted).toContain(c.key);
  });
});

describe('floor view: chunk bursts are measured (D-fix 3)', () => {
  it('a jump past the stream renders the on-screen chunks of the new room at once, timed as one frame (BakeStats.burst)', () => {
    const map = floorMap(fallbackLayout(0, 1, 1));
    const info = mapDungeonInfo(map)!;
    const mv = new MapView(stubBank(), new Container(), new Container());
    const { pr, clock } = clockRenderer();
    mv.now = () => clock.t;
    const tour = probeTour(info);
    mv.bakeSparse(map, pr, 1.25, tour[0].roomId, tour[0].hero, tourView(tour[0].hero));
    expect(mv.burstTiming).toMatchObject({ frames: 0, chunks: 0, maxChunks: 0, maxMs: 0 });
    // The room whose centre is farthest from the entry: none of its chunks is resident.
    const far = [...info.rooms].sort((a, b) => Math.hypot(b.x - tour[0].hero.x, b.y - tour[0].hero.y) - Math.hypot(a.x - tour[0].hero.x, a.y - tour[0].hero.y))[0];
    const hero = { x: far.x + far.w / 2, y: far.y + far.h / 2 };
    const view = tourView(hero);
    const plan = internals(mv).sparse!.plan;
    const own = plan.byRoom.get(far.roomId)!;
    const urgent = own.filter((k) => { const c = plan.chunks.get(k)!; return c.x0 < view.x1 && c.x0 + 512 > view.x0 && c.y0 < view.y1 && c.y0 + 512 > view.y0; });
    expect(urgent.length).toBeGreaterThan(1);
    expect(urgent.length).toBeLessThan(own.length + 1);
    const n = mv.focusSparse(pr, far.roomId, hero, view);
    expect(n).toBe(urgent.length);
    for (const k of urgent) expect(mv.sparseKeys).toContain(k);
    expect(mv.burstTiming).toMatchObject({ frames: 1, chunks: n, lastChunks: n, maxChunks: n, maxMs: n, lastMs: n });
    // The rest of the room streams, one chunk per call.
    expect(mv.sparsePending).toBeGreaterThan(0);
    expect(mv.streamSparse(pr)).toBe(1);
    // No new burst while nothing on screen is missing.
    mv.focusSparse(pr, far.roomId, { x: hero.x + 1, y: hero.y }, tourView({ x: hero.x + 1, y: hero.y }));
    expect(mv.burstTiming.frames).toBe(1);
    // The Renderer reports it (floor view only) and zeroes it on the next entry bake.
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    const ri = r as unknown as { sys: unknown; bakedPresentation: string | null };
    ri.sys = { mapView: mv };
    ri.bakedPresentation = 'floor';
    expect(r.bakeStats().burst).toEqual({ frames: 1, chunks: n, maxChunks: n, maxMs: n });
    ri.bakedPresentation = 'chamber';
    expect(r.bakeStats().burst).toEqual({ frames: 0, chunks: 0, maxChunks: 0, maxMs: 0 });
    mv.resetBurst();
    expect(mv.burstTiming).toMatchObject({ frames: 0, chunks: 0, maxChunks: 0, maxMs: 0 });
  });

  it('the bake probe tours real doors with immediate renders and counts the worst burst frame in its floor gate', async () => {
    const { pr, clock } = clockRenderer();
    const opts = { runs: 1, chunks: 1, resolutions: [1.5], yieldFrame: async (): Promise<void> => {}, now: () => clock.t };
    // A starved stream (every frame over the work cap): each crossing renders its on-screen chunks at once.
    const starved = await runChamberProbe(pr, stubBank(), { ...opts, streamPerStep: 0 });
    const g = starved.floorGate!;
    const burstRow = starved.rows.find((row) => row.label.startsWith('sparse floor door burst'))!;
    expect(burstRow).toBeDefined();
    expect(burstRow.maxMs).toBeGreaterThan(1);
    // The gate's chunk figure is the worst chunk work of one frame: here a burst of several 1 ms chunks.
    expect(g.chunkMaxMs).toBe(burstRow.maxMs);
    expect(g.liveChunksMax).toBeLessThanOrEqual(SPARSE_LRU);
    expect(starved.rows.find((row) => row.label.startsWith('sparse floor streamed chunk'))!.label).toMatch(/door crossings/);
    // With the stream fed (6 chunks between samples), bursts are rarer and never worse.
    const fed = await runChamberProbe(pr, stubBank(), opts);
    const fedBurst = fed.rows.find((row) => row.label.startsWith('sparse floor door burst'))!;
    expect(fedBurst.maxMs).toBeLessThanOrEqual(burstRow.maxMs);
    expect(fed.floorGate!.chunkMaxMs).toBe(Math.max(1, fedBurst.maxMs));
  }, 60_000);
});

describe('chamber bake LRU through MapView itself (D-fix 4)', () => {
  /** Logs RenderTexture creations and destructions in order. */
  function logRts(): string[] {
    const log: string[] = [];
    const create = RenderTexture.create.bind(RenderTexture);
    vi.spyOn(RenderTexture, 'create').mockImplementation((o) => { log.push('create'); return create(o); });
    const destroy = RenderTexture.prototype.destroy;
    vi.spyOn(RenderTexture.prototype, 'destroy').mockImplementation(function (this: RenderTexture, d?: boolean) { log.push('destroy'); destroy.call(this, d); });
    return log;
  }

  const chambers = (w: number): { layout: DungeonLayout; id: number }[] => {
    const out: { layout: DungeonLayout; id: number }[] = [];
    for (const f of [1, 2, 3]) { const l = fallbackLayout(0, 1, f); for (const r of l.rooms) if (r.cells.w * r.cells.h === w) out.push({ layout: l, id: r.id }); }
    return out;
  };

  it('invalidateFloor (context loss) empties the LRU and forgets the key; the next bake repaints', () => {
    const mv = new MapView(stubBank(), new Container(), new Container());
    const { pr } = clockRenderer();
    const [a, b] = chambers(1);
    mv.bake(roomMap(a.layout, a.id), pr, 1.5);
    mv.bake(roomMap(b.layout, b.id), pr, 1.5);
    expect(mv.residentFloors).toBe(2);
    const key = mv.bakedKey;
    expect(key).not.toBe('');
    mv.invalidateFloor();
    expect(mv.lru.size).toBe(0);
    expect(mv.residentBytes()).toBe(0);
    expect(mv.bakedKey).toBe('');
    const bakes = mv.floorBakes;
    mv.bake(roomMap(b.layout, b.id), pr, 1.5);
    expect(mv.lastCached).toBe(false);
    expect(mv.floorBakes).toBe(bakes + 1);
    expect(mv.bakedKey).toBe(key);
  });

  it('two 2 × 1 chambers above 48 MB: the older bake is destroyed before the new one creates a chunk (LRU 1, one drop)', () => {
    const mv = new MapView(stubBank(), new Container(), new Container());
    const { pr } = clockRenderer();
    // The authored floors hold one 2 × 1 room: its twin with one flagstone repainted is a second 2 × 1 chamber (new key).
    const [a] = chambers(2);
    const ma = roomMap(a.layout, a.id), mb = roomMap(a.layout, a.id);
    const k = mb.floor.findIndex((v, i) => v > 0 && v !== 5 && mb.wallMask![i] === 0);
    mb.floor[k] = (mb.floor[k] % 4) + 1;
    const log = logRts();
    mv.bake(ma, pr, 1.5);
    const first = log.length;
    expect(first).toBeGreaterThan(10);
    expect(log.every((e) => e === 'create')).toBe(true);
    const bytesA = mv.residentBytes();
    const keyA = mv.bakedKey;
    mv.bake(mb, pr, 1.5);
    expect(mv.bakedKey).not.toBe(keyA);
    expect(bytesA + mv.residentBytes()).toBeGreaterThan(CHAMBER_RT_BUDGET_MB * MB);
    const second = log.slice(first);
    const firstCreate = second.indexOf('create');
    expect(second.slice(0, firstCreate)).toEqual(Array(first).fill('destroy'));
    expect(second.slice(firstCreate).every((e) => e === 'create')).toBe(true);
    expect(mv.lru.drops).toBe(1);
    expect(mv.residentFloors).toBe(1);
    expect(mv.residentBytes()).toBeLessThanOrEqual(CHAMBER_RT_BUDGET_MB * MB);
  });

  it('two 1 × 1 chambers fit: LRU 2, A → B → A reuses A (no bake, no drop)', () => {
    const mv = new MapView(stubBank(), new Container(), new Container());
    const { pr, clock } = clockRenderer();
    const [a, b] = chambers(1);
    const ma = roomMap(a.layout, a.id), mb = roomMap(b.layout, b.id);
    mv.bake(ma, pr, 1.5);
    mv.bake(mb, pr, 1.5);
    const renders = clock.renders;
    mv.bake(ma, pr, 1.5);
    expect(mv.lastCached).toBe(true);
    expect(clock.renders).toBe(renders);
    expect(mv.floorBakes).toBe(2);
    expect(mv.residentFloors).toBe(2);
    expect(mv.lru.drops).toBe(0);
  });

  it('the title / Chapel backdrop arena shares the LRU but never counts a drop: arena → 2 × 1 chamber → arena (QA Q16)', () => {
    const mv = new MapView(stubBank(), new Container(), new Container());
    const { pr } = clockRenderer();
    const arena = createArenaMap();
    const [big] = chambers(2);
    mv.bake(arena, pr, 1.5);                              // title / Chapel backdrop
    const arenaBytes = mv.residentBytes();
    mv.bake(roomMap(big.layout, big.id), pr, 1.5);        // Continue into a 2 × 1 chamber
    // The pair does not fit 48 MB: the arena was evicted (budget), yet no chamber pair went over budget.
    expect(arenaBytes + mv.residentBytes()).toBeGreaterThan(CHAMBER_RT_BUDGET_MB * MB);
    expect(mv.lru.evictions).toBe(1);
    expect(mv.residentFloors).toBe(1);
    expect(mv.lru.drops).toBe(0);
    mv.bake(arena, pr, 1.5);                              // quit to title: the backdrop again
    expect(mv.lru.evictions).toBe(2);
    expect(mv.lru.drops).toBe(0);
  });
});

describe('InteractableLayer on a floor world (D-fix 5, R2)', () => {
  const emitStub = (): { em: Emitters; embers: number } => {
    const o = { em: null as unknown as Emitters, embers: 0 };
    o.em = { embers: () => { o.embers++; }, motes: () => {}, dust: () => {}, debris: () => {}, sparks: () => {}, shockwave: () => {}, flash: () => {} } as unknown as Emitters;
    return o;
  };

  it('one view per (kind, id, roomId): both sides of every door, its edge\'s portcullis and the marker of the room beyond', () => {
    const { w, layout } = makeChamberWorld({ presentation: 'floor' });
    const list = interactables(w);
    const drawn = list.filter((it) => it.kind !== 'tablet' && (it.state !== 'hidden' || it.kind === 'trapdoor'));
    const sorted = new Container();
    const layer = new InteractableLayer(stubBank(), sorted, null);
    const markers = new Map(layout.rooms.map((r) => [r.id, r.marker] as const));
    layer.markerOf = (id) => markers.get(id) ?? 'unknown';
    layer.update(list, 0, 1 / 60, new LightBuffer(), false, null);
    expect(layer.count).toBe(drawn.length);
    // Door ids are edge ids, listed once per side: the same id twice under two room ids.
    const doors = drawn.filter((it) => it.kind === 'door');
    const sides = new Map<number, number>();
    for (const d of doors) sides.set(d.id, (sides.get(d.id) ?? 0) + 1);
    expect([...sides.values()].filter((n) => n === 2).length).toBeGreaterThan(5);
    for (const d of doors) {
      const v = layer.viewOf('door', d.id, d.roomId)!;
      expect(v, `door ${d.id} in room ${d.roomId}`).not.toBeNull();
      const axis = d.edge === 'e' || d.edge === 'w' ? 'y' : 'x';
      const full = d.edge === 'n' || d.edge === 'w' ? 'full' : 'short';
      expect(v.texture).toBe(`oss.door.${axis}.${full}.${d.state === 'locked' ? 'down' : 'up'}`);
      expect(v.extra).toBe(`oss.marker.${markers.get(d.to!)}`);
    }
    for (const it of drawn) expect(layer.viewOf(it.kind, it.id, it.roomId), `${it.kind} ${it.id}/${it.roomId}`).not.toBeNull();
  });

  it('chests: the Ossuary bone coffer in an Ossuary world (set per world by the Renderer), the Reliquary elsewhere', () => {
    const chest = (state: InteractableView['state']): InteractableView => ({ kind: 'chest', id: 0, roomId: 11, pos: { x: 5, y: 5 }, state }) as InteractableView;
    const oss = new InteractableLayer(stubBank(), new Container(), null);
    oss.ossuary = true;
    const lights = new LightBuffer();
    oss.update([chest('locked')], 0, 1 / 60, lights, false, null);
    expect(oss.viewOf('chest', 0, 11)).toMatchObject({ texture: 'oss.chest.closed', extra: 'prop.chest.chains' });
    oss.update([chest('open')], 1, 1 / 60, lights, false, null);
    expect(oss.viewOf('chest', 0, 11)!.texture).toBe('oss.chest.open');
    const court = new InteractableLayer(stubBank(), new Container(), null);
    court.update([chest('idle')], 0, 1 / 60, lights, false, null);
    expect(court.viewOf('chest', 0, 11)!.texture).toBe('prop.chest.closed');
    // The Renderer sets the flag from the world's theme.
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    const stub = { markerOf: null as unknown, ossuary: false };
    const ri = r as unknown as { sys: unknown; applyTheme(w: unknown): void };
    ri.sys = { app: { renderer: { background: { color: 0 } } }, lighting: { setAmbient: (): void => {}, setAmbientPatches: (): void => {} }, interactables: stub };
    ri.applyTheme(makeChamberWorld({ presentation: 'floor', hero: false }).w);
    expect(stub.ossuary).toBe(true);
    ri.applyTheme(makeDungeonWorld({ hero: false }).w);
    expect(stub.ossuary).toBe(false);
  });

  it('a hidden trapdoor with its tell draws the ash drift and puffs ember motes every 2 s; an untold one only the drift', () => {
    const tr: InteractableView = { kind: 'trapdoor', id: 8, roomId: 8, pos: { x: 10, y: 10 }, state: 'hidden', tell: true } as InteractableView;
    const e = emitStub();
    const layer = new InteractableLayer(stubBank(), new Container(), e.em);
    const lights = new LightBuffer();
    let t = 0;
    for (let i = 0; i < 300; i++) { layer.update([tr], t, 1 / 60, lights, false, null); t += 1 / 60; }
    expect(layer.viewOf('trapdoor', 8, 8)!.texture).toBe('oss.trapdoor.drift');
    expect(e.embers).toBe(1 + Math.floor((5 - 0.4) / TELL_MOTE_SEC));
    const quiet = emitStub();
    const l2 = new InteractableLayer(stubBank(), new Container(), quiet.em);
    for (let i = 0; i < 300; i++) l2.update([{ ...tr, tell: false }], i / 60, 1 / 60, lights, false, null);
    expect(l2.viewOf('trapdoor', 8, 8)!.texture).toBe('oss.trapdoor.drift');
    expect(quiet.embers).toBe(0);
  });

  it('floor view rect: an item outside it is hidden and lights nothing', () => {
    const layer = new InteractableLayer(stubBank(), new Container(), null);
    const lights = new LightBuffer();
    const font: InteractableView = { kind: 'font', id: 3, roomId: 3, pos: { x: 40, y: 40 }, state: 'idle' } as InteractableView;
    layer.update([font], 0, 1 / 60, lights, false, { x0: -100, y0: -100, x1: 100, y1: 100 });
    expect(layer.viewOf('font', 3, 3)!.visible).toBe(false);
    expect(lights.n).toBe(0);
    layer.update([font], 0, 1 / 60, lights, false, null);
    expect(layer.viewOf('font', 3, 3)!.visible).toBe(true);
    expect(lights.n).toBeGreaterThan(0);
  });

  it('floor view rect: items outside it leave the depth-sorted layer and re-enter it when the view meets them (QA Q15)', () => {
    const { w } = makeChamberWorld({ presentation: 'floor' });
    const list = interactables(w);
    const sorted = new Container();
    const layer = new InteractableLayer(stubBank(), sorted, null);
    const lights = new LightBuffer();
    const all = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 };
    layer.update(list, 0, 1 / 60, lights, false, all);
    const everything = sorted.children.length;
    expect(layer.sortedCount).toBe(everything);
    expect(everything).toBeGreaterThan(20);
    // A small view around one door: only the items whose box it meets are sorted; the rest are hidden AND out of the sort.
    const d = list.find((it) => it.kind === 'door')!;
    const ix = (d.pos.x - d.pos.y) * ISO_X, iy = (d.pos.x + d.pos.y) * ISO_Y;
    const small = { x0: ix - 10, y0: iy - 10, x1: ix + 10, y1: iy + 10 };
    layer.update(list, 0, 1 / 60, lights, false, small);
    const inSort = sorted.children.length;
    expect(inSort).toBe(layer.sortedCount);
    expect(inSort).toBeGreaterThan(0);
    expect(inSort).toBeLessThan(everything / 4);
    expect(layer.viewOf('door', d.id, d.roomId)!.visible).toBe(true);
    // Back to the whole view: every one re-enters, nothing twice.
    layer.update(list, 0, 1 / 60, lights, false, all);
    expect(sorted.children.length).toBe(everything);
    expect(new Set(sorted.children).size).toBe(everything);
    // Chamber presentation (no view rect): everything is sorted; kinds without an extra sprite never put one there.
    const chamber = new Container();
    const l2 = new InteractableLayer(stubBank(), chamber, null);
    l2.update(list, 0, 1 / 60, lights, false, null);
    const drawn = list.filter((it) => it.kind !== 'tablet' && (it.state !== 'hidden' || it.kind === 'trapdoor'));
    const flat = drawn.filter((it) => it.kind === 'trapdoor' || it.kind === 'stairs').length;
    const extras = drawn.filter((it) => it.kind === 'chest' || it.kind === 'door').length;
    expect(chamber.children.length).toBe(drawn.length - flat + extras);
  });
});

describe('EntityLayer.cull (D-fix 5, SPEC §6.10 "skip rigs outside view + 3 u")', () => {
  it('a rig outside the cull rect is counted and hidden; the hero never is; null culls nothing', () => {
    const { w, hero } = makeChamberWorld({ presentation: 'floor' });
    const near = createEnemy(w, 'husk', { x: hero!.pos.x + 2, y: hero!.pos.y });
    const far = createEnemy(w, 'husk', { x: hero!.pos.x + 30, y: hero!.pos.y + 30 });
    const bank = stubBank();
    const noop = new Proxy({}, { get: () => () => {} });
    const layer = new EntityLayer({
      bank, sorted: new Container(), shadows: new Container(), emissive: new Container(), overlay: new Container(),
      emit: noop as Emitters, ghosts: noop as Ghosts, lights: new LightBuffer(),
    });
    const settings = DEFAULT_SETTINGS;
    layer.update(w, 1, w.time, 1 / 60, settings);
    expect(layer.culled).toBe(0);
    expect(layer.view(far.id)?.rig?.root.visible).toBe(true);
    // A rect around the hero (not containing the hero itself, to show the player is exempt).
    layer.cull = { x0: hero!.pos.x + 1, y0: hero!.pos.y - 3, x1: hero!.pos.x + 5, y1: hero!.pos.y + 3 };
    layer.update(w, 1, w.time, 1 / 60, settings);
    expect(layer.culled).toBe(1);
    expect(layer.view(far.id)?.rig?.root.visible).toBe(false);
    expect(layer.view(near.id)?.rig?.root.visible).toBe(true);
    expect(layer.view(hero!.id)?.rig?.root.visible).toBe(true);
    layer.cull = null;
    layer.update(w, 1, w.time, 1 / 60, settings);
    expect(layer.culled).toBe(0);
    expect(layer.view(far.id)?.rig?.root.visible).toBe(true);
  });
});
