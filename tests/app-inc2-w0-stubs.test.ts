/**
 * Inc 2 W0 delta, stream F (M2_PLAN §3.4 row "ExpeditionSession skeleton"; SPEC §2.5). OWNER: stream F.
 *
 * The W0 skeleton pins were replaced by the real session (tests/app-expedition.test.ts: transitions, stairs, Rest /
 * Continue, death, the gate, the floor view; tests/app-transition.test.ts: the transition clock). What stays pinned here
 * is the W0 compatibility promise: the Inc 2 SessionHost members (`fade`, `fadeBlack`, `suspend`, `unsuspend`,
 * `enterChapel`) are OPTIONAL, so a host without them (an older fake, the lab's) still runs an expedition — a chamber
 * transition then swaps without a fade and the session never calls a missing member.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import { ExpeditionSession } from '../src/app/session/ExpeditionSession';
import type { LaunchOpts, SessionHost } from '../src/app/session/types';
import { MemoryStorage } from '../src/persist/storage';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';

function bareHost() {
  const launched: LaunchOpts[] = [];
  let clock = 0;
  const host: SessionHost = {
    launchWorld: (_w, o) => { launched.push(o); return 1; },
    beginTelemetry: () => ({ m2: null, finished: false, observe: () => undefined, meta: { id: 'x' }, trackFades: () => undefined, fadeInEnded: () => undefined }) as never,
    closeTelemetry: () => undefined,
    telemetry: null,
    report: () => null,
    enterResults: () => undefined,
    quitToTitle: () => undefined,
    detach: () => undefined,
    ui: {} as never, renderer: { bakeStats: () => ({ lastMs: 0, residentRtMB: 0, lastCached: true }) } as never, audio: {} as never, stats: {} as never,
    features: { enabled: () => false },
    profile: null,
    now: () => clock,
  };
  return { host, launched, tick: (ms: number) => (clock += ms) };
}

describe('Inc 2 SessionHost members stay optional (F)', () => {
  it('an expedition runs a chamber transition on a host without fade / suspend / enterChapel', () => {
    const profile = createProfileService({ mode: 'normal', storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 5 });
    profile.load();
    const s = new ExpeditionSession({ profile, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new', descent: 1 }, presentation: 'chamber', runSeed: 3, debugDrops: false });
    const h = bareHost();
    s.start(h.host);
    const door = s.layout.rooms.find((r) => r.id === s.layout.entry)!.doors[0];
    s.world.director.dungeon!.exit = { kind: 'door', doorId: door.id, to: door.to };
    for (let i = 0; i < 40 && s.transitions === 0; i++) s.afterFrame(h.tick(16), 16, []);
    expect(h.launched.map((o) => o.clock)).toEqual(['reset', 'transition']);
    expect(mapDungeonInfo(s.world.map)?.roomId).toBe(door.to);
  });
});
