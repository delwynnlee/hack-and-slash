/**
 * Inc 2 integration seams between the streams' real code (stream F, after the merge): the bestiary kill counts C folds
 * from F's world sources (ProfileWorldSource.kills: cumulative per world, each world attached before its first kill,
 * never counted twice), a damage-over-time kill during the 1.5 s fall (not recorded: its spawn re-arms with its drop key
 * unrolled), C's run write while the session is detached (the fall, the rise fade: a null `runDoc()` is "no live doc",
 * never a delete), and the floor view on the preview flag driving D's sparse bake through the real Renderer in node.
 * Real B worlds, A's loot runtime, C's createProfileService on a MemoryStorage.
 */
import { Container, Texture, TextureSource, type Renderer as PixiRenderer } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { FEATURES, Features } from '../src/app/features';
import { expeditionPresentation, streamFloorChunks } from '../src/app/floorView';
import { createProfileService } from '../src/app/profile/ProfileService';
import type { ProfileService } from '../src/app/profile/types';
import { CourtyardSession } from '../src/app/session/CourtyardSession';
import { ExpeditionSession, RISE_DELAY_MS } from '../src/app/session/ExpeditionSession';
import type { SessionHost } from '../src/app/session/types';
import type { RunDoc } from '../src/meta/types';
import { createAccountStore } from '../src/persist/account';
import { createRunStore } from '../src/persist/run';
import { MemoryStorage } from '../src/persist/storage';
import { MapView } from '../src/render/map/MapView';
import type { TextureBank } from '../src/render/paint/bank';
import { tourView } from '../src/render/probe/sparseProbe';
import { Renderer } from '../src/render/Renderer';
import { killEntity } from '../src/sim/combat';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { createEnemy } from '../src/sim/enemies/factory';
import { lootLedger } from '../src/sim/loot/runtime';
import { REGISTRY } from '../src/sim/loot/state';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type Entity } from '../src/sim/types';
import type { World } from '../src/sim/world';

vi.mock('../src/render/map/outerZone', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/map/outerZone')>();
  const { Container: C } = await import('pixi.js');
  return { ...m, buildOuterZone: () => ({ container: new C(), bounds: { x0: 0, y0: 0, x1: 0, y1: 0 }, destroy: (): void => {} }) };
});

function host() {
  const h = { clock: 0, suspended: false };
  const s: SessionHost = {
    launchWorld: () => 1,
    beginTelemetry: () => ({ m2: null, finished: false, observe: () => undefined, meta: { id: 'x' }, trackFades: () => undefined, fadeInEnded: () => undefined }) as never,
    closeTelemetry: () => undefined, telemetry: null, report: () => null, enterResults: () => undefined, quitToTitle: () => undefined,
    detach: () => undefined,
    ui: { showResults: () => undefined, showStairsSummary: () => undefined } as never,
    renderer: { bakeStats: () => ({ lastMs: 0, residentRtMB: 0, lastCached: true }) } as never,
    audio: { play: () => undefined, bakeBusyMs: 0, pendingBakes: 0 } as never, stats: {} as never, features: { enabled: () => true }, profile: null,
    now: () => h.clock, fade: () => undefined, suspend: () => { h.suspended = true; }, unsuspend: () => { h.suspended = false; },
  };
  return { h, s };
}

function profileOn(storage: MemoryStorage): ProfileService {
  const p = createProfileService({ mode: 'normal', storage, now: () => 0, clock: () => 0, seed: () => 11 });
  p.load();
  return p;
}

const opts = (profile: ProfileService, o: Partial<ConstructorParameters<typeof ExpeditionSession>[0]> = {}) => ({
  profile, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new' as const, descent: 1 }, presentation: 'chamber' as const,
  runSeed: 7, debugDrops: false, ...o,
});

function frame(s: { world: World; afterFrame(now: number, ms: number, fx: never[]): unknown }, h: { clock: number; suspended: boolean }, ms = 16): void {
  h.clock += ms;
  if (!h.suspended) stepWorld(s.world, emptyIntent(), SIM_DT);
  s.afterFrame(h.clock, ms, s.world.drainFx() as never[]);
}

/** The stored bestiary (what a reload would read). */
const storedBestiary = (storage: MemoryStorage): Record<string, number> => createAccountStore({ storage }).load()?.journal.bestiary ?? {};

/** A husk beside the hero, killed by the hero (a melee kill). */
function huskKill(w: World): void {
  const hero = w.player()!;
  const e = createEnemy(w, 'husk', { x: hero.pos.x + 1.5, y: hero.pos.y });
  killEntity(w, e, hero, null);
}

function toNextRoom(s: ExpeditionSession, h: { clock: number; suspended: boolean }): void {
  const n = s.transitions;
  const door = s.layout.rooms.find((r) => r.id === s.doc.current.roomId)!.doors[0];
  s.world.director.dungeon!.exit = { kind: 'door', doorId: door.id, to: door.to };
  for (let i = 0; i < 60 && !(s.transitions > n && s.state === 'play'); i++) frame(s, h);
  expect(s.transitions).toBe(n + 1);
}

describe('C ← F: the bestiary counts (ProfileWorldSource.kills) across an expedition\'s worlds', () => {
  it('cumulative per world, each new world attached before its first kill, never counted twice by repeated safe points', () => {
    const storage = new MemoryStorage();
    const profile = profileOn(storage);
    const { h, s: hs } = host();
    const s = new ExpeditionSession(opts(profile));
    s.start(hs);
    frame(s, h);
    huskKill(s.world);
    huskKill(s.world);
    profile.savePoint('menu');
    profile.savePoint('menu');
    profile.flushNow('hidden');
    expect(storedBestiary(storage).husk).toBe(2);
    // A new world (a door): its counts restart at 0; a kill before its first step is still counted (attached first).
    toNextRoom(s, h);
    huskKill(s.world);
    profile.flushNow('hidden');
    expect(storedBestiary(storage).husk).toBe(3);
    frame(s, h);
    huskKill(s.world);
    profile.savePoint('menu');
    expect(storedBestiary(storage).husk).toBe(4);
    // Leaving to the title (detach) and reloading: still 4, never re-counted.
    s.end('abandoned');
    expect(storedBestiary(storage).husk).toBe(4);
    const again = new ExpeditionSession(opts(profileOn(storage), { start: { kind: 'continue' } }));
    again.start(host().s);
    expect(storedBestiary(storage).husk).toBe(4);
  });

  it('the courtyard supplies its world\'s counts too (the bestiary records Courtyard Spoils kills)', () => {
    const storage = new MemoryStorage();
    const profile = profileOn(storage);
    const { h, s: hs } = host();
    const c = new CourtyardSession({ profile, settings: { ...DEFAULT_SETTINGS }, debugDrops: false, runSeed: 3 });
    c.start(hs);
    frame(c, h);
    huskKill(c.world);
    profile.savePoint('menu');
    profile.flushNow('hidden');
    expect(storedBestiary(storage).husk).toBe(1);
    c.end('abandoned');
    expect(storedBestiary(storage).husk).toBe(1);
  });
});

describe('a kill during the 1.5 s fall (a damage-over-time tick) is not recorded', () => {
  it('its roll and kill stay with the world of death: the spawn re-arms with its drop key unrolled; no stat, no bestiary', () => {
    const storage = new MemoryStorage();
    const profile = profileOn(storage);
    const { h, s: hs } = host();
    // runSeed 1 (edited by stream B with GEN_VERSION 2, R1): the entry's first door leads to a sealed encounter room, as
    // runSeed 7 did under GEN_VERSION 1.
    const s = new ExpeditionSession(opts(profile, { runSeed: 1 }));
    s.start(hs);
    toNextRoom(s, h);
    const room = s.doc.current.roomId;
    expect(s.layout.rooms.find((r) => r.id === room)!.encounter).not.toBeNull();
    // B's director activates the sealed room, seals it and raises pack 1 (registered loot sources, plan spawn keys).
    const w = s.world;
    const spawned = (): Entity[] => w.entities.filter((e) => e.kind === 'enemy' && e.alive && REGISTRY.has(e));
    for (let i = 0; i < 400 && spawned().length === 0; i++) frame(s, h);
    const foe = spawned()[0];
    expect(foe).toBeDefined();
    const key = REGISTRY.get(foe)!.key;
    const spawn = Number(/:s(\d+)$/.exec(key)![1]);
    expect(key).toMatch(new RegExp(`^o:1:d1:f1:r${room}:s${spawn}$`));
    // The hero dies (B: 'defeat'); the death is booked in that frame.
    const hero = w.player()!;
    killEntity(w, hero, foe, null);
    frame(s, h);
    expect(s.state).toBe('dying');
    const killsAtDeath = s.doc.stats.kills;
    const bestiaryAtDeath = { ...storedBestiary(storage) };
    // A bleed tick kills the foe during the fall: the world of death rolls it (A's loot runtime is still installed)…
    killEntity(w, foe, hero, null);
    frame(s, h);
    expect(lootLedger(w)!.rolledKeys).toContain(key);
    profile.flushNow('hidden');
    // …but nothing of it is recorded: the rise builds the entry from the profile's ledger.
    h.clock += RISE_DELAY_MS;
    for (let i = 0; i < 60 && s.transitions < 2; i++) frame(s, h);
    expect(s.transitions).toBe(2);
    expect(lootLedger(s.world)!.rolledKeys).not.toContain(key);
    expect(profile.runInfo!().ledger.rolledKeys).not.toContain(key);
    const left = s.doc.rooms.killed.find((k) => k.roomId === room)?.spawns ?? [];
    expect(left).not.toContain(spawn);
    expect(s.doc.stats.kills).toBe(killsAtDeath);
    profile.flushNow('hidden');
    expect(storedBestiary(storage)).toEqual(bestiaryAtDeath);
    const stored = createRunStore(profile.view().heroId, { storage }).load()!;
    expect(stored.current).toMatchObject({ roomId: s.layout.entry, arrival: 'respawn' });
    expect(stored.rooms.killed.find((k) => k.roomId === room)?.spawns ?? []).not.toContain(spawn);
  });
});

describe('C\'s run write while the session is detached: a null runDoc() is "no live doc", never a delete', () => {
  it('the fall and the rise fade: a flush keeps the death checkpoint; a source answering null keeps the stored one', () => {
    const storage = new MemoryStorage();
    const profile = profileOn(storage);
    const { h, s: hs } = host();
    const s = new ExpeditionSession(opts(profile));
    s.start(hs);
    toNextRoom(s, h);
    killEntity(s.world, s.world.player()!, null, null);
    frame(s, h);
    expect(s.state).toBe('dying');
    const stored = (): RunDoc | null => createRunStore(profile.view().heroId, { storage }).load();
    profile.flushNow('hidden');
    expect(stored()).toMatchObject({ current: { roomId: s.layout.entry, arrival: 'respawn' }, stats: { deaths: 1 } });
    h.clock += RISE_DELAY_MS;
    frame(s, h);
    expect(s.state).toBe('fadeOut');
    profile.flushNow('hidden');
    expect(stored()).toMatchObject({ current: { arrival: 'respawn' }, stats: { deaths: 1 } });
    // An attached source whose runDoc() answers null (an ended session's source, the contract's "or null outside one").
    profile.attachWorld!({ ledger: () => null, hero: () => null, runDoc: () => null });
    profile.savePoint('menu');
    profile.flushNow('pagehide');
    expect(stored()).toMatchObject({ current: { arrival: 'respawn' }, stats: { deaths: 1 } });
    expect(profile.expedition!()).not.toBeNull();
  });
});

// ───────────── floor view × D's sparse bake (node-testable parts) ─────────────

function stubBank(): TextureBank {
  const cache = new Map<string, Texture>();
  const tex = (k: string): Texture => {
    let t = cache.get(k);
    if (!t) { t = new Texture({ source: new TextureSource({ width: 64, height: 64 }) }); t.label = k; cache.set(k, t); }
    return t;
  };
  return { tex, entry: () => null } as unknown as TextureBank;
}

describe('floor view on the preview flag: real B floor worlds through D\'s sparse bake (node)', () => {
  it('the opt-in selects the floor presentation; the session\'s floor world bakes sparse (presentation \'floor\') and streams', () => {
    const store = new MemoryStorage();
    const features = new Features({ ...FEATURES, floorView: 'preview', ossuary: 'preview' }, store, false);
    expect(expeditionPresentation(features)).toBe('chamber');
    features.setPreview('floorView', true);
    expect(expeditionPresentation(features)).toBe('floor');
    const s = new ExpeditionSession(opts(profileOn(new MemoryStorage()), { presentation: expeditionPresentation(features) }));
    s.start(host().s);
    expect(mapDungeonInfo(s.world.map)?.presentation).toBe('floor');
    // D's Renderer with its real MapView (a stub Pixi renderer: no GPU in node), baking the session's world.
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    const mv = new MapView(stubBank(), new Container(), new Container());
    let renders = 0;
    const pr = { render: (): void => { renders++; } } as unknown as PixiRenderer;
    const ri = r as unknown as { sys: unknown; bakeMap(w: World): void; updateFloorBounds(w: World, info: unknown): number };
    ri.sys = { mapView: mv, app: { renderer: pr } };
    // Renderer.setWorld's order on the phone's view (874 × 402): the room's camera bounds, the framing snap, the bake.
    r.camera.setViewport(874, 402);
    ri.updateFloorBounds(s.world, mapDungeonInfo(s.world.map));
    const p = s.world.player()!.pos;
    r.camera.snapFraming(p.x, p.y);
    ri.bakeMap(s.world);
    const stats = r.bakeStats();
    expect(stats.presentation).toBe('floor');
    expect(stats.liveChunks).toBeGreaterThan(0);
    expect(stats.liveChunks).toBeLessThanOrEqual(16);
    expect(renders).toBe(stats.liveChunks);
    // Nothing is pending right after the entry bake (the entry room, the view and its door neighbours). The hero reaches
    // the farthest room: D's render-time focus (MapView.focusSparse) renders its on-screen chunks and wants the rest.
    const info = mapDungeonInfo(s.world.map)!;
    const far = [...info.rooms].sort((a, b) => Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(a.x - p.x, a.y - p.y))[0];
    const at = { x: far.x + far.w / 2, y: far.y + far.h / 2 };
    mv.focusSparse(pr, far.roomId, at, tourView(at));
    // The shell streams on untagged floor-view frames only, under D's work cap.
    expect(mv.sparsePending).toBeGreaterThan(0);
    expect(streamFloorChunks(r, s, true, 1)).toBe(0);
    expect(streamFloorChunks(r, null, false, 1)).toBe(0);
    expect(streamFloorChunks(r, { presentation: 'chamber' }, false, 1)).toBe(0);
    expect(streamFloorChunks(r, s, false, 50)).toBe(0);
    expect(streamFloorChunks(r, s, false, 1)).toBe(1);
    expect(r.bakeStats().stream.chunks).toBe(1);
  });
});
