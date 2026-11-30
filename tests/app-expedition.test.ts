/**
 * ExpeditionSession (SPEC §5.6, §6.1, §6.8–§6.9, §8.4–§8.5; M2_PLAN §3.8 F "app-expedition"; stream F). DOM-free: the
 * session runs against a fake SessionHost and real worlds built from the W0 generator / stamp / director stubs (the
 * authored fallback floors). Exits and deaths are raised by hand where B's real director would raise them (the W0
 * director never sets `dungeon.exit` and never enters 'defeat'), exactly as the contract (R7, R8) describes them.
 *
 * Two profiles: C's Inc 1 service (the session's session-local fallback ops, expeditionOps.ts) and a C-contract fake
 * that implements the Inc 2 members on top of it and records the call ORDER stream C published for F (attachWorld
 * before checkpoint; death: detach → noteDeath → runInfo → attachWorld → checkpoint; stairs: completeFloor → checkpoint).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import type { ExpeditionResumeInfo, ExpeditionStartInfo, ProfileService, ProfileWorldSource, SavePointReason } from '../src/app/profile/types';
import { expeditionOps } from '../src/app/session/expeditionOps';
import {
  ExpeditionSession, FADE_IN_MS, FADE_OUT_MS, IN_WORLD_FADE_MS, NoExpeditionToResume, RISE_DELAY_MS,
} from '../src/app/session/ExpeditionSession';
import { RESULTS_DELAY_MS } from '../src/app/session/LabSession';
import type { GameSession, LaunchOpts, SessionHost, TelemetryEnd, TelemetryMeta } from '../src/app/session/types';
import { RunTelemetry } from '../src/app/telemetry/RunTelemetry';
import { SEALED_GATE_TEXT, SHIFTED_NOTICE } from '../src/content/dungeons/ossuary/descents';
import { GROUND_CAP_FLOOR } from '../src/content/loot/rules';
import { newRunDoc } from '../src/meta/expedition';
import type { RunDoc } from '../src/meta/types';
import { MemoryStorage } from '../src/persist/storage';
import { dungeonHud, interactables } from '../src/sim/dungeon/director';
import { dungeonVersions, generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { lootLedger, lootView } from '../src/sim/loot/runtime';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type FxEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import type { ChapelOpenOpts, RunSummary, StairsSummary } from '../src/ui/types';
import { sampleItems } from './fixtures/items/sample';

interface Host extends SessionHost {
  launches: { opts: LaunchOpts; world: World }[];
  fades: [boolean, number][];
  suspends: string[];
  unsuspends: number;
  chapel: ChapelOpenOpts[];
  stairs: StairsSummary[];
  results: RunSummary[];
  closed: TelemetryEnd[];
  detached: GameSession[];
  sfx: string[];
  mode: string;
  clock: number;
  suspended: boolean;
}

function fakeHost(): Host {
  let telemetry: RunTelemetry | null = null;
  let world: World | null = null;
  const h: Host = {
    launches: [], fades: [], suspends: [], unsuspends: 0, chapel: [], stairs: [], results: [], closed: [], detached: [], sfx: [],
    mode: 'playing', clock: 0, suspended: false,
    launchWorld: (w, opts) => { world = w; h.launches.push({ opts, world: w }); if (opts.clock !== 'reset') telemetry?.attach(w, 3); return 3; },
    beginTelemetry: (m: TelemetryMeta) => {
      telemetry = new RunTelemetry({
        kind: m.kind, id: `${m.kind}-test`, tier: m.tier, seed: m.seed, build: 'test', startedAt: 0, settings: { ...DEFAULT_SETTINGS },
        device: { userAgent: 'test', platform: 'test', touchPoints: 0, standalone: false, orientation: 'landscape', dpr: 1, screen: '1x1', viewport: '1x1', cores: 1 } as never,
      }, { now: () => 0 });
      if (world) telemetry.attach(world);
      return telemetry;
    },
    closeTelemetry: (s) => { h.closed.push(s); if (telemetry && !telemetry.finished) telemetry.finish(s); },
    get telemetry() { return telemetry; },
    report: () => null,
    enterResults: () => { h.mode = 'results'; },
    quitToTitle: () => { h.mode = 'title'; },
    detach: (s) => { h.detached.push(s); },
    ui: {
      showResults: (s: RunSummary) => { h.results.push(s); },
      showStairsSummary: (s: StairsSummary) => { h.stairs.push(s); },
    } as never,
    renderer: { bakeStats: () => ({ bakes: 2, lastMs: 40, maxMs: 40, recentMs: [40], residentRtMB: 6, chunks: { full: 1, far: 0 }, lruDrops: 0, drawCalls: 10, lastCached: false }) } as never,
    audio: { bakeBusyMs: 0, pendingBakes: 0, play: (id: string) => { h.sfx.push(id); } } as never,
    stats: { fps: 60 } as never,
    features: { enabled: () => true },
    profile: null,
    now: () => h.clock,
    fade: (black, ms) => { h.fades.push([black, ms]); },
    get fadeBlack() { return h.fades.length > 0 && h.fades[h.fades.length - 1][0]; },
    suspend: (r) => { h.suspends.push(r); h.suspended = true; },
    unsuspend: () => { h.unsuspends++; h.suspended = false; },
    enterChapel: (o) => { h.chapel.push(o ?? {}); h.mode = 'chapel'; },
  };
  return h;
}

function realProfile(storage = new MemoryStorage()) {
  const profile = createProfileService({ mode: 'normal', storage, now: () => 1_700_000_000_000, clock: () => 0, seed: () => 4242 });
  profile.load();
  return profile;
}

/**
 * C's Inc 2 members over the Inc 1 service (the published contract and call orders), recording every call. Its RunDoc
 * store survives as long as the fake (Rest → Continue).
 */
function cProfile(storage = new MemoryStorage()) {
  const base = realProfile(storage);
  const calls: string[] = [];
  let doc: RunDoc | null = null;
  let attempt = 0;
  let source: ProfileWorldSource | null = null;
  const ops = expeditionOps(base);   // the fallback implements the same rules; the fake only records the order
  const p: ProfileService = Object.assign(Object.create(base) as ProfileService, {
    attachWorld: (src: ProfileWorldSource | null) => { calls.push(src ? 'attachWorld' : 'detach'); source = src; base.attachWorld(src); },
    beginExpedition: (d: number, v: ReturnType<typeof dungeonVersions>, o?: { runSeed?: number; floor?: number }): ExpeditionStartInfo => {
      calls.push('beginExpedition');
      const info = ops.begin(d, v, o);
      doc = info.doc;
      return info;
    },
    resumeExpedition: (v: ReturnType<typeof dungeonVersions>): ExpeditionResumeInfo | null => {
      calls.push('resumeExpedition');
      return ops.resume(v);
    },
    expedition: () => doc,
    checkpoint: (d: RunDoc | null, reason: SavePointReason) => {
      calls.push(`checkpoint:${reason}`);
      doc = d;
      return ops.checkpoint(d, reason);
    },
    runInfo: () => { calls.push('runInfo'); return ops.runInfo(); },
    noteDeath: () => { calls.push('noteDeath'); attempt++; return ops.noteDeath(); },
    enterFloor: (d: number, f: number) => { calls.push(`enterFloor:${d}:${f}`); },
    completeFloor: (d: number, f: number) => { calls.push(`completeFloor:${d}:${f}`); return { descentsUnlocked: f === 3 ? d + 1 : d }; },
    endExpedition: (r: string) => { calls.push(`endExpedition:${r}`); doc = null; },
    flushNow: (r: 'hidden' | 'pagehide') => { calls.push(`flushNow:${r}`); return base.flushNow(r); },
  });
  return { profile: p, base, calls, doc: () => doc, source: () => source, attempts: () => attempt, ops };
}

const opts = (profile: ProfileService, o: Partial<ConstructorParameters<typeof ExpeditionSession>[0]> = {}) => ({
  profile, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new' as const, descent: 1 }, presentation: 'chamber' as const,
  runSeed: 7, debugDrops: false, ...o,
});

/** One rendered frame of `ms`: one sim step unless the host suspended the world, then afterFrame. */
function frame(s: ExpeditionSession, h: Host, ms = 16): 'continue' | 'end' {
  h.clock += ms;
  const w = s.world;
  if (!h.suspended) stepWorld(w, emptyIntent(), SIM_DT);
  const fx: FxEvent[] = w.drainFx();
  h.telemetry?.handleFx(fx, w.playerId);
  h.telemetry?.observe(w);
  return s.afterFrame(h.clock, ms, fx);
}

/** Frames until `pred` (at most `max`). */
function until(s: ExpeditionSession, h: Host, pred: () => boolean, max = 200): void {
  for (let i = 0; i < max && !pred(); i++) frame(s, h);
  expect(pred()).toBe(true);
}

function setExit(w: World, exit: NonNullable<ReturnType<typeof dungeonHud>>['exit']): void {
  const d = w.director.dungeon;
  if (!d) throw new Error('not a dungeon world');
  d.exit = exit;
}

describe('ExpeditionSession: a new expedition (SPEC §6.1, §8.2)', () => {
  it('starts the next run at the floor entry: chamber world, hero, loot with the run ledger, launch and recorder', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    const w = s.world;
    expect(s.runSeed).toBe(7);
    expect(s.layout.floor).toBe(1);
    expect(mapDungeonInfo(w.map)).toMatchObject({ presentation: 'chamber', roomId: s.layout.entry });
    expect(dungeonHud(w)).toMatchObject({ areaId: 'ossuary', descent: 1, floor: 1, roomId: s.layout.entry });
    expect(w.player()?.player?.heroId).toBe(c.base.view().heroId);
    expect(lootLedger(w)?.run).toBe(1);
    expect(s.doc.current).toMatchObject({ roomId: s.layout.entry, arrival: 'entry', visit: 1 });
    expect(h.launches.map((l) => l.opts.clock)).toEqual(['reset']);
    expect(h.telemetry?.meta.kind).toBe('expedition');
    expect(h.telemetry?.m2?.mode).toBe('expedition');
    // C's order: begin → enterFloor → attachWorld before the first checkpoint.
    expect(c.calls.slice(0, 4)).toEqual(['beginExpedition', 'enterFloor:1:1', 'attachWorld', 'checkpoint:transition']);
  });

  it('the Inc 1 service (fallback ops): the run advances, the hero is written, the doc is session-local', () => {
    const storage = new MemoryStorage();
    const profile = realProfile(storage);
    const ops = expeditionOps(profile);
    expect(ops.native).toEqual([]);
    const s = new ExpeditionSession(opts(profile, { ops }));
    s.start(fakeHost());
    expect(profile.view().heroId).toBeTruthy();
    expect(lootLedger(s.world)?.run).toBe(1);
    expect(ops.saved()?.run).toBe(1);
    expect(storage.getItem('hc.run.' + profile.view().heroId + '.a')).toBeNull();   // no hc.run store before C lands
  });
});

describe('ExpeditionSession: chamber transitions (SPEC §6.1, R8, R20)', () => {
  it('a door: suspend + fade out 160 ms, swap inside the black (clock transition), fade in 220 ms, the doc follows', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    const entry = s.layout.rooms.find((r) => r.id === s.layout.entry)!;
    const door = entry.doors[0];
    const old = s.world;
    const ledgerBefore = lootLedger(old)!;
    c.calls.length = 0;
    setExit(old, { kind: 'door', doorId: door.id, to: door.to });
    frame(s, h);
    expect(h.suspends).toEqual(['transition']);
    expect(h.fades.at(-1)).toEqual([true, FADE_OUT_MS]);
    expect(s.state).toBe('fadeOut');
    expect(s.world).toBe(old);
    // Nothing swaps before the fade-out has elapsed.
    let n = 0;
    while (s.world === old && n++ < 30) frame(s, h);
    expect(h.clock - 32).toBeGreaterThanOrEqual(FADE_OUT_MS - 16);
    const next = s.world;
    expect(next).not.toBe(old);
    expect(h.launches.at(-1)?.opts.clock).toBe('transition');
    expect(mapDungeonInfo(next.map)?.roomId).toBe(door.to);
    expect(s.doc.current).toMatchObject({ roomId: door.to, arrival: 'door', fromDoor: door.id, visit: 1 });
    expect(s.doc.rooms.visited).toEqual([entry.id, door.to]);
    expect(h.unsuspends).toBe(1);
    expect(h.fades.at(-1)).toEqual([false, FADE_IN_MS]);
    // The previous world's ledger carries over (R20); the profile is attached to the new world BEFORE the checkpoint.
    expect(lootLedger(next)?.run).toBe(ledgerBefore.run);
    expect(lootLedger(next)?.rolledKeys).toEqual(ledgerBefore.rolledKeys);
    expect(c.calls).toEqual(['attachWorld', 'checkpoint:transition']);
    expect(s.transitions).toBe(1);
    // The new world plays under the fade-in, then the session is back in play.
    expect(s.state).toBe('fadeIn');
    until(s, h, () => s.state === 'play', 30);
    // Report v3: one room row per visit.
    const rows = h.telemetry!.report().m2!.rooms;
    expect(rows.map((r) => [r.roomId, r.role, r.result])).toEqual([[entry.id, 'entry', 'left'], [door.to, s.layout.rooms.find((r) => r.id === door.to)!.role, 'open']]);
    expect(rows[1].swapMs).toBe(3);
    expect(rows[1].bakeMs).toBe(40);
    expect(rows[1].rtMB).toBe(6);
  });

  it('the fade-out is timed from the frame AFTER the overlay toggled (the CSS transition starts at its style recalc)', () => {
    // Regression (smoke "ossuary", headless ~5 fps): timed from the toggling frame, the chamber baked under a 0.83-opaque
    // overlay. Slow frames: the toggle at frame 1; frame 2 starts the clock; no swap before FADE_OUT_MS after frame 2.
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    const door = s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0];
    const old = s.world;
    setExit(old, { kind: 'door', doorId: door.id, to: door.to });
    frame(s, h, 100);          // the exit: suspend + fade(true)
    expect(h.fades.at(-1)).toEqual([true, FADE_OUT_MS]);
    frame(s, h, 100);          // the transition has started: the clock starts here
    frame(s, h, 100);          // 100 ms of fade < 160: still the old chamber (timed from the toggle it would swap now)
    expect(s.world).toBe(old);
    frame(s, h, 100);          // 200 ms ≥ 160: the swap
    expect(s.world).not.toBe(old);
  });

  it('going back through the same door revisits the room: visit 2, arrival by the door, no new run', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    const entry = s.layout.rooms.find((r) => r.id === s.layout.entry)!;
    const door = entry.doors[0];
    setExit(s.world, { kind: 'door', doorId: door.id, to: door.to });
    until(s, h, () => s.state === 'play' && s.transitions === 1);
    setExit(s.world, { kind: 'door', doorId: door.id, to: entry.id });
    until(s, h, () => s.state === 'play' && s.transitions === 2);
    expect(s.doc.current).toMatchObject({ roomId: entry.id, arrival: 'door', fromDoor: door.id, visit: 2 });
    expect(mapDungeonInfo(s.world.map)?.roomId).toBe(entry.id);
    expect(c.calls.filter((x) => x === 'beginExpedition')).toHaveLength(1);
  });

  it('the trapdoor leads into the reliquary and the ladder back beside it', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { debug: { revealSecret: true } }));
    const h = fakeHost();
    s.start(h);
    const sec = s.layout.secret;
    setExit(s.world, { kind: 'trapdoor', to: sec.roomId });
    until(s, h, () => s.transitions === 1 && s.state === 'play');
    expect(s.doc.current).toMatchObject({ roomId: sec.roomId, arrival: 'trapdoor', fromDoor: null });
    expect(interactables(s.world).some((v) => v.kind === 'ladder')).toBe(true);
    setExit(s.world, { kind: 'ladder', to: sec.hostId });
    until(s, h, () => s.transitions === 2 && s.state === 'play');
    expect(s.doc.current).toMatchObject({ roomId: sec.hostId, arrival: 'ladder' });
    expect(s.doc.rooms.secretRevealed).toBe(true);
  });

  it('the saved ground of a room comes back in the map frame; RunDoc.ground stays in the FLOOR frame (R1)', () => {
    const c = cProfile();
    const s0 = new ExpeditionSession(opts(c.profile));
    s0.start(fakeHost());
    const layout = s0.layout;
    const room = layout.rooms.find((r) => r.id !== layout.entry && r.role !== 'secret')!;
    const item = sampleItems()[0];
    const doc: RunDoc = {
      ...(c.doc() as RunDoc),
      current: { roomId: room.id, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
      ground: [{ item, x: 1 + 16 * room.cell.cx + 5.5, y: 1 + 16 * room.cell.cy + 7.5, roomId: room.id }],
    };
    s0.end('abandoned');
    c.ops.checkpoint(doc, 'menu');
    const s = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' } }));
    s.start(fakeHost());
    const o = mapDungeonInfo(s.world.map)!.origin;
    const g = lootView(s.world)!.ground.find((x) => x.item.uid === item.uid)!;
    expect(g).toBeDefined();
    expect([g.pos.x, g.pos.y]).toEqual([doc.ground[0].x - o.x, doc.ground[0].y - o.y]);
    expect(s.liveDoc().ground.map((x) => [x.item.uid, x.x, x.y])).toEqual([[item.uid, doc.ground[0].x, doc.ground[0].y]]);
  });
});

describe('ExpeditionSession: saves (SPEC §8.4)', () => {
  it('a checkpointSeq increase folds the room and queues one frame-spread checkpoint; other frames pump', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    c.calls.length = 0;
    const pumps: number[] = [];
    (c.profile as { pump?: () => void }).pump = () => { pumps.push(h.clock); };
    frame(s, h);
    expect(pumps).toHaveLength(1);
    s.world.director.dungeon!.checkpointSeq++;
    frame(s, h);
    expect(c.calls).toEqual(['checkpoint:roomClear']);
    expect(pumps).toHaveLength(1);   // never in the frame that raised the safe point
    frame(s, h);
    expect(pumps).toHaveLength(2);
  });

  it('every run write can pull the live checkpoint (ProfileWorldSource.runDoc); onHidden flushes at once', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    const src = c.source()!;
    expect(src.runDoc?.()?.current.roomId).toBe(s.layout.entry);
    expect(src.kills?.()).toEqual({});
    s.onHidden();
    expect(c.calls.at(-1)).toBe('flushNow:hidden');
  });

  it('leaving to the title keeps the expedition resumable (a checkpoint, not endExpedition)', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    s.end('abandoned');
    expect(c.calls).not.toContain('endExpedition:abandoned');
    expect(c.calls).toContain('checkpoint:runEnd');
    expect(c.doc()).not.toBeNull();
    expect(h.detached).toEqual([s]);
    expect(h.closed).toEqual(['abandoned']);
  });

  it('pause → Abandon ends the expedition (R21)', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    s.start(fakeHost());
    s.abandon();
    expect(c.calls).toContain('endExpedition:abandoned');
    expect(c.doc()).toBeNull();
  });
});

describe('ExpeditionSession: stairs, Rest and Continue (SPEC §1.4, §6.1, §8.5)', () => {
  it('stairs: suspend and the summary; Go back clears the exit; Descend fades to the next floor with a stairs checkpoint', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    expect(s.state).toBe('stairs');
    expect(h.suspends.at(-1)).toBe('stairs');
    expect(h.stairs).toHaveLength(1);
    expect(h.stairs[0]).toMatchObject({ descent: 1, floor: 1, floors: 3, floorName: 'The Charnel Stair', leftBehind: [] });
    s.leaveIt('goBack');
    expect(dungeonHud(s.world)?.exit).toBeNull();
    expect(s.state).toBe('play');
    expect(h.suspended).toBe(false);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    c.calls.length = 0;
    s.stairsDescend();
    expect(h.sfx).toContain('stairs_descend');
    expect(c.calls).toEqual(['completeFloor:1:1', 'enterFloor:1:2']);
    until(s, h, () => s.state === 'play' && s.transitions === 1);
    expect(s.layout.floor).toBe(2);
    expect(s.doc).toMatchObject({ floor: 2, current: { roomId: s.layout.entry, arrival: 'entry' } });
    expect(s.doc.stats.floorsCleared).toBe(1);
    expect(mapDungeonInfo(s.world.map)?.layout.floor).toBe(2);
    expect(c.calls).toEqual(['completeFloor:1:1', 'enterFloor:1:2', 'attachWorld', 'checkpoint:stairs']);
  });

  it('Rest checkpoints at the next floor entry and opens the Chapel with the Forge highlighted; Continue resumes there', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    s.rest();
    expect(h.chapel).toEqual([{ highlightForge: true }]);
    expect(h.detached).toEqual([s]);
    expect(c.doc()).toMatchObject({ floor: 2, current: { arrival: 'entry' } });
    expect(c.calls).toContain('checkpoint:stairs');
    // Continue (the Chapel): same run, floor 2's entry, measured from the tap.
    const h2 = fakeHost();
    h2.clock = 5000;
    const r = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' }, tapAt: 5000 }));
    r.start(h2);
    expect(r.startKind).toBe('exact');
    expect(r.layout.floor).toBe(2);
    expect(lootLedger(r.world)?.run).toBe(1);
    expect(h2.launches[0].opts).toMatchObject({ clock: 'reset', startedAt: 5000 });
    frame(r, h2, 40);
    expect(r.resumeMs).toBe(40);
    expect(h2.telemetry!.report().m2?.expedition).toMatchObject({ resumed: { kind: 'exact', chamber: 1 }, resumeMs: 40 });
  });

  it('Continue with nothing saved throws NoExpeditionToResume (the shell opens the Chapel with a notice)', () => {
    const profile = realProfile();
    expect(() => new ExpeditionSession(opts(profile, { start: { kind: 'continue' } }))).toThrow(NoExpeditionToResume);
  });

  it('a shifted resume announces SHIFTED_NOTICE in the resumed world (an info banner)', () => {
    const c = cProfile();
    const s0 = new ExpeditionSession(opts(c.profile));
    s0.start(fakeHost());
    s0.end('abandoned');
    c.ops.checkpoint({ ...(c.doc() as RunDoc), contentHash: 'older-build' }, 'menu');
    const s = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' } }));
    expect(s.startKind).toBe('shifted');
    expect(s.notice).toBe(SHIFTED_NOTICE);
    const fx = s.world.drainFx();
    expect(fx).toContainEqual({ type: 'announce', text: SHIFTED_NOTICE, style: 'info' });
  });
});

describe('ExpeditionSession: death and the rise (SPEC §5.6, R7, R20)', () => {
  it('after the fall: detach → noteDeath → runInfo → attach → checkpoint; the entry with full vitals, attempt + 1', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    const entry = s.layout.rooms.find((r) => r.id === s.layout.entry)!;
    const door = entry.doors[0];
    setExit(s.world, { kind: 'door', doorId: door.id, to: door.to });
    until(s, h, () => s.state === 'play' && s.transitions === 1);
    const hero = s.world.player()!;
    hero.health!.hp = 0;
    s.world.director.phase = 'defeat';
    c.calls.length = 0;
    frame(s, h);
    expect(s.state).toBe('dying');
    h.clock += RISE_DELAY_MS;
    frame(s, h);
    expect(h.suspends.at(-1)).toBe('rise');
    until(s, h, () => s.transitions === 2);
    expect(c.calls).toEqual(['detach', 'noteDeath', 'runInfo', 'attachWorld', 'checkpoint:transition']);
    expect(lootLedger(s.world)?.attempt).toBe(1);
    expect(s.doc.current).toMatchObject({ roomId: s.layout.entry, arrival: 'respawn' });
    expect(s.doc.stats.deaths).toBe(1);
    const risen = s.world.player()!;
    expect(risen.health!.hp).toBe(risen.health!.max);
    expect(s.doc.carry.lifeFrac).toBe(1);
    const rows = h.telemetry!.report().m2!.rooms;
    expect(rows.map((r) => r.result)).toEqual(['left', 'died', 'open']);
  });
});

describe('ExpeditionSession: the sealed Vigil gate (floor 3, R8)', () => {
  it('ends the expedition (completeFloor, endExpedition gate) and shows the expedition results after the banner', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    expect(s.layout.floor).toBe(3);
    setExit(s.world, { kind: 'runEnd', result: 'cleared' });
    frame(s, h);
    expect(c.calls).toContain('completeFloor:1:3');
    expect(c.calls).toContain('endExpedition:gate');
    expect(h.closed).toEqual(['victory']);
    h.clock += RESULTS_DELAY_MS;
    expect(frame(s, h)).toBe('end');
    expect(h.results).toHaveLength(1);
    const r = h.results[0];
    expect(r.kind).toBe('expedition');
    expect(r.outcome).toBe('victory');
    expect(r.expedition).toMatchObject({ descent: 1, floorReached: 3, end: 'gate', unlockedDescent: 2, gateText: SEALED_GATE_TEXT });
    expect(h.mode).toBe('results');
  });
});

describe('ExpeditionSession: floor view variant (SPEC §6.1, §6.9, R8)', () => {
  it('one world per floor with the floor ground cap; doors never exit; a room change checkpoints in place', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { presentation: 'floor' }));
    const h = fakeHost();
    s.start(h);
    expect(mapDungeonInfo(s.world.map)?.presentation).toBe('floor');
    expect(c.doc()?.presentation).toBe('floor');
    setExit(s.world, { kind: 'door', doorId: 1, to: 2 });
    frame(s, h);
    expect(dungeonHud(s.world)?.exit).toBeNull();
    expect(s.state).toBe('play');
    c.calls.length = 0;
    const other = s.layout.rooms.find((r) => r.id !== s.layout.entry && r.role !== 'secret')!;
    s.world.director.dungeon!.roomId = other.id;
    frame(s, h);
    expect(c.calls).toEqual(['checkpoint:roomClear']);
    expect(h.telemetry!.report().m2!.rooms.map((r) => r.roomId)).toEqual([s.layout.entry, other.id]);
    expect(GROUND_CAP_FLOOR).toBe(64);
  });

  it('the trapdoor runs inside a 0.3 s fade; with no in-world exit (W0 director) the floor world is rebuilt at the reliquary', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { presentation: 'floor', debug: { revealSecret: true } }));
    const h = fakeHost();
    s.start(h);
    setExit(s.world, { kind: 'trapdoor', to: s.layout.secret.roomId });
    frame(s, h);
    expect(h.fades.at(-1)).toEqual([true, IN_WORLD_FADE_MS / 2]);
    until(s, h, () => s.transitions === 1);
    expect(h.fades.at(-1)).toEqual([false, IN_WORLD_FADE_MS / 2]);
    expect(mapDungeonInfo(s.world.map)?.presentation).toBe('floor');
    expect(s.doc.current).toMatchObject({ roomId: s.layout.secret.roomId, arrival: 'trapdoor' });
  });

  it('a floor RunDoc resumes as chambers when the device has the floor view off (R19)', () => {
    const c = cProfile();
    const s0 = new ExpeditionSession(opts(c.profile, { presentation: 'floor' }));
    s0.start(fakeHost());
    s0.end('abandoned');
    const s = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' }, presentation: 'chamber' }));
    expect(mapDungeonInfo(s.world.map)?.presentation).toBe('chamber');
  });
});

describe('ExpeditionSession: shell hooks', () => {
  it('bag view, tap-through only while playing outside an encounter, floor map inputs', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    expect(s.bagView()).toEqual({ badge: 0, rarity: null, full: false });
    expect(s.tapThroughAllowed()).toBe(true);
    const fm = s.floorMap()!;
    expect(fm).toMatchObject({ floorName: 'The Charnel Stair', currentRoomId: s.layout.entry, visited: [s.layout.entry], secretRevealed: false });
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    expect(s.tapThroughAllowed()).toBe(false);
    s.end('abandoned');
    expect(s.floorMap()).toBeNull();
  });

  it('newRunDoc stays the contract the fallback writes (a fixed seed reproduces the layout)', () => {
    const v = dungeonVersions();
    const layout = generateFloor(7, 1, 1);
    const d = newRunDoc({ runSeed: 7, run: 1, descent: 1, floor: 1, versions: v, presentation: 'chamber', entryRoomId: layout.entry, carry: { lifeFrac: 1, rage: 0, potions: 3, potionFill: 0, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} }, playSec: 0, startedAt: 0 });
    expect(d.current.roomId).toBe(layout.entry);
  });
});
