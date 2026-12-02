/**
 * ExpeditionSession (SPEC §5.6, §6.1, §6.8–§6.9, §8.4–§8.5; M2_PLAN §3.8 F "app-expedition"; stream F). DOM-free: the
 * session runs against a fake SessionHost and REAL worlds from B's generator, stamp and director (Inc 2 integration:
 * the W0 stubs are gone). The director's own behaviour therefore shows here: a room without an encounter (every floor's
 * entry) clears on its first visit (R12: a 'cleared' room row, a `checkpointSeq` raise and its 'roomClear' checkpoint);
 * the floor view tracks the hero's room from its position (`dungeon.roomId` is the director's to write); the floor view's
 * trapdoor / ladder are taken in place (`takeInWorldExit`). Door, stairs, trapdoor and gate exits are still raised by
 * hand (`dungeon.exit`, where the director would set it when the hero walks there, R8); a death goes through the sim
 * (`killEntity` → B's director enters 'defeat', R7). The rebuild fallback of an in-world exit the director refuses is
 * exercised in app-expedition-settle.test.ts (director mocked).
 *
 * Two profiles: C's real ProfileService (createProfileService: all nine Inc 2 members) and a fake over it that records
 * the call ORDER stream C published for F (attachWorld before checkpoint; death: detach → noteDeath → runInfo →
 * attachWorld → checkpoint; stairs: completeFloor → checkpoint; Rest: completeFloor → detach → checkpoint).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import type { ExpeditionResumeInfo, ExpeditionStartInfo, ProfileService, ProfileWorldSource, SavePointReason } from '../src/app/profile/types';
import { EXPEDITION_MEMBERS, expeditionOps, MissingExpeditionMembers, type ExpeditionOps } from '../src/app/session/expeditionOps';
import {
  ExpeditionSession, FADE_IN_MS, FADE_OUT_MS, IN_WORLD_FADE_MS, NoExpeditionToResume, NOTICE_MAX_CHARS, noticeBanners, RISE_DELAY_MS,
} from '../src/app/session/ExpeditionSession';
import { RESULTS_DELAY_MS } from '../src/app/session/LabSession';
import type { GameSession, LaunchOpts, SessionHost, TelemetryEnd, TelemetryMeta } from '../src/app/session/types';
import { formatReport } from '../src/app/telemetry/report';
import { RunTelemetry } from '../src/app/telemetry/RunTelemetry';
import { OSSUARY_RECIPE } from '../src/content/dungeons/ossuary/recipe';
import { SEALED_GATE_TEXT, SHIFTED_NOTICE } from '../src/content/dungeons/ossuary/descents';
import { GROUND_CAP, GROUND_CAP_FLOOR } from '../src/content/loot/rules';
import { emptyExpeditionStats, rescueNotice } from '../src/meta/expedition';
import type { RunDoc } from '../src/meta/types';
import { MemoryStorage } from '../src/persist/storage';
import { createHeroStore } from '../src/persist/hero';
import { createAccountStore } from '../src/persist/account';
import { createRunStore } from '../src/persist/run';
import { dealDamage, killEntity } from '../src/sim/combat';
import { dungeonHud, interactables, vigilView } from '../src/sim/dungeon/director';
import { dungeonVersions, generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import type { DungeonLayout } from '../src/sim/dungeon/types';
import { installedPowers } from '../src/sim/items/powers';
import { heroPowerClock, powerKey } from '../src/sim/items/powers/clock';
import type { ItemInstance } from '../src/sim/items/types';
import { dropFrom, lootLedger, lootStats, lootView } from '../src/sim/loot/runtime';
import { WORLDS } from '../src/sim/loot/state';
import { takeItem } from '../src/sim/loot/pickup';
import { env, fs, path, REPO_ROOT } from './helpers/node';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type FxEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import type { ChapelOpenOpts, NavigationLog, RunSummary, StairsSummary } from '../src/ui/types';
import { sampleItems } from './fixtures/items/sample';
import { sampleNamedItem } from './fixtures/items/sampleNamed';
import { worldLootSink } from './helpers/worldLootSink';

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
  const ops = expeditionOps(base);   // C's real members; the fake only records the order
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

/** C's Inc 2 ProfileService members (W0 contract), in expeditionOps' order. */
const INC2_MEMBERS = ['beginExpedition', 'resumeExpedition', 'expedition', 'checkpoint', 'runInfo', 'noteDeath', 'enterFloor', 'completeFloor', 'endExpedition'];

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

  it('C\'s ProfileService serves all nine expedition members: the RunDoc lands in hc.run and survives a reload', () => {
    // Integration: the pre-integration session-local fallback (an in-memory RunDoc, nothing a reload could resume) is
    // gone. C's service implements every member; the first checkpoint is pumped under the first fade-in (R20).
    const storage = new MemoryStorage();
    const profile = realProfile(storage);
    expect(EXPEDITION_MEMBERS).toEqual(INC2_MEMBERS);
    for (const k of INC2_MEMBERS) expect(typeof (profile as unknown as Record<string, unknown>)[k], k).toBe('function');
    const s = new ExpeditionSession(opts(profile));
    const h = fakeHost();
    s.start(h);
    for (let i = 0; i < 6; i++) frame(s, h);
    expect(lootLedger(s.world)?.run).toBe(1);
    expect(s.ops.saved()?.run).toBe(1);
    const heroId = profile.view().heroId;
    expect(storage.getItem(`hc.run.${heroId}.a`) ?? storage.getItem(`hc.run.${heroId}.b`)).not.toBeNull();
    // A reload (a fresh service on the same storage): Continue resumes the stored checkpoint.
    s.end('abandoned');
    const r = new ExpeditionSession(opts(realProfile(storage), { start: { kind: 'continue' } }));
    expect(r.startKind).toBe('exact');
    expect(r.doc.run).toBe(1);
  });

  it('a profile service without every expedition member is refused (never a silent in-memory expedition)', () => {
    const profile = realProfile();
    const partial = Object.assign(Object.create(profile) as ProfileService, { checkpoint: undefined, runInfo: undefined });
    expect(() => expeditionOps(partial)).toThrow(MissingExpeditionMembers);
    try { expeditionOps(partial); } catch (e) { expect((e as MissingExpeditionMembers).missing).toEqual(['checkpoint', 'runInfo']); }
    expect(() => new ExpeditionSession(opts(partial))).toThrow(MissingExpeditionMembers);
  });
});

describe('ExpeditionSession: chamber transitions (SPEC §6.1, R8, R20)', () => {
  it('carries a named power cooldown through an unequipped chamber, a reload and re-equipping', () => {
    const storage = new MemoryStorage();
    const profile = realProfile(storage);
    const coil = sampleNamedItem('penitentsCoil');
    profile.syncHero(coil.requiredLevel, 0);
    expect(profile.lootSink().tryTakeItem(coil)).toBe(true);
    expect(profile.actions.equip(coil.uid, 'ring1').ok).toBe(true);
    const s = new ExpeditionSession(opts(profile));
    const h = fakeHost();
    s.start(h);
    const entry = s.world;
    const hero = entry.player()!;
    expect(installedPowers(entry, hero)).toEqual([coil.uid]);

    const key = powerKey(coil.uid, 'penance');
    heroPowerClock(entry, hero).arm(key, entry.time, 8);
    expect(profile.actions.unequip('ring1').ok).toBe(true);
    s.inventoryChanged(true);
    expect(installedPowers(entry, hero)).toEqual([]);
    toSecondRoom(s, h);
    const remaining = s.liveDoc().carry.powerCooldowns[key];
    expect(remaining).toBeCloseTo(8 - entry.time - s.world.time, 6);
    expect(remaining).toBeGreaterThan(0);
    s.end('abandoned');

    const restored = realProfile(storage);
    const resumed = new ExpeditionSession(opts(restored, { start: { kind: 'continue' } }));
    resumed.start(fakeHost());
    expect(resumed.startKind).toBe('exact');
    const w = resumed.world;
    const wearer = w.player()!;
    expect(resumed.liveDoc().carry.powerCooldowns[key]).toBeCloseTo(remaining, 6);
    expect(restored.actions.equip(coil.uid, 'ring1').ok).toBe(true);
    resumed.inventoryChanged(true);
    expect(installedPowers(w, wearer)).toEqual([coil.uid]);
    expect(heroPowerClock(w, wearer).ready(key, w.time)).toBe(false);
  });

  it('a door: suspend + fade out 160 ms, swap inside the black (clock transition), fade in 220 ms, the doc follows', () => {
    const c = cProfile();
    // runSeed 1 (edited by stream B with GEN_VERSION 2, R1): the entry's first door leads to a room with an encounter, as
    // runSeed 7 did under GEN_VERSION 1.
    const s = new ExpeditionSession(opts(c.profile, { runSeed: 1 }));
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
    // Report v3: one room row per visit. The entry has no encounter: B's director clears it on its first visit (R12).
    const role = s.layout.rooms.find((r) => r.id === door.to)!.role;
    let rows = h.telemetry!.report().m2!.rooms;
    expect(s.layout.rooms.find((r) => r.id === entry.id)!.encounter).toBeNull();
    expect(rows.map((r) => [r.roomId, r.role, r.result])).toEqual([[entry.id, 'entry', 'cleared'], [door.to, role, 'open']]);
    expect(rows[1].swapMs).toBe(3);
    expect(rows[1].bakeMs).toBe(40);
    expect(rows[1].rtMB).toBe(6);
    // Back through the same door before the encounter room activates (arrival + 0.6 s): its visit closes 'left'.
    expect(s.layout.rooms.find((r) => r.id === door.to)!.encounter).not.toBeNull();
    expect(s.world.director.phase).not.toBe('fighting');
    setExit(s.world, { kind: 'door', doorId: door.id, to: entry.id });
    until(s, h, () => s.state === 'play' && s.transitions === 2);
    rows = h.telemetry!.report().m2!.rooms;
    expect(rows.map((r) => [r.roomId, r.result])).toEqual([[entry.id, 'cleared'], [door.to, 'left'], [entry.id, 'open']]);
    expect(s.doc.rooms.cleared).toContain(entry.id);
    expect(s.doc.rooms.cleared).not.toContain(door.to);
  });

  it('tells the recorder when each fade-in ENDS (report v3 "frame after fade-in"); the report carries floor times', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    const t = h.telemetry!;
    const ends: number[] = [];
    const orig = t.fadeInEnded.bind(t);
    t.fadeInEnded = () => { ends.push(h.clock); orig(); };
    let swapAt = -1;
    const launch = h.launchWorld;
    h.launchWorld = (w, o) => { swapAt = h.clock; return launch(w, o); };
    toSecondRoom(s, h);
    // Exactly once, in the first frame at least FADE_IN_MS after the swap (the frame that ended the fade-in).
    expect(ends).toHaveLength(1);
    expect(ends[0] - swapAt).toBeGreaterThanOrEqual(FADE_IN_MS);
    expect(ends[0] - swapAt).toBeLessThan(FADE_IN_MS + 16);
    // Report v3: the expedition's floor times come from the session (the live floor folded in).
    for (let i = 0; i < 30; i++) frame(s, h);
    const x = t.report().m2!.expedition!;
    expect(x.floorSec).not.toBeNull();
    expect(x.floorSec![0]).toBeGreaterThan(0);
    expect(x.secretsFound).toBe(0);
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
    const entry = layout.rooms.find((r) => r.id === layout.entry)!;
    const item = sampleItems()[0];
    // QA Q27: ground saved in TWO rooms — a chamber world restores its own room's only.
    const elsewhere: ItemInstance = { ...sampleItems()[1], uid: 'qa-q27-entry-item' };
    const doc: RunDoc = {
      ...(c.doc() as RunDoc),
      current: { roomId: room.id, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
      ground: [
        { item, x: 1 + 16 * room.cell.cx + 5.5, y: 1 + 16 * room.cell.cy + 7.5, roomId: room.id },
        { item: elsewhere, x: 1 + 16 * entry.cell.cx + 4.5, y: 1 + 16 * entry.cell.cy + 6.5, roomId: entry.id },
      ],
    };
    s0.end('abandoned');
    c.ops.checkpoint(doc, 'menu');
    // Gather and walk-over off: the ground stays as saved while the test reads it.
    const s = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' }, settings: { ...DEFAULT_SETTINGS, lootGather: false, autoPickup: false } }));
    const h = fakeHost();
    s.start(h);
    const o = mapDungeonInfo(s.world.map)!.origin;
    const g = lootView(s.world)!.ground.find((x) => x.item.uid === item.uid)!;
    expect(g).toBeDefined();
    expect([g.pos.x, g.pos.y]).toEqual([doc.ground[0].x - o.x, doc.ground[0].y - o.y]);
    expect(lootView(s.world)!.ground.map((x) => x.item.uid)).toEqual([item.uid]);
    const saved = (d: Readonly<RunDoc>) => d.ground.map((x) => [x.item.uid, x.x, x.y, x.roomId]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const want = saved(doc);
    expect(saved(s.liveDoc())).toEqual(want);
    // Left through a door: both items are still saved, each in its room, at the same FLOOR-frame coordinates; the next
    // chamber shows only its own room's.
    const door = room.doors[0];
    setExit(s.world, { kind: 'door', doorId: door.id, to: door.to });
    until(s, h, () => s.transitions === 1 && s.state === 'play');
    expect(saved(s.doc)).toEqual(want);
    expect(lootView(s.world)!.ground.map((x) => x.item.uid)).toEqual(doc.ground.filter((x) => x.roomId === door.to).map((x) => x.item.uid));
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
    // The swap's stairs checkpoint (the new world attached first), then the next floor's entry: no encounter, so B's
    // director clears it on the world's first step (R12) and the session folds that clear into a 'roomClear' checkpoint.
    expect(c.calls).toEqual(['completeFloor:1:1', 'enterFloor:1:2', 'attachWorld', 'checkpoint:stairs', 'checkpoint:roomClear']);
    expect(s.layout.rooms.find((r) => r.id === s.layout.entry)!.encounter).toBeNull();
    expect(s.doc.rooms.cleared).toEqual([s.layout.entry]);
    expect(c.doc()).toMatchObject({ floor: 2, rooms: { cleared: [s.layout.entry] } });
  });

  it('Rest checkpoints at the next floor entry and opens the Chapel with the Forge highlighted; Continue resumes there', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    c.calls.length = 0;
    s.rest();
    expect(h.chapel).toEqual([{ highlightForge: true }]);
    expect(h.detached).toEqual([s]);
    expect(c.doc()).toMatchObject({ floor: 2, current: { arrival: 'entry' } });
    // Final QA: no world of floor 2 is built before the Chapel, so floor 1's is DETACHED before floor 2's checkpoint
    // (C's order: a new world attached before an explicit checkpoint, else the old one detached first, as at a death).
    // Attached, it was pulled at that run write and folded over floor 2's entry. The session's end detaches again.
    expect(c.calls).toEqual(['completeFloor:1:1', 'enterFloor:1:2', 'detach', 'checkpoint:stairs', 'detach']);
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

  it('C\'s notices are announced as info banners of ≤ 90 chars: a shifted resume whose rescue overflowed Recovered', () => {
    // C appends the rescue loss to SHIFTED_NOTICE (≈ 110 chars in one string): the session splits it into two banners.
    const c = cProfile();
    const s0 = new ExpeditionSession(opts(c.profile));
    s0.start(fakeHost());
    s0.end('abandoned');
    const items = sampleItems();
    const ground: RunDoc['ground'] = Array.from({ length: 23 }, (_, i) => ({ item: { ...items[i % items.length], uid: `shifted-${i}` }, x: 5.5, y: 5.5, roomId: s0.layout.entry }));
    c.ops.checkpoint({ ...(c.doc() as RunDoc), contentHash: 'older-build', ground }, 'menu');
    const s = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' } }));
    expect(s.startKind).toBe('shifted');
    const lost = rescueNotice(3)!;
    expect(s.notice).toBe(`${SHIFTED_NOTICE} ${lost}`);
    expect(s.notice!.length).toBeGreaterThan(NOTICE_MAX_CHARS);
    const banners = s.world.drainFx().filter((e) => e.type === 'announce' && e.style === 'info');
    expect(banners).toEqual([{ type: 'announce', text: SHIFTED_NOTICE, style: 'info' }, { type: 'announce', text: lost, style: 'info' }]);
  });

  it('C\'s notices: a new expedition that replaced a stale checkpoint announces the rescue loss (ExpeditionStartInfo.notice)', () => {
    const profile = realProfile();
    const s0 = new ExpeditionSession(opts(profile));
    s0.start(fakeHost());
    s0.end('abandoned');
    const items = sampleItems();
    const ground: RunDoc['ground'] = Array.from({ length: 22 }, (_, i) => ({ item: { ...items[i % items.length], uid: `stale-${i}` }, x: 5.5, y: 5.5, roomId: s0.layout.entry }));
    profile.checkpoint({ ...profile.expedition()!, ground }, 'menu');
    profile.beginRun('courtyard');   // ossuary hidden meanwhile: the run advance makes the checkpoint stale (R18, R19)
    const s = new ExpeditionSession(opts(profile));
    expect(s.notice).toBe(rescueNotice(2));
    expect(s.world.drainFx().filter((e) => e.type === 'announce' && e.style === 'info')).toEqual([{ type: 'announce', text: rescueNotice(2), style: 'info' }]);
    expect(profile.view().recovered).toHaveLength(20);
    // No notice, no banner.
    const plain = new ExpeditionSession(opts(realProfile()));
    expect(plain.notice).toBeNull();
    expect(plain.world.drainFx().some((e) => e.type === 'announce' && e.style === 'info')).toBe(false);
  });

  it('noticeBanners: every banner ≤ NOTICE_MAX_CHARS, split at sentence ends, then at word breaks', () => {
    expect(noticeBanners(SHIFTED_NOTICE)).toEqual([SHIFTED_NOTICE]);
    expect(noticeBanners('Short one.')).toEqual(['Short one.']);
    const long = `${'word '.repeat(40).trim()}. Second sentence.`;
    const b = noticeBanners(long);
    expect(b.every((x) => x.length > 0 && x.length <= NOTICE_MAX_CHARS)).toBe(true);
    expect(b.join(' ')).toBe(long);
    expect(b.at(-1)).toBe('Second sentence.');
  });

  it('regression: a pause at the stairs (backgrounding, rotation) shows the summary again on resume — no dead end', () => {
    // The UI shows one screen at a time: the pause menu replaced the summary, and the sim stays held with input off.
    // Before the fix resume() only refreshed the bag: a frozen chamber with no summary, no controls and no menu.
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    expect(h.stairs).toHaveLength(1);
    expect(s.pause('background')).toBe('menu');
    s.resume();
    expect(h.stairs).toHaveLength(2);
    expect(h.stairs[1]).toBe(h.stairs[0]);
    expect(s.state).toBe('stairs');
    // Outside the stairs a resume shows nothing.
    s.leaveIt('goBack');
    s.pause('menu');
    s.resume();
    expect(h.stairs).toHaveLength(2);
  });

  it('regression: the stairs summary spoils are this floor\'s only (items and currency since the floor began)', () => {
    const profile = realProfile();
    const ops = expeditionOps(profile);
    const s = new ExpeditionSession(opts(profile, { ops }));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    const item = { ...sampleItems().find((i) => i.rarity === 'rare')!, uid: 'floor1-rare' };
    expect(profile.lootSink().tryTakeItem(item)).toBe(true);
    profile.lootSink().addCurrency('ash', 30);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    expect(h.stairs[0].spoils.items.map((x) => x.uid)).toEqual(['floor1-rare']);
    expect(h.stairs[0].spoils.currency).toEqual({ ash: 30 });
    s.stairsDescend();
    until(s, h, () => s.floor === 2 && s.state === 'play');
    const magic = { ...sampleItems().find((i) => i.rarity === 'magic')!, uid: 'floor2-magic' };
    expect(profile.lootSink().tryTakeItem(magic)).toBe(true);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    const f2 = h.stairs.at(-1)!;
    expect(f2.floor).toBe(2);
    expect(f2.spoils.items.map((x) => x.uid)).toEqual(['floor2-magic']);
    expect(f2.spoils.currency).toEqual({});
    expect(f2.spoils.bestFindUid).toBe('floor2-magic');
  });

  it('the best find survives later, lesser checkpoint windows; a mid-floor Continue keeps it in the stairs spoils', () => {
    const c = cProfile();
    const profile = c.profile;
    const s = new ExpeditionSession(opts(profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    const pickup = (it: ItemInstance): void => {
      // Through the world's loot sink, as a real pickup: the session tallies what reaches the profile there.
      expect(worldLootSink(s.world).tryTakeItem(it)).toBe(true);
      const fx: FxEvent[] = [{ type: 'loot', phase: 'pickup', gid: 1, uid: it.uid, rarity: it.rarity, veiled: false, pos: { x: 0, y: 0 }, method: 'walk' }];
      s.afterFrame((h.clock += 16), 16, fx);
    };
    const rare = { ...sampleItems().find((i) => i.rarity === 'rare')!, uid: 'best-rare' };
    const magic = { ...sampleItems().find((i) => i.rarity === 'magic')!, uid: 'later-magic' };
    pickup(rare);
    s.world.director.dungeon!.checkpointSeq++;
    frame(s, h);
    pickup(magic);
    s.world.director.dungeon!.checkpointSeq++;
    frame(s, h);
    // Before the fix addStats let the later window's Magic replace the Rare.
    expect(s.doc.stats.bestFindUid).toBe('best-rare');
    expect(s.doc.floorStats.bestFindUid).toBe('best-rare');
    // The app closes mid-floor; Continue; the stairs: the Rare found before the resume is still this floor's best.
    s.end('abandoned');
    const r = new ExpeditionSession(opts(profile, { start: { kind: 'continue' } }));
    const h2 = fakeHost();
    r.start(h2);
    frame(r, h2);
    setExit(r.world, { kind: 'stairs' });
    frame(r, h2);
    const sp = h2.stairs[0].spoils;
    expect(sp.items.map((x) => x.uid)).toContain('best-rare');
    expect(sp.bestFindUid).toBe('best-rare');
  });

  it('regression: resume time is measured with the shell clock (performance.now), not the rAF timestamp, and never clamped', () => {
    // Chrome stamps a frame with its vsync time, which can precede the end of the click task that ran the whole resume:
    // `now - tapAt` then hid the synchronous work (clamped to 0 here before the fix).
    const c = cProfile();
    const s0 = new ExpeditionSession(opts(c.profile));
    s0.start(fakeHost());
    s0.end('abandoned');
    const h = fakeHost();
    h.clock = 5000;
    const r = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' }, tapAt: 5000 }));
    r.start(h);
    h.clock = 5650;                                   // the shell's clock when the first frame runs
    r.afterFrame(4990, 16, r.world.drainFx());        // the frame's rAF timestamp precedes the tap
    expect(r.resumeMs).toBe(650);
    expect(h.telemetry!.report().m2?.expedition?.resumeMs).toBe(650);
  });
});

describe('ExpeditionSession: the floor left is never folded into the next floor\'s doc (final QA: Rest)', () => {
  // Rest ran toNextFloor (the committed doc = floor 2's entry) and checkpointed it while floor 1's world was still
  // attached: that run write pulled ProfileWorldSource.runDoc, and liveDoc folded floor 1's rooms, chests, secret, ground
  // and statistics over floor 2's entry (the same checkpoint position, so the pin let it through). Continue then started
  // floor 2 partly cleared (chamber) or fully cleared (floor view).

  /** The chest's loot stays on floor 1's ground (no gather, no walk-over pickup). */
  const keep = { ...DEFAULT_SETTINGS, lootGather: false, autoPickup: false };

  /** Rooms from `from` to `to` through doors (breadth first). */
  function doorPath(layout: DungeonLayout, from: number, to: number): number[] {
    const prev = new Map<number, number>([[from, -1]]);
    const queue = [from];
    while (queue.length > 0) {
      const id = queue.shift()!;
      for (const d of layout.rooms.find((r) => r.id === id)!.doors) if (!prev.has(d.to)) { prev.set(d.to, id); queue.push(d.to); }
    }
    const path: number[] = [];
    for (let id = to; id !== -1; id = prev.get(id)!) path.unshift(id);
    return path;
  }

  /** The first regular room with a chest (never the reliquary). */
  const chestRoom = (layout: DungeonLayout) => layout.rooms.find((r) => r.chests.length > 0 && r.role !== 'secret')!;
  const chestIn = (s: ExpeditionSession, roomId: number) => interactables(s.world).find((v) => v.kind === 'chest' && v.roomId === roomId)!;
  const foes = (s: ExpeditionSession) => s.world.entities.filter((e) => e.kind === 'enemy' && e.alive).length;

  /**
   * Put the hero beside the chest of `roomId`: a chamber walks there door by door (each door exit raised by hand, where
   * the director would raise it); the floor view's director follows the hero into the room.
   */
  function toChest(s: ExpeditionSession, h: Host, roomId: number): void {
    if (s.presentation === 'chamber') {
      for (const id of doorPath(s.layout, s.doc.current.roomId, roomId).slice(1)) {
        const door = s.layout.rooms.find((r) => r.id === s.doc.current.roomId)!.doors.find((d) => d.to === id)!;
        const n = s.transitions;
        setExit(s.world, { kind: 'door', doorId: door.id, to: id });
        until(s, h, () => s.transitions === n + 1 && s.state === 'play');
      }
    }
    const hero = s.world.player()!;
    const c = chestIn(s, roomId);
    hero.pos.x = c.pos.x + 0.9;
    hero.pos.y = c.pos.y;
    for (let i = 0; i < 60; i++) frame(s, h);
  }

  /** Floor 1 walked: the hero opens the first chest room's chest (its guard killed), the loot left on the ground. */
  function openChest(s: ExpeditionSession, h: Host): number {
    const room = chestRoom(s.layout).id;
    toChest(s, h, room);
    const hero = s.world.player()!;
    for (let i = 0; i < 60 && chestIn(s, room).state !== 'open'; i++) {
      for (const e of s.world.entities) if (e.kind === 'enemy' && e.alive) killEntity(s.world, e, hero, null);
      hero.pos.x = chestIn(s, room).pos.x + 0.9;
      hero.pos.y = chestIn(s, room).pos.y;
      for (let k = 0; k < 10; k++) frame(s, h);
    }
    expect(chestIn(s, room).state).toBe('open');
    return room;
  }

  /** At the stairs of `floor` (1 by default): what a fold would carry over (a cleared room past the entry, a chest, the secret, ground). */
  function atStairs(s: ExpeditionSession, h: Host, floor = 1): RunDoc {
    const room = openChest(s, h);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    expect(s.state).toBe('stairs');
    const floor1 = s.liveDoc();
    expect(floor1.floor).toBe(floor);
    expect(floor1.rooms.cleared).toContain(room);
    expect(floor1.rooms.chestsOpened.length).toBeGreaterThan(0);
    expect(floor1.rooms.secretRevealed).toBe(true);
    expect(floor1.ground.length).toBeGreaterThan(0);
    return floor1;
  }

  /** nextFloor's doc: floor 2's entry and nothing else of floor 2 (its floor statistics empty). */
  function expectFloor2Entry(doc: Readonly<RunDoc>, entry: number): void {
    expect(doc).toMatchObject({
      floor: 2, ground: [],
      current: { roomId: entry, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
      rooms: { cleared: [], visited: [entry], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [] },
    });
    expect(doc.floorStats).toEqual(emptyExpeditionStats());
  }

  for (const presentation of ['chamber', 'floor'] as const) {
    it(`Rest stores floor 2's entry as nextFloor made it; Continue starts floor 2 fresh (${presentation}, C's real ProfileService)`, () => {
      const storage = new MemoryStorage();
      const s = new ExpeditionSession(opts(realProfile(storage), { presentation, settings: keep, debug: { revealSecret: true } }));
      const h = fakeHost();
      s.start(h);
      frame(s, h);
      const floor1 = atStairs(s, h);
      s.rest();
      expect(h.chapel).toEqual([{ highlightForge: true }]);
      const entry = s.layout.entry;
      expect(s.layout.floor).toBe(2);
      expectFloor2Entry(s.doc, entry);
      // The expedition's statistics: floor 1's as folded at the stairs plus the floor cleared — nothing counted twice.
      for (const k of ['roomsCleared', 'encountersCleared', 'chestsOpened', 'secretsFound', 'kills', 'deaths'] as const) expect(s.doc.stats[k], k).toBe(floor1.stats[k]);
      expect(s.doc.stats.floorsCleared).toBe(floor1.stats.floorsCleared + 1);
      // What the profile stored (a reload reads it): exactly the session's floor-2 entry doc.
      const stored = realProfile(storage).expedition();
      expect(stored).toEqual(s.doc);

      // Continue (the Chapel): floor 2 at its entry, nothing of floor 1 on it.
      const r = new ExpeditionSession(opts(realProfile(storage), { start: { kind: 'continue' }, presentation, settings: keep }));
      const h2 = fakeHost();
      r.start(h2);
      frame(r, h2);
      expect(r.startKind).toBe('exact');
      expect(r.floor).toBe(2);
      const hud = dungeonHud(r.world)!;
      expect(hud.roomId).toBe(entry);
      expect(hud.roomsCleared).toBeLessThanOrEqual(1);               // only the entry, cleared on its first step (R12)
      expect(r.doc.rooms.cleared.filter((id) => id !== entry)).toEqual([]);
      expect(r.doc.current).toMatchObject({ roomId: entry, arrival: 'entry' });
      expect(lootView(r.world)!.ground).toEqual([]);
      expect(interactables(r.world).filter((v) => v.kind === 'trapdoor').map((v) => v.state)).not.toContain('idle');
      // Floor 2's guarded chest: still locked, the room seals and its guard rises to fight.
      const room = chestRoom(r.layout);
      expect(room.encounter).not.toBeNull();
      toChest(r, h2, room.id);
      expect(chestIn(r, room.id).state).toBe('locked');
      expect(dungeonHud(r.world)).toMatchObject({ roomId: room.id, sealed: true });
      until(r, h2, () => foes(r) > 0, 300);
    });

    it(`Rest at the floor-1 AND floor-2 stairs, each Continue on a fresh ProfileService: floor 3 starts fresh, every floor counted once (${presentation})`, () => {
      const K = ['roomsCleared', 'encountersCleared', 'chestsOpened', 'secretsFound', 'kills', 'deaths'] as const;
      const storage = new MemoryStorage();
      const s1 = new ExpeditionSession(opts(realProfile(storage), { presentation, settings: keep, debug: { revealSecret: true } }));
      const h1 = fakeHost();
      s1.start(h1);
      frame(s1, h1);
      const floor1 = atStairs(s1, h1);
      s1.rest();
      expect(realProfile(storage).expedition()).toEqual(s1.doc);
      // Floor 2 after an app kill in the Chapel (a fresh service): walked like floor 1, then Rest again.
      const s2 = new ExpeditionSession(opts(realProfile(storage), { start: { kind: 'continue' }, presentation, settings: keep, debug: { revealSecret: true } }));
      const h2 = fakeHost();
      s2.start(h2);
      frame(s2, h2);
      expect(s2.floor).toBe(2);
      const floor2 = atStairs(s2, h2, 2);
      // Floor 1 is in the expedition's statistics once: floor 2's stairs = floor 1's stairs + floor 2's own.
      for (const k of K) expect(floor2.stats[k], k).toBe(floor1.stats[k] + floor2.floorStats[k]);
      expect(floor2.floorStats.chestsOpened).toBeGreaterThan(0);
      s2.rest();
      const entry = s2.layout.entry;
      expect(s2.layout.floor).toBe(3);
      expect(s2.doc).toMatchObject({
        floor: 3, ground: [],
        current: { roomId: entry, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
        rooms: { cleared: [], visited: [entry], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [] },
      });
      expect(s2.doc.floorStats).toEqual(emptyExpeditionStats());
      for (const k of K) expect(s2.doc.stats[k], k).toBe(floor2.stats[k]);
      expect(s2.doc.stats.floorsCleared).toBe(2);
      expect(realProfile(storage).expedition()).toEqual(s2.doc);

      // Floor 3 on a fresh service: its entry, nothing of floors 1–2 on it.
      const s3 = new ExpeditionSession(opts(realProfile(storage), { start: { kind: 'continue' }, presentation, settings: keep }));
      const h3 = fakeHost();
      s3.start(h3);
      frame(s3, h3);
      expect(s3.startKind).toBe('exact');
      expect(s3.floor).toBe(3);
      const hud = dungeonHud(s3.world)!;
      expect(hud.roomId).toBe(entry);
      expect(hud.roomsCleared).toBeLessThanOrEqual(1);
      expect(s3.doc.rooms.cleared.filter((id) => id !== entry)).toEqual([]);
      expect(s3.doc.rooms).toMatchObject({ chestsOpened: [], secretRevealed: false, killed: [] });
      expect(lootView(s3.world)!.ground).toEqual([]);
      expect(interactables(s3.world).filter((v) => v.kind === 'trapdoor').map((v) => v.state)).not.toContain('idle');
      expect(interactables(s3.world).filter((v) => v.kind === 'chest').map((v) => v.state)).not.toContain('open');
      for (const k of ['encountersCleared', 'chestsOpened', 'secretsFound', 'kills', 'deaths'] as const) expect(s3.doc.stats[k], k).toBe(floor2.stats[k]);
    });
  }

  it('from the floor change on, liveDoc never folds the floor-1 world into floor 2\'s doc (a run write inside it, Descend and Rest)', () => {
    // The defensive half: whatever detaches the world or sets the phase, a world of another floor than the committed
    // doc's is never folded. Inside toNextFloor (C's enterFloor runs with the doc already floor 2's and floor 1's world
    // still attached) a run write — a flush stands for any — pulls the session's runDoc.
    for (const action of ['descend', 'rest'] as const) {
      const storage = new MemoryStorage();
      const profile = realProfile(storage);
      const base = expeditionOps(profile);
      let s: ExpeditionSession | null = null;
      const seen: { live: RunDoc; run: RunDoc | null; doc: RunDoc; stored: RunDoc | null }[] = [];
      const ops: ExpeditionOps = {
        ...base,
        enterFloor: (d, f, a) => {
          base.enterFloor(d, f, a);
          if (!s || f !== 2) return;
          profile.flushNow('pagehide');
          seen.push({ live: s.liveDoc(), run: s.runDoc(), doc: s.doc as RunDoc, stored: profile.expedition() as RunDoc | null });
        },
      };
      s = new ExpeditionSession(opts(profile, { presentation: 'floor', settings: keep, debug: { revealSecret: true }, ops }));
      const h = fakeHost();
      s.start(h);
      frame(s, h);
      atStairs(s, h);
      if (action === 'rest') s.rest();
      else {
        s.stairsDescend();
        until(s, h, () => s!.state === 'play' && s!.transitions === 1);
      }
      expect(seen, action).toHaveLength(1);
      const [w] = seen;
      expectFloor2Entry(w.doc, s.layout.entry);
      expect(w.live, action).toBe(w.doc);
      expect(w.run, action).toBe(w.doc);
      expect(w.stored, action).toEqual(w.doc);
      s.end('stopped');
    }
  });
});

describe('ExpeditionSession: navigation log (SPEC §9: branch after the exit was seen, secret detour)', () => {
  /** A main-path room with a door to a room off the main path (not the reliquary). */
  /** A main-path room (not in `exclude`) with a door to a room off the main path (not the reliquary). */
  function branchDoor(layout: DungeonLayout, exclude: ReadonlySet<number>): { from: number; door: { id: number; to: number } } {
    for (const id of layout.mainPath) {
      if (exclude.has(id)) continue;
      const room = layout.rooms.find((r) => r.id === id)!;
      for (const d of room.doors) {
        const to = layout.rooms.find((r) => r.id === d.to)!;
        if (!to.critical && to.role !== 'secret') return { from: id, door: { id: d.id, to: d.to } };
      }
    }
    throw new Error('no branch door on this layout');
  }

  /** Continue into `from` with `visited` already visited, then take `door`. */
  function takeBranch(seenExit: boolean): NavigationLog[] {
    const c = cProfile();
    const s0 = new ExpeditionSession(opts(c.profile));
    s0.start(fakeHost());
    const layout = s0.layout;
    // The exit room and its door neighbours: visiting any of them makes the exit "seen" (R22).
    const near = new Set<number>([layout.exit]);
    for (const e of layout.edges) if (e.kind === 'door' && (e.a === layout.exit || e.b === layout.exit)) { near.add(e.a); near.add(e.b); }
    const { from, door } = branchDoor(layout, near);
    const visited = seenExit ? [...new Set([layout.entry, from, layout.exit])] : [...new Set([layout.entry, from])].filter((id) => !near.has(id));
    expect(visited).toContain(from);   // never a vacuous pass
    const doc: RunDoc = {
      ...(c.doc() as RunDoc),
      current: { roomId: from, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
      rooms: { ...(c.doc() as RunDoc).rooms, visited },
    };
    s0.end('abandoned');
    c.ops.checkpoint(doc, 'menu');
    const s = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' } }));
    const h = fakeHost();
    s.start(h);
    setExit(s.world, { kind: 'door', doorId: door.id, to: door.to });
    until(s, h, () => s.transitions === 1);
    return h.telemetry!.report().m2!.navigation;
  }

  it('entering a branch off the main path after the exit was seen is logged once', () => {
    const nav = takeBranch(true);
    expect(nav.map((n) => n.choice)).toEqual(['branch']);
    expect(nav[0].detail).toMatch(/^entered \w+ branch after seeing the exit \(floor 1\)$/);
  });

  it('a branch entered before the exit was seen is not a navigation choice', () => {
    expect(takeBranch(false)).toEqual([]);
  });

  it('the trapdoor is a secret detour', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { debug: { revealSecret: true } }));
    const h = fakeHost();
    s.start(h);
    setExit(s.world, { kind: 'trapdoor', to: s.layout.secret.roomId });
    until(s, h, () => s.transitions === 1);
    expect(h.telemetry!.report().m2!.navigation.map((n) => n.choice)).toEqual(['secretDetour']);
  });
});

/** Enter the first room behind the entry's first door (a chamber transition) and return its id. */
function toSecondRoom(s: ExpeditionSession, h: Host): number {
  const door = s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0];
  setExit(s.world, { kind: 'door', doorId: door.id, to: door.to });
  until(s, h, () => s.state === 'play' && s.transitions === 1);
  return door.to;
}

/** Kill the hero through the sim: B's director enters 'defeat' on the next step (R7: exit null, the world left intact). */
function kill(s: ExpeditionSession): void {
  killEntity(s.world, s.world.player()!, null, null);
}

describe('ExpeditionSession: death and the rise (SPEC §5.6, R7, R20)', () => {
  it('the death is booked in the defeat frame (detach → noteDeath → death checkpoint); the rise: runInfo → attach → checkpoint', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    toSecondRoom(s, h);
    kill(s);
    c.calls.length = 0;
    frame(s, h);
    expect(s.state).toBe('dying');
    expect(c.calls).toEqual(['detach', 'noteDeath', 'checkpoint:transition']);
    expect(c.doc()).toMatchObject({ current: { roomId: s.layout.entry, arrival: 'respawn' }, stats: { deaths: 1 }, carry: { lifeFrac: 1 } });
    h.clock += RISE_DELAY_MS;
    frame(s, h);
    expect(h.suspends.at(-1)).toBe('rise');
    until(s, h, () => s.transitions === 2);
    expect(c.calls).toEqual(['detach', 'noteDeath', 'checkpoint:transition', 'runInfo', 'attachWorld', 'checkpoint:transition']);
    expect(lootLedger(s.world)?.attempt).toBe(1);
    expect(s.doc.current).toMatchObject({ roomId: s.layout.entry, arrival: 'respawn' });
    expect(s.doc.stats.deaths).toBe(1);
    const risen = s.world.player()!;
    expect(risen.health!.hp).toBe(risen.health!.max);
    expect(s.doc.carry.lifeFrac).toBe(1);
    // The entry (no encounter) cleared on its first visit (R12); the room of death; the risen hero's entry.
    const rows = h.telemetry!.report().m2!.rooms;
    expect(rows.map((r) => [r.roomId, r.result])).toEqual([[s.layout.entry, 'cleared'], [s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0].to, 'died'], [s.layout.entry, 'open']]);
  });

  it('regression: an app kill during the fall cannot undo the death (the pulled doc and Continue rise at the entry)', () => {
    // Before the fix the live checkpoint during the 1.5 s fall was the room of death with the dead hero's carry and no
    // death counted: Continue brought the hero back at 1 HP in the room of death, attempt and deaths unchanged.
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    const roomOfDeath = toSecondRoom(s, h);
    kill(s);
    frame(s, h);
    expect(s.state).toBe('dying');
    // pagehide → flushNow: the run write pulls the live doc (the profile is detached, so it writes the checkpoint).
    const pulled = s.runDoc()!;
    expect(pulled.current).toMatchObject({ roomId: s.layout.entry, arrival: 'respawn' });
    expect(pulled.carry.lifeFrac).toBe(1);
    expect(pulled.stats.deaths).toBe(1);
    expect(pulled.rooms.visited).toContain(roomOfDeath);
    expect(c.source()).toBeNull();
    // The app dies; the next launch: Continue.
    s.end('abandoned');
    expect(c.doc()).toMatchObject({ current: { roomId: s.layout.entry, arrival: 'respawn' }, stats: { deaths: 1 } });
    const r = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' } }));
    r.start(fakeHost());
    expect(mapDungeonInfo(r.world.map)?.roomId).toBe(s.layout.entry);
    const hero = r.world.player()!;
    expect(hero.health!.hp).toBe(hero.health!.max);
    expect(hero.player!.potionCharges).toBe(hero.player!.potionMax);
    expect(r.doc.stats.deaths).toBe(1);
    expect(lootLedger(r.world)?.attempt).toBe(1);
  });

  it('regression: leaving during the rise fade-out writes the death checkpoint, not the room of death', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    toSecondRoom(s, h);
    kill(s);
    frame(s, h);
    h.clock += RISE_DELAY_MS;
    frame(s, h);
    expect(s.state).toBe('fadeOut');
    s.end('abandoned');
    expect(c.doc()).toMatchObject({ current: { roomId: s.layout.entry, arrival: 'respawn' }, stats: { deaths: 1 }, carry: { lifeFrac: 1 } });
    expect(c.attempts()).toBe(1);
  });

  it('nothing of the fall is checkpointed: a room clear raised by the dead world folds nothing over the death', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    toSecondRoom(s, h);
    kill(s);
    frame(s, h);
    c.calls.length = 0;
    s.world.director.dungeon!.checkpointSeq++;
    frame(s, h);
    expect(c.calls.filter((x) => x.startsWith('checkpoint'))).toEqual([]);
    expect(c.doc()?.current.roomId).toBe(s.layout.entry);
  });

  it('a death under a fade-in is booked too (the hero can die in the 220 ms after a swap)', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    const door = s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0];
    setExit(s.world, { kind: 'door', doorId: door.id, to: door.to });
    until(s, h, () => s.transitions === 1);
    expect(s.state).toBe('fadeIn');
    kill(s);
    frame(s, h);
    expect(s.state).toBe('dying');
    expect(c.doc()?.stats.deaths).toBe(1);
  });
});

describe('ExpeditionSession: the Ashen Vigil', () => {
  it('captures arena entry and phase 2, retries and reloads with the phase-start vitals', () => {
    const storage = new MemoryStorage();
    const c = cProfile(storage);
    const s = new ExpeditionSession(opts(c.profile, { vigilEnabled: true, debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    const arena = s.layout.rooms.find(room => room.role === 'boss')!;
    const door = arena.doors[0];
    const crossing = (to: number) => {
      setExit(s.world, { kind: 'door', doorId: door.id, to });
      until(s, h, () => s.doc.current.roomId === to && s.state === 'play');
    };
    crossing(s.layout.antechamber!);
    const first = s.world.player()!;
    first.health!.hp = first.health!.max * 0.8;
    crossing(arena.id);
    expect(s.doc.current.bossPhase).toBe(1);
    expect(s.doc.current.phaseCarry!.lifeFrac).toBeCloseTo(0.8, 2);
    until(s, h, () => vigilView(s.world)?.stage === 'fighting');
    const hero = s.world.player()!;
    const boss = s.world.get(vigilView(s.world)!.bossId)!;
    hero.health!.hp = hero.health!.max * 0.6;
    boss.health!.hp = boss.health!.max / 2;
    until(s, h, () => s.doc.current.bossPhase === 2);
    expect(c.calls).toContain('checkpoint:bossPhase');
    expect(s.doc.current.phaseCarry!.lifeFrac).toBeCloseTo(0.6, 2);
    hero.health!.hp = 1;
    kill(s);
    frame(s, h);
    expect(s.doc.current).toMatchObject({ roomId: arena.id, bossPhase: 2 });
    expect(s.doc.stats.deaths).toBe(1);
    until(s, h, () => s.state === 'play');
    expect(s.world.player()!.health!.hp / s.world.player()!.health!.max).toBeCloseTo(0.6, 2);
    s.world.player()!.health!.hp = 1;
    s.onHidden();
    const restored = new ExpeditionSession(opts(realProfile(storage), { start: { kind: 'continue' }, vigilEnabled: true }));
    expect(restored.world.player()!.health!.hp / restored.world.player()!.health!.max).toBeCloseTo(0.6, 2);
    const h2 = fakeHost();
    restored.start(h2);
    until(restored, h2, () => vigilView(restored.world)?.stage === 'fighting');
    const resumedBoss = restored.world.get(vigilView(restored.world)!.bossId)!;
    expect(resumedBoss.health!.hp / resumedBoss.health!.max).toBeCloseTo(0.5);
    expect(restored.doc.stats.deaths).toBe(1);
    for (const presentation of ['chamber', 'floor'] as const) {
      const hidden = new ExpeditionSession(opts(realProfile(storage), { start: { kind: 'continue' }, vigilEnabled: false, presentation }));
      const hh = fakeHost();
      hidden.start(hh);
      frame(hidden, hh);
      expect(dungeonHud(hidden.world)?.roomId).toBe(hidden.layout.antechamber);
      expect(hidden.doc.current.roomId).toBe(hidden.layout.antechamber);
      expect(hidden.doc.current.phaseCarry).toBeUndefined();
      expect(interactables(hidden.world)).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'gate', state: 'locked' })]));
    }
  });

  it('the floor view checkpoints the in-world arena entry and its phase change', () => {
    const profile = realProfile();
    const s = new ExpeditionSession(opts(profile, { presentation: 'floor', vigilEnabled: true, debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    const hero = s.world.player()!;
    const arena = s.layout.rooms.find(r => r.role === 'boss')!;
    hero.health!.hp = hero.health!.max * 0.7;
    Object.assign(hero.pos, arena.vigil!.start);
    Object.assign(hero.prevPos, hero.pos);
    until(s, h, () => s.doc.current.roomId === arena.id);
    expect(s.doc.current.bossPhase).toBe(1);
    expect(s.doc.current.phaseCarry!.lifeFrac).toBeCloseTo(0.7, 2);
    until(s, h, () => vigilView(s.world)?.stage === 'fighting');
    const boss = s.world.get(vigilView(s.world)!.bossId)!;
    hero.health!.hp = hero.health!.max * 0.4;
    boss.health!.hp = boss.health!.max / 2;
    until(s, h, () => s.doc.current.bossPhase === 2);
    expect(s.doc.current.phaseCarry!.lifeFrac).toBeCloseTo(0.4, 2);
    expect(s.transitions).toBe(0);
  });

  it('books the kill, delivers the delayed Tears, and uses the open gate for victory', () => {
    const profile = realProfile();
    const s = new ExpeditionSession(opts(profile, { vigilEnabled: true, namedEnabled: true, debug: { bossPhase: 2 } }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => vigilView(s.world)?.stage === 'fighting');
    const boss = s.world.get(vigilView(s.world)!.bossId)!;
    killEntity(s.world, boss, s.world.player()!, null);
    frame(s, h);
    expect(profile.view().progress).toMatchObject({ descentsUnlocked: 2, floorsCleared: 1 });
    until(s, h, () => s.doc.rooms.cleared.includes(s.layout.boss!));
    expect(s.doc.current.phaseCarry).toBeUndefined();
    const exit = interactables(s.world).find(v => v.kind === 'gate' && v.state === 'open')!;
    const hero = s.world.player()!;
    Object.assign(hero.pos, exit.pos);
    Object.assign(hero.prevPos, exit.pos);
    frame(s, h);
    if (s.state === 'stairs') {
      expect(h.stairs.at(-1)?.runEnd).toBe('victory');
      s.leaveIt('leave');
    } else {
      until(s, h, () => s.state === 'over');
    }
    expect(h.results.at(-1)?.expedition).toMatchObject({ end: 'victory', unlockedDescent: 2 });
    expect(profile.view().progress?.floorsCleared).toBe(1);
    expect(h.results.at(-1)?.spoils?.currency.tears).toBe(2);
    expect(profile.expedition()).toBeNull();
  });

  it.each(['gate', 'victory'] as const)('asks before leaving a Rare in another room at the %s ending', result => {
    const profile = realProfile();
    const original = expeditionOps(profile);
    const rare = sampleItems().find(item => item.rarity === 'rare')!;
    const ops: ExpeditionOps = {
      ...original,
      begin(d, v, o) {
        const start = original.begin(d, v, o);
        return { ...start, doc: { ...start.doc, ground: [{ item: rare, roomId: start.doc.current.roomId + 1, x: 1, y: 1 }] } };
      },
    };
    const s = new ExpeditionSession(opts(profile, { ops, vigilEnabled: result === 'victory', debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    const gate = () => { setExit(s.world, { kind: 'runEnd', result: result === 'victory' ? result : 'cleared' }); frame(s, h); };
    gate();
    expect(h.stairs.at(-1)).toMatchObject({ runEnd: result, leftBehind: [{ uid: rare.uid }] });
    expect(profile.expedition()).not.toBeNull();
    s.rest();
    expect(h.chapel).toHaveLength(0);
    s.leaveIt('goBack');
    expect(s.state).toBe('play');
    expect(dungeonHud(s.world)!.exit).toBeNull();
    gate();
    s.leaveIt('leave');
    expect(h.results.at(-1)?.expedition?.end).toBe(result);
    expect(profile.expedition()).toBeNull();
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

  it('regression: once the gate ended it, nothing brings the expedition back (runDoc null, onHidden writes nothing)', () => {
    // Before the fix runDoc() and onHidden kept the live doc for the 1.75 s banner: the fallback re-saved the RunDoc
    // after endExpedition and Continue resumed floor 3 (the gate counted twice); C's run write would have pulled it too.
    const profile = realProfile();
    const ops = expeditionOps(profile);
    const s = new ExpeditionSession(opts(profile, { ops, debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    setExit(s.world, { kind: 'runEnd', result: 'cleared' });
    frame(s, h);
    expect(s.state).toBe('ending');
    expect(ops.saved()).toBeNull();
    expect(s.runDoc()).toBeNull();
    s.onHidden();                        // backgrounded during the banner
    frame(s, h);                         // a pump of the banner
    expect(ops.saved()).toBeNull();
    h.clock += RESULTS_DELAY_MS;
    expect(frame(s, h)).toBe('end');
    expect(ops.saved()).toBeNull();
    expect(() => new ExpeditionSession(opts(profile, { ops, start: { kind: 'continue' } }))).toThrow(NoExpeditionToResume);
  });

  it('regression: the profile pulls null after endExpedition (C contract: "or null outside one")', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    const src = c.source()!;
    expect(src.runDoc?.()).not.toBeNull();
    setExit(s.world, { kind: 'runEnd', result: 'cleared' });
    frame(s, h);
    expect(c.calls).toContain('endExpedition:gate');
    expect(src.runDoc?.()).toBeNull();
    expect(s.floorMap()).toBeNull();
  });

  it('regression: pause → Abandon during the results banner shows the gate results at once and ends nothing twice', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    setExit(s.world, { kind: 'runEnd', result: 'cleared' });
    frame(s, h);
    expect(s.abandon()).toBe('results');
    expect(c.calls.filter((x) => x.startsWith('endExpedition'))).toEqual(['endExpedition:gate']);
    expect(h.results).toHaveLength(1);
    expect(h.results[0].expedition).toMatchObject({ end: 'gate' });
    expect(h.mode).toBe('results');
    expect(h.detached).toEqual([s]);
    h.clock += RESULTS_DELAY_MS;
    frame(s, h);
    expect(h.results).toHaveLength(1);
  });

  it('regression: the results count flasks, dodges and the highest hit of every chamber, not only the last', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    const st = s.world.player()!.player!.stats;
    st.potionsUsed = 3; st.dodges = 9; st.highestHit = 321;
    toSecondRoom(s, h);
    const st2 = s.world.player()!.player!.stats;
    st2.potionsUsed = 1; st2.dodges = 2; st2.highestHit = 120;
    setExit(s.world, { kind: 'runEnd', result: 'cleared' });
    frame(s, h);
    h.clock += RESULTS_DELAY_MS;
    expect(frame(s, h)).toBe('end');
    expect(h.results[0]).toMatchObject({ potionsUsed: 4, dodges: 11, highestHit: 321 });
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
    // The hero walks through the entry's door into the next room: B's director tracks the room from the hero's position
    // (dungeon.roomId is the director's), and the session checkpoints the room change in place (recordRoom alone).
    const world = s.world;
    const door = s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0];
    const rect = mapDungeonInfo(world.map)!.rooms.find((r) => r.roomId === door.to)!;
    c.calls.length = 0;
    const hero = world.player()!;
    hero.pos.x = hero.prevPos.x = rect.x + rect.w / 2;
    hero.pos.y = hero.prevPos.y = rect.y + rect.h / 2;
    frame(s, h);
    expect(dungeonHud(world)?.roomId).toBe(door.to);
    expect(c.calls).toEqual(['checkpoint:roomClear']);
    expect(s.world).toBe(world);
    expect(h.launches).toHaveLength(1);
    expect(c.doc()?.current).toMatchObject({ roomId: door.to, arrival: 'door', fromDoor: door.id });
    expect(c.doc()?.rooms.visited).toEqual([s.layout.entry, door.to]);
    expect(h.telemetry!.report().m2!.rooms.map((r) => r.roomId)).toEqual([s.layout.entry, door.to]);
    expect(GROUND_CAP_FLOOR).toBe(64);
  });

  it('regression (QA Q26): the floor world installs GROUND_CAP_FLOOR (30 saved Commons survive a drop); a chamber keeps GROUND_CAP', () => {
    // A's runtime enforces the cap when a drop lands (spawnDrops → enforceCap): above it the oldest Commons turn to Ash.
    // Before this test only the constant was asserted; removing the session's groundCap spread went unnoticed.
    const c = cProfile();
    const s0 = new ExpeditionSession(opts(c.profile, { presentation: 'floor' }));
    s0.start(fakeHost());
    const layout = s0.layout;
    s0.end('abandoned');
    const common = sampleItems().find((i) => i.rarity === 'common' && !i.flags.junk && !i.veiled)!;
    const rooms = [layout.rooms.find((r) => r.id === layout.entry)!, layout.rooms.find((r) => r.id !== layout.entry && r.role !== 'secret')!];
    // 2 rooms × 15 (RunDoc caps: ≤ 16 per room, ≤ 40 per floor), well inside each room, in the FLOOR frame.
    const ground: RunDoc['ground'] = [];
    for (const [k, r] of rooms.entries()) {
      for (let i = 0; i < 15; i++) ground.push({ item: { ...common, uid: `cap-${k}-${i}` }, x: 1 + 16 * r.cell.cx + 3 + (i % 5) * 2, y: 1 + 16 * r.cell.cy + 4 + Math.floor(i / 5) * 2, roomId: r.id });
    }
    c.ops.checkpoint({ ...(c.doc() as RunDoc), ground }, 'menu');
    const settings = { ...DEFAULT_SETTINGS, lootGather: false, autoPickup: false };
    const live = (w: World): number => lootView(w)!.ground.filter((g) => g.state !== 'taken').length;
    const drop = (w: World, key: string): void => {
      const hero = w.player()!;
      dropFrom(w, { kind: 'secret', key, pos: { x: hero.pos.x, y: hero.pos.y }, roomId: dungeonHud(w)!.roomId });
    };
    const f = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' }, presentation: 'floor', settings }));
    f.start(fakeHost());
    expect(mapDungeonInfo(f.world.map)?.presentation).toBe('floor');
    expect(live(f.world)).toBe(30);
    drop(f.world, 'qa-q26:floor');
    stepWorld(f.world, emptyIntent(), SIM_DT);
    expect(live(f.world)).toBe(32);
    expect(lootStats(f.world)!.converted).toBe(0);
    for (const g of ground) expect(lootView(f.world)!.ground.some((x) => x.item.uid === g.item.uid)).toBe(true);
    f.end('abandoned');
    // The same saved ground as chambers (R19): the entry's 15 Commons, then drops past GROUND_CAP convert the oldest.
    c.ops.checkpoint({ ...(c.doc() as RunDoc), ground }, 'menu');
    const ch = new ExpeditionSession(opts(c.profile, { start: { kind: 'continue' }, presentation: 'chamber', settings }));
    ch.start(fakeHost());
    expect(live(ch.world)).toBe(15);
    for (let k = 0; k < 6; k++) drop(ch.world, `qa-q26:chamber:${k}`);
    expect(live(ch.world)).toBe(GROUND_CAP);
    expect(lootStats(ch.world)!.converted).toBe(15 + 12 - GROUND_CAP);
  });

  it('the trapdoor runs inside a 0.3 s fade and B\'s director takes it in place: the same floor world, the hero in the reliquary', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile, { presentation: 'floor', debug: { revealSecret: true } }));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    const world = s.world;
    const sec = s.layout.secret;
    setExit(world, { kind: 'trapdoor', to: sec.roomId });
    c.calls.length = 0;
    frame(s, h);
    expect(h.fades.at(-1)).toEqual([true, IN_WORLD_FADE_MS / 2]);
    expect(h.suspends.at(-1)).toBe('transition');
    until(s, h, () => s.state === 'fadeIn');
    // takeInWorldExit: no rebuild, no launch; the hero moved to the reliquary's arrival (floor frame = this map's frame).
    expect(s.world).toBe(world);
    expect(h.launches).toHaveLength(1);
    expect(s.transitions).toBe(0);
    const o = mapDungeonInfo(world.map)!.origin;
    expect([world.player()!.pos.x, world.player()!.pos.y]).toEqual([sec.arrival.x - o.x, sec.arrival.y - o.y]);
    expect(dungeonHud(world)?.exit).toBeNull();
    expect(h.fades.at(-1)).toEqual([false, IN_WORLD_FADE_MS / 2]);
    expect(c.calls).toEqual(['checkpoint:transition']);
    expect(s.doc.current).toMatchObject({ roomId: sec.roomId, arrival: 'trapdoor', fromDoor: null });
    expect(c.doc()?.current).toMatchObject({ roomId: sec.roomId, arrival: 'trapdoor' });
    // Back in play, the reliquary's visit opens its own report row (the floor view's room change).
    until(s, h, () => s.state === 'play');
    expect(h.telemetry!.report().m2!.rooms.map((r) => r.roomId)).toEqual([s.layout.entry, sec.roomId]);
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

  it('regression (QA Q10): Settings → Loot changed mid-expedition holds in every later world (a door, the rise)', () => {
    // Before the fix buildWorld read `opts.settings` (the object captured at construction): the shell's applySettings
    // (UiManager.change builds a NEW Settings object per change) reached the current world only, and the next door
    // reverted the filter steppers, gather and walk-over.
    const c = cProfile();
    const settings = { ...DEFAULT_SETTINGS };
    const s = new ExpeditionSession(opts(c.profile, { settings }));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    const changed = { ...settings, lootHideCommonBelow: 12, lootHideMagicBelow: 6, lootGather: !settings.lootGather, autoPickup: !settings.autoPickup };
    s.applySettings(changed);
    const want = { filter: { commonBelow: 12, magicBelow: 6 }, gather: changed.lootGather, autoPickup: changed.autoPickup };
    const lootOpts = (w: World) => { const st = WORLDS.get(w)!; return { filter: { ...st.filter }, gather: st.gather, autoPickup: st.autoPickup }; };
    expect(lootOpts(s.world)).toEqual(want);
    const first = s.world;
    toSecondRoom(s, h);
    expect(s.world).not.toBe(first);
    expect(lootOpts(s.world)).toEqual(want);
    // The rise builds the floor entry's world too.
    kill(s);
    frame(s, h);
    expect(s.state).toBe('dying');
    h.clock += RISE_DELAY_MS;
    until(s, h, () => s.transitions === 2 && s.state === 'play');
    expect(lootOpts(s.world)).toEqual(want);
    expect(settings).toEqual(DEFAULT_SETTINGS);   // the start's object is never mutated
  });

  it('a fixed ?dungeonSeed reproduces the floor: two expeditions on one seed get the same layout and entry checkpoint', () => {
    const v = dungeonVersions();
    const a = new ExpeditionSession(opts(cProfile().profile, { runSeed: 7 }));
    const b = new ExpeditionSession(opts(cProfile().profile, { runSeed: 7 }));
    expect(b.layout.hash).toBe(a.layout.hash);
    expect(b.layout).toEqual(a.layout);
    expect(a.layout).toEqual(generateFloor(7, 1, 1));
    for (const s of [a, b]) {
      expect(s.doc).toMatchObject({ runSeed: 7, descent: 1, floor: 1, genVersion: v.genVersion, contentHash: v.contentHash, encounterVersion: v.encounterVersion });
      expect(s.doc.current).toMatchObject({ roomId: s.layout.entry, arrival: 'entry', visit: 1 });
    }
  });
});

describe('ExpeditionSession: report v3 Layouts (SPEC §6.5 step 10 "logged in the report", §6.6; QA Q32)', () => {
  it('logs every floor it generates: layout hash, fallback no, attempts and ms, printed on the **Layouts** line', () => {
    const c = cProfile();
    const s = new ExpeditionSession(opts(c.profile));
    const h = fakeHost();
    s.start(h);
    frame(s, h);
    setExit(s.world, { kind: 'stairs' });
    frame(s, h);
    s.stairsDescend();
    until(s, h, () => s.state === 'play' && s.transitions === 1);
    const x = h.telemetry!.report().m2!.expedition!;
    expect(x.layouts).toHaveLength(2);
    expect(x.layouts!.map((l) => [l.floor, l.hash, l.fallback])).toEqual([[1, generateFloor(7, 1, 1).hash, false], [2, generateFloor(7, 1, 2).hash, false]]);
    for (const l of x.layouts!) {
      expect(l.attempts).toBeGreaterThanOrEqual(1);
      expect(l.genMs).not.toBeNull();
      expect(l.genMs!).toBeGreaterThanOrEqual(0);
    }
    const text = formatReport(h.telemetry!.report());
    expect(text).toContain(`**Layouts** floor 1 ${x.layouts![0].hash} · fallback no (`);
    expect(text).toContain(` · floor 2 ${x.layouts![1].hash} · fallback no (`);
    expect(text).not.toContain('authored fallback');
  });

  it('a generator fallback (every attempt fails validation) is flagged: hash fallback-f1, fallback YES, 1 + retries attempts', () => {
    dungeonVersions();   // the content hash is cached before the recipe is bent (it must stay this build's)
    const main = { ...OSSUARY_RECIPE.mainPath };
    // A main path longer than the 5 × 4 grid holds: every attempt fails, as a template or recipe regression would.
    Object.assign(OSSUARY_RECIPE.mainPath, { min: 30, max: 30, attempts: 1 });
    let s: ExpeditionSession;
    try {
      s = new ExpeditionSession(opts(cProfile().profile));
    } finally {
      Object.assign(OSSUARY_RECIPE.mainPath, main);
    }
    expect(s.layout.hash).toBe('fallback-f1');
    const h = fakeHost();
    s.start(h);
    const x = h.telemetry!.report().m2!.expedition!;
    expect(x.layouts).toEqual([expect.objectContaining({ floor: 1, hash: 'fallback-f1', fallback: true, attempts: OSSUARY_RECIPE.retries + 1 })]);
    const text = formatReport(h.telemetry!.report());
    expect(text).toContain(`**Layouts** floor 1 fallback-f1 · fallback YES (authored floor) (${OSSUARY_RECIPE.retries + 1} attempts, `);
    expect(text).toContain('**1 authored fallback floor**');
    // The recipe is restored: the floor generates normally again.
    expect(generateFloor(7, 1, 1).hash).not.toMatch(/^fallback/);
  });
});

/** Frozen SaveStore payload produced with the real generator, loot and session checkpoint pipeline. */
describe('Inc 3 save chain: a returning hero inside the phase-two Vigil arena', () => {
  const file = path.join(REPO_ROOT, 'tests/fixtures/saves/inc3/profile-vigil.json');

  function leaveThroughGate(session: ExpeditionSession, host: Host) {
    const gate = interactables(session.world).find(v => v.kind === 'gate' && v.state === 'open')!;
    Object.assign(session.world.player()!.pos, gate.pos);
    frame(session, host);
    if (session.state === 'stairs') session.leaveIt('leave');
    until(session, host, () => session.state === 'over');
  }

  it.runIf(!!env.HC_SAVES_OUT_INC3)('writes an Inc 3 fixture candidate', () => {
    const storage = new MemoryStorage();
    const profile = createProfileService({ storage, now: () => 1_795_738_400_000, clock: () => 0, seed: () => 20261202 });
    profile.load();
    profile.attachWorld({ ledger: () => null, hero: () => ({ level: 10, xp: 20 }) });
    profile.addPlaySec(7200); // The played-time Legendary anchor is eligible.
    profile.attachWorld(null);
    const first = new ExpeditionSession(opts(profile, { vigilEnabled: true, namedEnabled: true, debug: { bossPhase: 2 } }));
    const h = fakeHost();
    first.start(h);
    until(first, h, () => vigilView(first.world)?.stage === 'fighting');
    killEntity(first.world, first.world.get(vigilView(first.world)!.bossId)!, first.world.player()!, null);
    until(first, h, () => first.doc.rooms.cleared.includes(first.layout.boss!));
    const loot = WORLDS.get(first.world)!;
    for (const drop of [...loot.view.ground]) takeItem(loot, first.world.player()!, drop, 'tap');
    const relic = profile.view().bag.find(it => it?.namedId);
    expect(relic?.namedId).toBe('penitents_coil');
    expect(profile.actions.equip(relic!.uid).ok).toBe(true);
    leaveThroughGate(first, h);

    const second = new ExpeditionSession(opts(profile, {
      start: { kind: 'new', descent: 2 }, vigilEnabled: true, namedEnabled: true, debug: { bossPhase: 1 },
    }));
    const h2 = fakeHost();
    second.start(h2);
    until(second, h2, () => vigilView(second.world)?.stage === 'fighting');
    const hero = second.world.player()!;
    const boss = second.world.get(vigilView(second.world)!.bossId)!;
    dealDamage(second.world, boss, hero, { base: { physical: 20 }, tags: ['melee'], canCrit: false, stagger: 0, knockback: 0 });
    boss.health!.hp = boss.health!.max / 2;
    until(second, h2, () => second.doc.current.bossPhase === 2);
    expect(second.doc.current.phaseCarry!.powerCooldowns[powerKey(relic!.uid, 'penance')]).toBeGreaterThan(0);
    hero.health!.hp = 3; // The latest live carry differs from the phase-start carry restored by Continue.
    second.onHidden();
    const heroId = profile.view().heroId;
    const slots: Record<string, string> = {};
    for (const prefix of ['hc.account', 'hc.hero.' + heroId, 'hc.run.' + heroId]) {
      for (const side of ['a', 'b']) {
        const key = prefix + '.' + side;
        const record = storage.getItem(key);
        if (record !== null) slots[key] = record;
      }
    }
    const out = {
      key: 'inc3-profile-vigil', producedBy: 'tests/app-expedition.test.ts (M2 Inc 3, GEN_VERSION 2)',
      note: 'Production SaveStore slots after one victory and the next expedition’s phase-two checkpoint. The boss fights were staged headless.',
      heroId, versions: dungeonVersions(), slots,
      values: { account: createAccountStore({ storage }).load(), hero: createHeroStore(heroId, { storage }).load(), run: createRunStore(heroId, { storage }).load() },
    };
    fs.writeFileSync(env.HC_SAVES_OUT_INC3!, JSON.stringify(out, null, 2) + '\n');
  });

  it('restores the relic, journal, phase and its cooldown, then closes the run after victory', () => {
    const frozen = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      heroId: string; slots: Record<string, string>; values: { account: unknown; hero: unknown; run: RunDoc };
    };
    const storage = new MemoryStorage();
    for (const [key, value] of Object.entries(frozen.slots)) storage.setItem(key, value);
    const heroStore = createHeroStore(frozen.heroId, { storage });
    const accountStore = createAccountStore({ storage });
    const runStore = createRunStore(frozen.heroId, { storage });
    expect(heroStore.load()).toEqual(frozen.values.hero);
    expect(accountStore.load()).toEqual(frozen.values.account);
    expect(runStore.load()).toEqual(frozen.values.run);
    const profile = realProfile(storage);
    const gear = profile.view().equipped.ring1!;
    expect(gear.namedId).toBe('penitents_coil');
    const sec = frozen.values.run.current.phaseCarry!.powerCooldowns[powerKey(gear.uid, 'penance')];
    expect(sec).toBeGreaterThan(0);
    expect(frozen.values.run.carry.lifeFrac).toBeLessThan(frozen.values.run.current.phaseCarry!.lifeFrac);
    for (const [key, value] of Object.entries(frozen.slots)) expect(storage.getItem(key)).toBe(value);
    const session = new ExpeditionSession(opts(profile, { start: { kind: 'continue' }, vigilEnabled: true, namedEnabled: true }));
    expect(session.startKind).toBe('exact');
    const hero = session.world.player()!;
    expect(installedPowers(session.world, hero)).toContain(gear.uid);
    expect(heroPowerClock(session.world, hero).export(session.world.time)[powerKey(gear.uid, 'penance')]).toBe(sec);
    expect(hero.health!.hp / hero.health!.max).toBeCloseTo(frozen.values.run.current.phaseCarry!.lifeFrac);
    const host = fakeHost();
    session.start(host);
    until(session, host, () => vigilView(session.world)?.stage === 'fighting');
    const boss = session.world.get(vigilView(session.world)!.bossId)!;
    expect(boss.health!.hp).toBeCloseTo(boss.health!.max / 2);
    killEntity(session.world, boss, hero, null);
    until(session, host, () => session.doc.rooms.cleared.includes(session.layout.boss!));
    leaveThroughGate(session, host);
    expect(realProfile(storage).view().expedition).toBeNull();
    expect(createRunStore(frozen.heroId, { storage }).load()).toBeNull();
    expect(createHeroStore(frozen.heroId, { storage }).load()).toMatchObject({
      equipped: { ring1: { uid: gear.uid } }, progress: { vigilKills: [1, 1] }, lastExpedition: { end: 'victory' },
    });
    expect(createAccountStore({ storage }).load()).toMatchObject({ wallet: { tears: 2 }, journal: { bosses: { vigil: { kills: 2 } }, named: { penitents_coil: 1 } } });
  });
});
