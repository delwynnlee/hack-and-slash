/**
 * ExpeditionSession × A's loot settle (SPEC §4.8, §4.10; A's recipe in sim/loot/runtime.ts `settleLoot`: items still
 * 'gathering' go to the sink, or back to 'ground' when the bag is full "so groundSnapshots keeps it"; `groundSnapshots`
 * keeps state 'ground' only, so an item snapshotted mid-gather is in neither the bag nor the saved ground). Every world
 * the session leaves for good is settled BEFORE its ground is snapshotted: a chamber door, the floor-3 gate, leaving to
 * the title, Abandon, and the floor view's rebuild of an in-world exit the director refuses — each with `{ leaving: true }`
 * (every currency pile banked, a fight's included: QA Q11). A death banks the currency piles only (`currencyOnly`,
 * before the detach; nothing is picked up), and nothing is settled when the floor view's trapdoor is taken in place (the
 * world is not left). Stream F, Inc 2 integration: real worlds from B's generator / director, A's real loot runtime and
 * C's real ProfileService.
 *
 * Two kinds of checks: the ORDER (the loot runtime's two calls are wrapped, delegating to the real ones, and logged
 * with the world they ran on) and the OUTCOME with A's real gather — a full bag and an item mid-gather when the world is
 * left (and at pagehide): the item survives in the bag or on the saved ground, never in neither. The director is
 * wrapped too (delegating) so a test can make `takeInWorldExit` refuse and exercise the session's rebuild fallback.
 */
import { describe, expect, it, vi } from 'vitest';

const calls: { fn: 'settleLoot' | 'groundSnapshots'; w: object; o?: object }[] = [];
const ctl = vi.hoisted(() => ({ refuseInWorld: false }));
vi.mock('../src/sim/loot/runtime', async (orig) => {
  const m = await orig<typeof import('../src/sim/loot/runtime')>();
  return {
    ...m,
    settleLoot: (w: Parameters<typeof m.settleLoot>[0], o?: Parameters<typeof m.settleLoot>[1]) => {
      calls.push({ fn: 'settleLoot', w, ...(o ? { o } : {}) });
      return m.settleLoot(w, o);
    },
    groundSnapshots: (w: Parameters<typeof m.groundSnapshots>[0]) => { calls.push({ fn: 'groundSnapshots', w }); return m.groundSnapshots(w); },
  };
});
vi.mock('../src/sim/dungeon/director', async (orig) => {
  const m = await orig<typeof import('../src/sim/dungeon/director')>();
  return { ...m, takeInWorldExit: (w: Parameters<typeof m.takeInWorldExit>[0]) => (ctl.refuseInWorld ? false : m.takeInWorldExit(w)) };
});

import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import type { ProfileService } from '../src/app/profile/types';
import { ExpeditionSession, IN_WORLD_FADE_MS, RISE_DELAY_MS } from '../src/app/session/ExpeditionSession';
import type { SessionHost } from '../src/app/session/types';
import type { RunDoc } from '../src/meta/types';
import { createHeroStore } from '../src/persist/hero';
import { createRunStore } from '../src/persist/run';
import { MemoryStorage } from '../src/persist/storage';
import { killEntity } from '../src/sim/combat';
import { sealsDoors } from '../src/sim/dungeon/encounters';
import { generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import type { ItemInstance } from '../src/sim/items/types';
import { dropFrom, lootView } from '../src/sim/loot/runtime';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type DungeonExit } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { sampleItems } from './fixtures/items/sample';

function host() {
  const h = { clock: 0, suspended: false, results: 0, launches: 0, fades: [] as [boolean, number][] };
  const s: SessionHost = {
    launchWorld: () => { h.launches++; return 1; },
    beginTelemetry: () => ({ m2: null, finished: false, observe: () => undefined, meta: { id: 'x' }, trackFades: () => undefined, fadeInEnded: () => undefined }) as never,
    closeTelemetry: () => undefined, telemetry: null, report: () => null, enterResults: () => undefined, quitToTitle: () => undefined,
    detach: () => undefined,
    ui: { showResults: () => { h.results++; }, showStairsSummary: () => undefined } as never,
    renderer: { bakeStats: () => ({ lastMs: 0, residentRtMB: 0, lastCached: true }) } as never,
    audio: { play: () => undefined } as never, stats: {} as never, features: { enabled: () => true }, profile: null,
    now: () => h.clock, fade: (black, ms) => { h.fades.push([black, ms]); }, suspend: () => { h.suspended = true; }, unsuspend: () => { h.suspended = false; },
  };
  return { h, s };
}

function realProfile(storage = new MemoryStorage()): ProfileService {
  const p = createProfileService({ mode: 'normal', storage, now: () => 0, clock: () => 0, seed: () => 9 });
  p.load();
  return p;
}

const opts = (profile: ProfileService, o: Partial<ConstructorParameters<typeof ExpeditionSession>[0]> = {}) => ({
  profile, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new' as const, descent: 1 }, presentation: 'chamber' as const,
  runSeed: 7, debugDrops: false, ...o,
});

function frame(sess: ExpeditionSession, h: { clock: number; suspended: boolean }, ms = 16) {
  h.clock += ms;
  if (!h.suspended) stepWorld(sess.world, emptyIntent(), SIM_DT);
  return sess.afterFrame(h.clock, ms, sess.world.drainFx());
}

/** The settle / snapshot calls made on world `w`, in order. */
const on = (w: object): string[] => calls.filter((c) => c.w === w).map((c) => c.fn);
/** The options of every settle made on world `w` (QA Q11: a world left for good is settled `{ leaving: true }`). */
const settles = (w: object): (object | undefined)[] => calls.filter((c) => c.w === w && c.fn === 'settleLoot').map((c) => c.o);

function exitTo(w: World, exit: DungeonExit): void { w.director.dungeon!.exit = exit; }

describe('order: settleLoot runs before the groundSnapshots of every world left for good', () => {
  it('a chamber door (the entry\'s first-visit clear folds a live snapshot earlier: R12, not a leave)', () => {
    const { h, s } = host();
    const a = new ExpeditionSession(opts(realProfile()));
    a.start(s);
    const old = a.world;
    const door = a.layout.rooms.find((r) => r.id === a.layout.entry)!.doors[0];
    exitTo(old, { kind: 'door', doorId: door.id, to: door.to });
    calls.length = 0;
    for (let i = 0; i < 40 && a.transitions === 0; i++) frame(a, h);
    expect(a.transitions).toBe(1);
    const seq = on(old);
    // The swap at the black: the last calls on the world left are settle, then its snapshot (nothing after).
    expect(seq.slice(-2)).toEqual(['settleLoot', 'groundSnapshots']);
    expect(seq.filter((x) => x === 'settleLoot')).toHaveLength(1);
    expect(settles(old)).toEqual([{ leaving: true }]);
  });

  it('the floor view\'s trapdoor taken in place (B: takeInWorldExit): the world is not left, so nothing is settled', () => {
    const { h, s } = host();
    const b = new ExpeditionSession(opts(realProfile(), { presentation: 'floor', debug: { revealSecret: true } }));
    b.start(s);
    frame(b, h);
    const world = b.world;
    exitTo(world, { kind: 'trapdoor', to: b.layout.secret.roomId });
    calls.length = 0;
    frame(b, h);
    expect(b.state).toBe('fadeOut');
    for (let i = 0; i < 40 && b.state !== 'play'; i++) frame(b, h);
    for (let i = 0; i < 3; i++) frame(b, h);
    expect(b.world).toBe(world);
    expect(b.doc.current).toMatchObject({ roomId: b.layout.secret.roomId, arrival: 'trapdoor' });
    expect(calls.some((c) => c.fn === 'settleLoot')).toBe(false);
  });

  it('regression: an in-world exit the director refuses is rebuilt as a new floor world — settled, then snapshotted', () => {
    // Before the fix the rebuild snapshotted the floor first, then settled it: an item mid-gather was dropped.
    ctl.refuseInWorld = true;
    try {
      const { h, s } = host();
      const b = new ExpeditionSession(opts(realProfile(), { presentation: 'floor', debug: { revealSecret: true } }));
      b.start(s);
      frame(b, h);
      const old = b.world;
      exitTo(old, { kind: 'trapdoor', to: b.layout.secret.roomId });
      calls.length = 0;
      frame(b, h);
      expect(h.fades.at(-1)).toEqual([true, IN_WORLD_FADE_MS / 2]);
      for (let i = 0; i < 40 && b.transitions === 0; i++) frame(b, h);
      expect(b.transitions).toBe(1);
      expect(b.world).not.toBe(old);
      expect(h.fades.at(-1)).toEqual([false, IN_WORLD_FADE_MS / 2]);
      expect(mapDungeonInfo(b.world.map)?.presentation).toBe('floor');
      expect(b.doc.current).toMatchObject({ roomId: b.layout.secret.roomId, arrival: 'trapdoor' });
      expect(on(old).slice(-2)).toEqual(['settleLoot', 'groundSnapshots']);
      expect(settles(old)).toEqual([{ leaving: true }]);
    } finally {
      ctl.refuseInWorld = false;
    }
  });

  it('regression: the floor-3 gate (before the fix it never settled: items mid-gather were dropped with the world)', () => {
    const { h, s } = host();
    const g = new ExpeditionSession(opts(realProfile(), { debug: { floor: 3 } }));
    g.start(s);
    frame(g, h);
    const w = g.world;
    calls.length = 0;
    exitTo(w, { kind: 'runEnd', result: 'cleared' });
    frame(g, h);
    expect(g.state).toBe('ending');
    expect(on(w).slice(0, 2)).toEqual(['settleLoot', 'groundSnapshots']);
    // Settle the gather to inspect the leave-behind list, then bank all currency once the exit is confirmed.
    expect(settles(w)).toEqual([undefined, { leaving: true }]);
  });

  it('leaving to the title and Abandon settle before the fold', () => {
    const one = host();
    const e = new ExpeditionSession(opts(realProfile()));
    e.start(one.s);
    frame(e, one.h);
    calls.length = 0;
    e.end('abandoned');
    expect(on(e.world).slice(0, 2)).toEqual(['settleLoot', 'groundSnapshots']);
    expect(settles(e.world)).toEqual([{ leaving: true }]);

    const two = host();
    const a = new ExpeditionSession(opts(realProfile()));
    a.start(two.s);
    frame(a, two.h);
    calls.length = 0;
    expect(a.abandon()).toBe('abandoned');
    expect(on(a.world).slice(0, 2)).toEqual(['settleLoot', 'groundSnapshots']);
    expect(settles(a.world)).toEqual([{ leaving: true }]);
  });

  it('a death banks the currency only (nothing picked up); nothing more at the rise or when leaving during the fall', () => {
    // The hero dies through the sim: B's director enters 'defeat' on the next step (R7).
    const { h, s } = host();
    const d = new ExpeditionSession(opts(realProfile()));
    d.start(s);
    frame(d, h);
    calls.length = 0;
    const dead = d.world;
    killEntity(d.world, d.world.player()!, null, null);
    frame(d, h);
    expect(d.state).toBe('dying');
    h.clock += RISE_DELAY_MS;
    for (let i = 0; i < 40 && d.transitions === 0; i++) frame(d, h);
    expect(d.transitions).toBe(1);
    expect(calls.filter((c) => c.fn === 'settleLoot').map((c) => [c.w, c.o])).toEqual([[dead, { leaving: true, currencyOnly: true }]]);
    // Killed in the very first frame (before the entry's first-visit clear could run): still a death, and ending the
    // expedition during the fall settles nothing more (the death's currency-only settle is the only one).
    const { h: h2, s: s2 } = host();
    const f = new ExpeditionSession(opts(realProfile()));
    f.start(s2);
    killEntity(f.world, f.world.player()!, null, null);
    frame(f, h2);
    expect(f.state).toBe('dying');
    calls.length = 0;
    f.end('abandoned');
    expect(calls).toEqual([]);
  });
});

// ───────────── outcome: an item caught mid-gather survives ─────────────

/** Two items on the saved ground of the floor's entry, ≥ 3 u from the hero (no walk-over); not veiled, not filtered. */
function groundPair(layout: ExpeditionSession['layout']): { a: ItemInstance; b: ItemInstance; ground: RunDoc['ground'] } {
  const room = layout.rooms.find((r) => r.id === layout.entry)!;
  const p = room.entryPoint ?? { x: 1 + 16 * room.cell.cx + 8, y: 1 + 16 * room.cell.cy + 8 };
  const items = sampleItems().filter((i) => !i.veiled && i.rarity !== 'common');
  const a: ItemInstance = { ...items[0], uid: 'mid-gather-a' };
  const b: ItemInstance = { ...items[1], uid: 'mid-gather-b' };
  return { a, b, ground: [{ item: a, x: p.x + 3, y: p.y, roomId: room.id }, { item: b, x: p.x - 3, y: p.y, roomId: room.id }] };
}

/**
 * An expedition resumed at the entry of `floor` with two items on its saved ground and `free` bag cells, played until A's
 * real gather (the entry's first-visit clear queues them; one item per 3 steps after the 1 s hold) has taken the first:
 * the second is then 'gathering' — in neither the bag nor a snapshot — for two steps. `raise(w)` sets the way out (or
 * nothing) before the frame whose STEP marks it 'gathering' (checked between that step and the session's afterFrame, so
 * the case is never vacuous); the session's afterFrame of that frame then sees the exit.
 */
function midGather(o: { free: number; floor?: 1 | 3 }, raise: (s: ExpeditionSession) => void) {
  const storage = new MemoryStorage();
  const profile = realProfile(storage);
  const first = host();
  const s0 = new ExpeditionSession(opts(profile, o.floor ? { debug: { floor: o.floor } } : {}));
  s0.start(first.s);
  s0.end('abandoned');
  const { a, b, ground } = groundPair(s0.layout);
  const saved = profile.expedition!()!;
  profile.checkpoint!({ ...saved, ground }, 'menu');
  const sink = profile.lootSink();
  for (let i = 0; sink.bagFree() > o.free; i++) expect(sink.tryTakeItem({ ...sampleItems()[2], uid: `fill-${i}` })).toBe(true);
  expect(sink.bagFree()).toBe(o.free);
  const hh = host();
  const s = new ExpeditionSession(opts(profile, { start: { kind: 'continue' } }));
  s.start(hh.s);
  const world = s.world;
  const state = (uid: string): string => lootView(world)?.ground.find((g) => g.item.uid === uid)?.state ?? 'gone';
  expect(state(a.uid)).toBe('ground');
  for (let i = 0; i < 200 && state(a.uid) !== 'gone'; i++) frame(s, hh.h);
  expect(state(a.uid)).toBe('gone');
  expect(state(b.uid)).toBe('ground');
  raise(s);
  hh.h.clock += 16;
  stepWorld(world, emptyIntent(), SIM_DT);
  expect(state(b.uid)).toBe('gathering');
  s.afterFrame(hh.h.clock, 16, world.drainFx());
  const bag = (): string[] => profile.view().bag.filter((x): x is ItemInstance => !!x).map((x) => x.uid);
  return { s, h: hh, world, a, b, profile, storage, bag };
}

describe('outcome: an item mid-gather when the world is left survives in the bag or on the saved ground', () => {
  it('a chamber door, bag full: back on the ground, in the RunDoc (floor frame), and on the ground again on return', () => {
    const m = midGather({ free: 1 }, (s) => {
      const door = s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0];
      exitTo(s.world, { kind: 'door', doorId: door.id, to: door.to });
    });
    expect(m.s.state).toBe('fadeOut');
    for (let i = 0; i < 40 && m.s.transitions === 0; i++) frame(m.s, m.h.h);
    expect(m.s.transitions).toBe(1);
    expect(m.bag()).toContain(m.a.uid);
    expect(m.bag()).not.toContain(m.b.uid);
    const g = m.s.doc.ground.find((x) => x.item.uid === m.b.uid);
    expect(g).toMatchObject({ roomId: m.s.layout.entry });
    expect(m.profile.expedition!()!.ground.some((x) => x.item.uid === m.b.uid)).toBe(true);
    // Back through the door: the entry's world restores it on the ground.
    for (let i = 0; i < 20 && m.s.state !== 'play'; i++) frame(m.s, m.h.h);
    const door = m.s.layout.rooms.find((r) => r.id === m.s.layout.entry)!.doors[0];
    exitTo(m.s.world, { kind: 'door', doorId: door.id, to: m.s.layout.entry });
    for (let i = 0; i < 40 && m.s.transitions === 1; i++) frame(m.s, m.h.h);
    expect(lootView(m.s.world)!.ground.some((x) => x.item.uid === m.b.uid)).toBe(true);
  });

  it('a chamber door with room in the bag: the gather completes into the bag at the swap', () => {
    const m = midGather({ free: 2 }, (s) => {
      const door = s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0];
      exitTo(s.world, { kind: 'door', doorId: door.id, to: door.to });
    });
    for (let i = 0; i < 40 && m.s.transitions === 0; i++) frame(m.s, m.h.h);
    expect(m.bag()).toEqual(expect.arrayContaining([m.a.uid, m.b.uid]));
    expect(m.s.doc.ground.some((x) => x.item.uid === m.b.uid)).toBe(false);
  });

  it('the floor-3 gate: into the bag with room; with the bag full it is left on the final checkpoint\'s ground (left behind)', () => {
    const roomy = midGather({ free: 2, floor: 3 }, (s) => { exitTo(s.world, { kind: 'runEnd', result: 'cleared' }); });
    expect(roomy.s.state).toBe('ending');
    expect(roomy.bag()).toContain(roomy.b.uid);
    const full = midGather({ free: 1, floor: 3 }, (s) => { exitTo(s.world, { kind: 'runEnd', result: 'cleared' }); });
    expect(full.s.state).toBe('ending');
    expect(full.bag()).not.toContain(full.b.uid);
    expect(full.s.doc.ground.some((x) => x.item.uid === full.b.uid)).toBe(true);
  });

  it('leaving to the title (resumable), bag full: on the saved ground; Abandon with room: in the bag', () => {
    const left = midGather({ free: 1 }, () => undefined);
    left.s.end('abandoned');
    expect(left.bag()).not.toContain(left.b.uid);
    const stored = createRunStore(left.profile.view().heroId, { storage: left.storage }).load();
    expect(stored?.ground.some((x) => x.item.uid === left.b.uid)).toBe(true);
    const gone = midGather({ free: 2 }, () => undefined);
    expect(gone.s.abandon()).toBe('abandoned');
    expect(gone.bag()).toContain(gone.b.uid);
  });

  it('regression: pagehide mid-gather — the flushed checkpoint (bag full) or the flushed hero (room) holds the item', () => {
    // Before the fix the hidden flush pulled the live checkpoint while the item was 'gathering': it was in neither the
    // stored hero nor the stored ground, and an app killed in the background lost it.
    const full = midGather({ free: 1 }, () => undefined);
    full.s.onHidden();
    const run = createRunStore(full.profile.view().heroId, { storage: full.storage }).load();
    expect(run?.ground.some((x) => x.item.uid === full.b.uid)).toBe(true);
    const roomy = midGather({ free: 2 }, () => undefined);
    roomy.s.onHidden();
    const hero = createHeroStore(roomy.profile.view().heroId, { storage: roomy.storage }).load();
    expect(hero?.bag.some((x) => x?.uid === roomy.b.uid)).toBe(true);
    // Resumed after the kill: the item is back (on the ground of the entry, or in the bag).
    const again = new ExpeditionSession(opts(realProfile(full.storage), { start: { kind: 'continue' } }));
    expect(lootView(again.world)!.ground.some((x) => x.item.uid === full.b.uid)).toBe(true);
  });
});

// ───────────── QA Q11: currency piles of a room still being fought are never lost ─────────────

/** Ash and Embers of the profile's wallet (visibleWallet: banked plus the hero's unbanked batches). */
const purse = (p: ProfileService): number => p.view().wallet.ash + p.view().wallet.embers;

/** The live piles of `w` (Ash + Embers). */
const piles = (w: World): number => (lootView(w)?.currency ?? []).reduce((a, c) => a + c.amount, 0);

/**
 * A real unsealed fight: the first floor (Descent I) whose main path goes entry → a TRANSIT room with an encounter
 * (B: its stragglers arrive at once and fight unsealed, so its doors stay open), entered through the entry's door. A
 * chest-row pile (always Ash) is rolled in it ≥ 8 u from the hero, out of the magnet's reach, while the director fights.
 */
function transitFight() {
  for (let runSeed = 1; runSeed < 400; runSeed++) {
    const l = generateFloor(runSeed, 1, 1);
    const t = l.rooms.find((r) => r.id === l.mainPath[1]);
    if (!t || t.role !== 'transit' || !t.encounter || sealsDoors(t.role, t.encounter)) continue;
    const storage = new MemoryStorage();
    const profile = realProfile(storage);
    const hh = host();
    const s = new ExpeditionSession(opts(profile, { runSeed }));
    s.start(hh.s);
    const there = l.rooms.find((r) => r.id === l.entry)!.doors.find((d) => d.to === t.id)!;
    exitTo(s.world, { kind: 'door', doorId: there.id, to: t.id });
    for (let i = 0; i < 60 && !(s.transitions === 1 && s.state === 'play'); i++) frame(s, hh.h);
    expect(s.transitions).toBe(1);
    const w = s.world;
    for (let i = 0; i < 30 && w.director.phase !== 'fighting'; i++) frame(s, hh.h);
    expect(w.director.phase).toBe('fighting');
    expect(w.director.dungeon?.sealed).toBe(false);
    const hero = w.player()!;
    dropFrom(w, { kind: 'chest', key: 'qa-q11:chest', pos: { x: hero.pos.x + 8, y: hero.pos.y }, roomId: t.id });
    expect(piles(w)).toBeGreaterThan(0);
    const back = t.doors.find((d) => d.to === l.entry)!;
    return { s, h: hh.h, w, profile, storage, transit: t.id, entry: l.entry, back, runSeed };
  }
  throw new Error('no Descent I floor-1 layout starts entry → unsealed transit');
}

describe('QA Q11: currency piles of a room still being fought reach the wallet whenever the world is left', () => {
  it('a transit room left through its open door mid-fight: the pile is banked at the swap (its kills stay checkpointed)', () => {
    const f = transitFight();
    const before = purse(f.profile);
    const pile = piles(f.w);
    const items = lootView(f.w)!.ground.filter((g) => g.state !== 'taken').map((g) => g.item.uid);
    calls.length = 0;
    exitTo(f.w, { kind: 'door', doorId: f.back.id, to: f.entry });
    frame(f.s, f.h);
    expect(f.w.director.phase).toBe('fighting');   // still mid-fight when the swap settles it
    for (let i = 0; i < 60 && f.s.transitions === 1; i++) frame(f.s, f.h);
    expect(f.s.transitions).toBe(2);
    expect(settles(f.w)).toEqual([{ leaving: true }]);
    expect(purse(f.profile) - before).toBe(pile);
    // The room is not cleared: its items are not gathered, they stay on its saved ground (floor frame) for a return.
    expect(f.s.doc.ground.filter((g) => g.roomId === f.transit).map((g) => g.item.uid).sort()).toEqual(items.sort());
  });

  it('the app hidden mid-fight banks the pile into the flushed hero (an iOS kill in the background loses nothing)', () => {
    const f = transitFight();
    const before = purse(f.profile);
    const pile = piles(f.w);
    f.s.onHidden();
    expect(piles(f.w)).toBe(0);
    expect(purse(f.profile) - before).toBe(pile);
    // The app is killed: a fresh service on the same storage holds the banked pile.
    expect(purse(realProfile(f.storage)) - before).toBe(pile);
  });

  it('a death banks the piles before the detach, picks nothing up, and an app kill during the fall keeps them', () => {
    const f = transitFight();
    const before = purse(f.profile);
    const bag = f.profile.view().bag.filter((x) => !!x).length;
    const pile = piles(f.w);
    const items = lootView(f.w)!.ground.filter((g) => g.state !== 'taken').map((g) => g.item.uid);
    expect(items.length).toBeGreaterThan(0);
    // Queue a gather of the room's items as a clear would: a death must still pick nothing up.
    f.w.events.emit('roomCleared', { roomId: f.transit });
    killEntity(f.w, f.w.player()!, null, null);
    frame(f.s, f.h);
    expect(f.s.state).toBe('dying');
    expect(purse(f.profile) - before).toBe(pile);
    expect(f.profile.view().bag.filter((x) => !!x).length).toBe(bag);
    // The room of death keeps its ground in the death checkpoint (SPEC §5.6).
    expect(f.s.doc.ground.filter((g) => g.roomId === f.transit).map((g) => g.item.uid).sort()).toEqual(items.sort());
    f.profile.flushNow('pagehide');
    expect(purse(realProfile(f.storage)) - before).toBe(pile);
  });

  it('the stairs (Descend) settle the floor\'s last world with leaving', () => {
    const { h, s } = host();
    const d = new ExpeditionSession(opts(realProfile()));
    d.start(s);
    frame(d, h);
    const w = d.world;
    calls.length = 0;
    exitTo(w, { kind: 'stairs' });
    frame(d, h);
    expect(d.state).toBe('stairs');
    expect(settles(w)).toEqual([undefined]);   // the summary: Go back returns to this world
    d.stairsDescend();
    expect(settles(w)).toEqual([undefined, { leaving: true }]);
  });
});
