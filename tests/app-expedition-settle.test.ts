/**
 * ExpeditionSession × A's loot settle (SPEC §4.8, §4.10; A's recipe in sim/loot/runtime.ts `settleLoot`: items still
 * 'gathering' go to the sink, or back to 'ground' when the bag is full "so groundSnapshots keeps it"). Every world the
 * session leaves for good is settled BEFORE its ground is snapshotted: a chamber door, the floor view's rebuilt
 * trapdoor, the floor-3 gate, leaving to the title and Abandon. Never on a death (A). Stream F; the loot runtime's two
 * calls are wrapped (delegating to the real ones) to record their order.
 */
import { describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
vi.mock('../src/sim/loot/runtime', async (orig) => {
  const m = await orig<typeof import('../src/sim/loot/runtime')>();
  return {
    ...m,
    settleLoot: (w: Parameters<typeof m.settleLoot>[0]) => { calls.push('settleLoot'); return m.settleLoot(w); },
    groundSnapshots: (w: Parameters<typeof m.groundSnapshots>[0]) => { calls.push('groundSnapshots'); return m.groundSnapshots(w); },
  };
});

import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import type { ProfileService } from '../src/app/profile/types';
import { expeditionOps } from '../src/app/session/expeditionOps';
import { ExpeditionSession, RISE_DELAY_MS } from '../src/app/session/ExpeditionSession';
import type { SessionHost } from '../src/app/session/types';
import { MemoryStorage } from '../src/persist/storage';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';

function host() {
  const h = { clock: 0, suspended: false, results: 0 };
  const s: SessionHost = {
    launchWorld: () => 1,
    beginTelemetry: () => ({ m2: null, finished: false, observe: () => undefined, meta: { id: 'x' }, trackFades: () => undefined, fadeInEnded: () => undefined }) as never,
    closeTelemetry: () => undefined, telemetry: null, report: () => null, enterResults: () => undefined, quitToTitle: () => undefined,
    detach: () => undefined,
    ui: { showResults: () => { h.results++; }, showStairsSummary: () => undefined } as never,
    renderer: { bakeStats: () => ({ lastMs: 0, residentRtMB: 0, lastCached: true }) } as never,
    audio: { play: () => undefined } as never, stats: {} as never, features: { enabled: () => true }, profile: null,
    now: () => h.clock, fade: () => undefined, suspend: () => { h.suspended = true; }, unsuspend: () => { h.suspended = false; },
  };
  return { h, s };
}

function realProfile(): ProfileService {
  const p = createProfileService({ mode: 'normal', storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 9 });
  p.load();
  return p;
}

const opts = (profile: ProfileService, o: Partial<ConstructorParameters<typeof ExpeditionSession>[0]> = {}) => ({
  profile, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new' as const, descent: 1 }, presentation: 'chamber' as const,
  runSeed: 7, debugDrops: false, ops: expeditionOps(profile), ...o,
});

function frame(sess: ExpeditionSession, h: { clock: number; suspended: boolean }, ms = 16) {
  h.clock += ms;
  if (!h.suspended) stepWorld(sess.world, emptyIntent(), SIM_DT);
  return sess.afterFrame(h.clock, ms, sess.world.drainFx());
}

/** The settle / snapshot calls only. */
const order = (): string[] => calls.filter((c) => c === 'settleLoot' || c === 'groundSnapshots');

describe('settleLoot runs before groundSnapshots whenever a world is left for good', () => {
  it('a chamber door', () => {
    const { h, s } = host();
    const a = new ExpeditionSession(opts(realProfile()));
    a.start(s);
    const door = a.layout.rooms.find((r) => r.id === a.layout.entry)!.doors[0];
    a.world.director.dungeon!.exit = { kind: 'door', doorId: door.id, to: door.to };
    calls.length = 0;
    for (let i = 0; i < 40 && a.transitions === 0; i++) frame(a, h);
    expect(order().slice(0, 2)).toEqual(['settleLoot', 'groundSnapshots']);
  });

  it('regression: the floor view trapdoor rebuilt as a new floor world (before the fix: snapshot, then settle)', () => {
    const { h, s } = host();
    const b = new ExpeditionSession(opts(realProfile(), { presentation: 'floor', debug: { revealSecret: true } }));
    b.start(s);
    b.world.director.dungeon!.exit = { kind: 'trapdoor', to: b.layout.secret.roomId };
    calls.length = 0;
    for (let i = 0; i < 40 && b.transitions === 0; i++) frame(b, h);
    expect(b.transitions).toBe(1);
    expect(order()).toEqual(['settleLoot', 'groundSnapshots']);
  });

  it('regression: the floor-3 gate (before the fix it never settled: items mid-gather were dropped with the world)', () => {
    const { h, s } = host();
    const g = new ExpeditionSession(opts(realProfile(), { debug: { floor: 3 } }));
    g.start(s);
    frame(g, h);
    calls.length = 0;
    g.world.director.dungeon!.exit = { kind: 'runEnd', result: 'cleared' };
    frame(g, h);
    expect(g.state).toBe('ending');
    expect(order().slice(0, 2)).toEqual(['settleLoot', 'groundSnapshots']);
  });

  it('leaving to the title and Abandon settle before the fold', () => {
    const one = host();
    const e = new ExpeditionSession(opts(realProfile()));
    e.start(one.s);
    frame(e, one.h);
    calls.length = 0;
    e.end('abandoned');
    expect(order().slice(0, 2)).toEqual(['settleLoot', 'groundSnapshots']);

    const two = host();
    const a = new ExpeditionSession(opts(realProfile()));
    a.start(two.s);
    frame(a, two.h);
    calls.length = 0;
    expect(a.abandon()).toBe('abandoned');
    expect(order().slice(0, 2)).toEqual(['settleLoot', 'groundSnapshots']);
  });

  it('never on a death, nor when leaving during the fall (the death checkpoint is already written)', () => {
    const { h, s } = host();
    const d = new ExpeditionSession(opts(realProfile()));
    d.start(s);
    frame(d, h);
    calls.length = 0;
    d.world.player()!.health!.hp = 0;
    d.world.director.phase = 'defeat';
    frame(d, h);
    h.clock += RISE_DELAY_MS;
    for (let i = 0; i < 40 && d.transitions === 0; i++) frame(d, h);
    expect(d.transitions).toBe(1);
    expect(calls).not.toContain('settleLoot');
    const { h: h2, s: s2 } = host();
    const f = new ExpeditionSession(opts(realProfile()));
    f.start(s2);
    f.world.player()!.health!.hp = 0;
    f.world.director.phase = 'defeat';
    frame(f, h2);
    calls.length = 0;
    f.end('abandoned');
    expect(calls).toEqual([]);
  });
});
