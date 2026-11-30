/**
 * ExpeditionSession statistics against their contracts (QA round of M2 Inc 2, stream F): ExpeditionStats.encountersCleared
 * counts SEALED encounters only (R13: the opening urn stays pending through a transit's stragglers),
 * ExpeditionStats.roomsCleared counts REGULAR rooms only (R12: the reliquary is no chamber of R, as on the HUD).
 * Real B worlds (generator, stamp, director), A's loot runtime, C's createProfileService on a MemoryStorage.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import type { ProfileService } from '../src/app/profile/types';
import { expeditionOps, type ExpeditionOps } from '../src/app/session/expeditionOps';
import { ExpeditionSession } from '../src/app/session/ExpeditionSession';
import type { SessionHost, TelemetryMeta } from '../src/app/session/types';
import { RunTelemetry } from '../src/app/telemetry/RunTelemetry';
import type { RunDoc } from '../src/meta/types';
import { MemoryStorage } from '../src/persist/storage';
import { killEntity } from '../src/sim/combat';
import { dungeonHud, interactables, roomProgress } from '../src/sim/dungeon/director';
import { sealsDoors } from '../src/sim/dungeon/encounters';
import { generateFloor } from '../src/sim/dungeon/generate';
import { ossuaryUrnKey } from '../src/sim/dungeon/keys';
import { lootLedger } from '../src/sim/loot/runtime';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type FxEvent } from '../src/sim/types';
import type { RunSummary, StairsSummary } from '../src/ui/types';
import { makeChamberWorld } from './helpers/dungeonWorld';

interface Host extends SessionHost {
  clock: number;
  suspended: boolean;
  stairs: StairsSummary[];
  results: RunSummary[];
  fx: FxEvent[];
}

function fakeHost(): Host {
  let telemetry: RunTelemetry | null = null;
  const h: Host = {
    clock: 0, suspended: false, stairs: [], results: [], fx: [],
    launchWorld: () => 3,
    beginTelemetry: (m: TelemetryMeta) => {
      telemetry = new RunTelemetry({
        kind: m.kind, id: `${m.kind}-test`, tier: m.tier, seed: m.seed, build: 'test', startedAt: 0, settings: { ...DEFAULT_SETTINGS },
        device: { userAgent: 'test', platform: 'test', touchPoints: 0, standalone: false, orientation: 'landscape', dpr: 1, screen: '1x1', viewport: '1x1', cores: 1 } as never,
      }, { now: () => 0 });
      return telemetry;
    },
    closeTelemetry: (s) => { if (telemetry && !telemetry.finished) telemetry.finish(s); },
    get telemetry() { return telemetry; },
    report: () => null,
    enterResults: () => {},
    quitToTitle: () => {},
    detach: () => {},
    ui: {
      showResults: (s: RunSummary) => { h.results.push(s); },
      showStairsSummary: (s: StairsSummary) => { h.stairs.push(s); },
    } as never,
    renderer: { bakeStats: () => ({ bakes: 0, lastMs: 0, maxMs: 0, recentMs: [], residentRtMB: 0, chunks: { full: 0, far: 0 }, lruDrops: 0, drawCalls: 0, lastCached: false }) } as never,
    audio: { bakeBusyMs: 0, pendingBakes: 0, play: () => {} } as never,
    stats: { fps: 60 } as never,
    features: { enabled: () => true },
    profile: null,
    now: () => h.clock,
    fade: () => {},
    fadeBlack: false,
    suspend: () => { h.suspended = true; },
    unsuspend: () => { h.suspended = false; },
    enterChapel: () => {},
  };
  return h;
}

function realProfile(storage = new MemoryStorage()): ProfileService {
  const profile = createProfileService({ mode: 'normal', storage, now: () => 1_700_000_000_000, clock: () => 0, seed: () => 4242 });
  profile.load();
  return profile;
}

const opts = (profile: ProfileService, o: Partial<ConstructorParameters<typeof ExpeditionSession>[0]> = {}) => ({
  profile, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new' as const, descent: 1 }, presentation: 'chamber' as const,
  debugDrops: false, ...o,
});

/** One rendered frame: one sim step unless the host suspended the world; the frame's FX are kept on the host. */
function frame(s: ExpeditionSession, h: Host, ms = 16): void {
  h.clock += ms;
  const w = s.world;
  if (!h.suspended) stepWorld(w, emptyIntent(), SIM_DT);
  const fx = w.drainFx();
  h.fx.push(...fx);
  s.afterFrame(h.clock, ms, fx);
}

function until(s: ExpeditionSession, h: Host, pred: () => boolean, max = 900): void {
  for (let i = 0; i < max && !pred(); i++) frame(s, h);
  expect(pred()).toBe(true);
}

/** Through the door of the current room to its neighbour `toId` (the director's exit, R8), until play resumes there. */
function go(s: ExpeditionSession, h: Host, toId: number): void {
  const from = s.layout.rooms.find((r) => r.id === s.doc.current.roomId)!;
  const door = from.doors.find((d) => d.to === toId);
  if (!door) throw new Error(`room ${from.id} has no door to ${toId}`);
  s.world.director.dungeon!.exit = { kind: 'door', doorId: door.id, to: toId };
  until(s, h, () => s.doc.current.roomId === toId && s.state === 'play');
}

/** Kill every living foe of the room (stragglers rise over a few frames) until the director clears it. */
function clearRoom(s: ExpeditionSession, h: Host): void {
  until(s, h, () => {
    for (const e of s.world.entities) if (e.kind === 'enemy' && e.alive && !e.remove) killEntity(s.world, e, s.world.player() ?? null, null);
    return roomProgress(s.world)?.cleared === true;
  });
  // The clear's checkpoint is folded on the next frames.
  for (let i = 0; i < 4; i++) frame(s, h);
}

const urnListed = (s: ExpeditionSession): boolean => interactables(s.world).some((v) => v.kind === 'urn' && v.state === 'idle');
const urnRolls = (s: ExpeditionSession, key: string): number => (lootLedger(s.world)?.rolledKeys ?? []).filter((k) => k === key).length;

/** runSeed 5, Descent I, floor 1: the entry's only door leads to main-path room 1, a transit with stragglers (unsealed). */
const SEED = 5;

describe('ExpeditionStats.encountersCleared counts sealed encounters only (R13, QA Q2/Q8/Q20/Q23)', () => {
  it('a transit\'s stragglers killed first: the next sealed room still lists the urn, it breaks on that clear and rolls once', () => {
    const layout = generateFloor(SEED, 1, 1);
    const m1 = layout.rooms.find((r) => r.id === layout.mainPath[1])!;
    const m2 = layout.rooms.find((r) => r.id === layout.mainPath[2])!;
    // The case's premise (the generator is pinned by B's golden hashes): an unsealed straggler transit, then a sealed room.
    expect(m1.role).toBe('transit');
    expect(m1.encounter).not.toBeNull();
    expect(sealsDoors(m1.role, m1.encounter)).toBe(false);
    expect(sealsDoors(m2.role, m2.encounter)).toBe(true);

    const s = new ExpeditionSession(opts(realProfile(), { runSeed: SEED }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => s.state === 'play');
    const key = ossuaryUrnKey(s.doc.run, 1);
    expect(key).toBe(`o:${s.doc.run}:d1:f1:urn`);

    go(s, h, m1.id);
    clearRoom(s, h);
    expect(s.doc.rooms.cleared).toContain(m1.id);
    // The transit is a regular room cleared, never a sealed encounter: the urn is still pending.
    expect(s.doc.stats.encountersCleared).toBe(0);
    expect(s.doc.stats.roomsCleared).toBe(2);   // the entry (first visit, R12) and the transit

    go(s, h, m2.id);
    for (let i = 0; i < 4; i++) frame(s, h);
    expect(urnListed(s)).toBe(true);
    expect(urnRolls(s, key)).toBe(0);
    expect(s.doc.stats.encountersCleared).toBe(0);

    h.fx.length = 0;
    clearRoom(s, h);
    expect(h.fx.some((e) => e.type === 'sfx' && e.id === 'urn_break')).toBe(true);
    expect(interactables(s.world).find((v) => v.kind === 'urn')?.state).toBe('open');
    expect(urnRolls(s, key)).toBe(1);
    expect(s.doc.stats.encountersCleared).toBe(1);
    expect(s.doc.floorStats.encountersCleared).toBe(1);

    // Every later room of the expedition is built with the urn spent: never listed again, never rolled twice.
    const next = layout.rooms.find((r) => r.id === layout.mainPath[3])!;
    go(s, h, next.id);
    for (let i = 0; i < 4; i++) frame(s, h);
    expect(urnListed(s)).toBe(false);
    expect(urnRolls(s, key)).toBe(1);
  });
});

describe('the urn is never listed once its key rolled (R13 belt and braces: the session reads the ledger)', () => {
  it('a crash between the urn\'s break and its roomClear checkpoint: the resumed sealed room lists no spent urn', () => {
    const layout = generateFloor(SEED, 1, 1);
    const profile = realProfile();
    const s = new ExpeditionSession(opts(profile, { runSeed: SEED }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => s.state === 'play');
    go(s, h, layout.mainPath[1]);
    go(s, h, layout.mainPath[2]);
    // The checkpoint at the sealed room's door (what a crash before the clear's checkpoint leaves in the run slot).
    const before = structuredClone(s.doc) as RunDoc;
    expect(before.stats.encountersCleared).toBe(0);
    expect(urnListed(s)).toBe(true);
    clearRoom(s, h);
    const key = ossuaryUrnKey(s.doc.run, 1);
    expect(urnRolls(s, key)).toBe(1);
    s.end('abandoned');
    // The hero write (the ledger, with the urn's key) landed; the run write did not: Continue resumes `before`.
    const real = expeditionOps(profile);
    const ops: ExpeditionOps = { ...real, resume: (v) => { const r = real.resume(v); return r ? { ...r, doc: before } : r; } };
    const r = new ExpeditionSession(opts(profile, { start: { kind: 'continue' }, ops }));
    const h2 = fakeHost();
    r.start(h2);
    for (let i = 0; i < 4; i++) frame(r, h2);
    expect(r.doc.current.roomId).toBe(layout.mainPath[2]);
    expect(urnRolls(r, key)).toBe(1);
    expect(interactables(r.world).some((v) => v.kind === 'urn')).toBe(false);
    clearRoom(r, h2);
    expect(urnRolls(r, key)).toBe(1);
  });
});

/** The door path from the entry to `to` (BFS over the layout's doors). */
function doorPath(layout: ReturnType<typeof generateFloor>, to: number): number[] {
  const prev = new Map<number, number>([[layout.entry, -1]]);
  const q = [layout.entry];
  while (q.length > 0) {
    const c = q.shift()!;
    for (const d of layout.rooms.find((r) => r.id === c)!.doors) if (!prev.has(d.to)) { prev.set(d.to, c); q.push(d.to); }
  }
  const path: number[] = [];
  for (let c = to; c !== -1; c = prev.get(c)!) path.unshift(c);
  return path;
}

describe('ExpeditionStats.roomsCleared counts regular rooms only (R12, QA Q3/Q21/Q24)', () => {
  it('the reliquary\'s first-visit clear moves neither stats nor floorStats roomsCleared: they equal the HUD', () => {
    const layout = generateFloor(SEED, 1, 1);
    const secret = layout.rooms.find((r) => r.id === layout.secret.roomId)!;
    expect(secret.role).toBe('secret');
    expect(secret.encounter).toBeNull();
    // `?revealSecret=1` replaces the slam (SPEC §8.7); the trapdoor exit is raised the way the director raises it (R8).
    const s = new ExpeditionSession(opts(realProfile(), { runSeed: SEED, debug: { revealSecret: true } }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => s.state === 'play');
    for (const id of doorPath(layout, layout.secret.hostId).slice(1)) { go(s, h, id); clearRoom(s, h); }
    const hud = () => dungeonHud(s.world)!;
    const before = { stats: s.doc.stats.roomsCleared, floor: s.doc.floorStats.roomsCleared, hud: hud().roomsCleared };
    expect(before.hud).toBeGreaterThan(1);
    expect(before.stats).toBe(before.hud);
    expect(before.floor).toBe(before.hud);
    s.world.director.dungeon!.exit = { kind: 'trapdoor', to: secret.id };
    until(s, h, () => s.doc.current.roomId === secret.id && s.state === 'play');
    for (let i = 0; i < 4; i++) frame(s, h);
    // B's director cleared the reliquary on its first visit (R12) and the session folded that clear …
    expect(roomProgress(s.world)).toMatchObject({ roomId: secret.id, cleared: true });
    expect(s.doc.rooms.cleared).toContain(secret.id);
    // … but it is no chamber of R: every count stays where the HUD (and the floor map, the Continue line) say.
    expect(hud().roomsCleared).toBe(before.hud);
    expect(s.doc.stats.roomsCleared).toBe(before.stats);
    expect(s.doc.floorStats.roomsCleared).toBe(before.floor);
    // The stairs summary ("Chambers cleared") reads the same floorStats.
    s.world.director.dungeon!.exit = { kind: 'ladder', to: layout.secret.hostId };
    until(s, h, () => s.doc.current.roomId === layout.secret.hostId && s.state === 'play');
    s.world.director.dungeon!.exit = { kind: 'stairs' };
    frame(s, h);
    expect(h.stairs.at(-1)?.stats.roomsCleared).toBe(hud().roomsCleared);
    expect(hud().roomsTotal).toBe(layout.rooms.filter((r) => r.role !== 'secret' && r.role !== 'boss').length);
    // Its "Encounters" row: the sealed rooms cleared (transits with stragglers on the way are not encounters, R13).
    const sealed = s.doc.rooms.cleared.filter((id) => { const r = layout.rooms.find((x) => x.id === id)!; return sealsDoors(r.role, r.encounter); });
    expect(h.stairs.at(-1)?.stats.encountersCleared).toBe(sealed.length);
  });

  it('director: the reliquary\'s first-visit clear raises checkpointSeq, never the HUD\'s roomsCleared', () => {
    const layout = generateFloor(SEED, 1, 1);
    const cleared = doorPath(layout, layout.secret.hostId);
    const { w } = makeChamberWorld({ layout, roomId: layout.secret.roomId, start: { arrival: 'trapdoor', secretRevealed: true, clearedRooms: cleared } });
    const before = { ...dungeonHud(w)! };
    expect(before.roomsCleared).toBe(cleared.length);
    stepWorld(w, emptyIntent(), SIM_DT);
    expect(roomProgress(w)).toMatchObject({ roomId: layout.secret.roomId, cleared: true });
    expect(dungeonHud(w)!.checkpointSeq).toBe(before.checkpointSeq + 1);
    expect(dungeonHud(w)!.roomsCleared).toBe(cleared.length);
  });
});
