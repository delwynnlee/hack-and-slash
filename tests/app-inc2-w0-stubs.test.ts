/**
 * Inc 2 W0 delta, stream F (M2_PLAN §3.4 row "ExpeditionSession skeleton"; SPEC §2.5, §2.9 W0 stub rules; Inc 1
 * precedent 4a34088). Seeded by the lead; OWNER: stream F. Pins the documented W0 defaults F replaces — when you replace
 * one, edit only this file:
 *  - `ExpeditionSession` SKELETON: builds the entry world of the requested Descent from the W0 generator stub (chamber,
 *    or the floor world for presentation 'floor'), the hero from `profile.heroSpec(null)`, `startDungeonRoom` (arrival
 *    'entry', run 0); never touches the profile beyond `heroSpec` (no beginRun, no writes, no loot); `start` launches the
 *    world ('reset') and an 'expedition' recorder; afterFrame continues; pause → the menu; summary / floorMap null; the
 *    CourtyardSession shell hooks at empty defaults; `end` closes the recorder once;
 *  - not reachable: Game.ts never constructs it until F wires `onDescend` / `onContinueExpedition` behind `ossuary`;
 *  - the Inc 2 SessionHost members are OPTIONAL (this fake host has none of them and still type-checks).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import type { ProfileService } from '../src/app/profile/types';
import { ExpeditionSession } from '../src/app/session/ExpeditionSession';
import type { GameSession, LaunchOpts, SessionHost, TelemetryEnd, TelemetryMeta } from '../src/app/session/types';
import { dungeonHud, interactables } from '../src/sim/dungeon/director';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { starterWeapon } from '../src/sim/items/roll';
import { fs, path, REPO_ROOT } from './helpers/node';

function fakeProfile(): { profile: ProfileService; calls: string[] } {
  const calls: string[] = [];
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === 'heroSpec') return () => { calls.push('heroSpec'); return { heroId: 'h-exp', level: 3, xp: 0, equipped: { weapon: starterWeapon('h-exp:w') }, carry: null }; };
      return () => { calls.push(String(prop)); throw new Error(`W0 skeleton must not call profile.${String(prop)}`); };
    },
  };
  return { profile: new Proxy({}, handler) as ProfileService, calls };
}

function fakeHost() {
  const launched: { opts: LaunchOpts }[] = [];
  const metas: TelemetryMeta[] = [];
  const closed: TelemetryEnd[] = [];
  const detached: GameSession[] = [];
  const host: SessionHost = {
    launchWorld: (_w, opts) => { launched.push({ opts }); return 5; },
    beginTelemetry: (m) => { metas.push(m); return {} as never; },
    closeTelemetry: (s) => { closed.push(s); },
    telemetry: null,
    report: () => null,
    enterResults: () => undefined,
    quitToTitle: () => undefined,
    detach: (s) => { detached.push(s); },
    ui: {} as never, renderer: {} as never, audio: {} as never, stats: {} as never,
    features: { enabled: () => false },
    profile: null,
    now: () => 0,
  };
  return { host, launched, metas, closed, detached };
}

const opts = (o: Partial<ConstructorParameters<typeof ExpeditionSession>[0]> = {}) => ({
  profile: fakeProfile().profile, settings: { ...DEFAULT_SETTINGS }, start: { kind: 'new' as const, descent: 2 },
  presentation: 'chamber' as const, debugDrops: false, ...o,
});

describe('ExpeditionSession W0 skeleton (F)', () => {
  it('builds the entry chamber of the Descent from the generator stub; only heroSpec is read from the profile', () => {
    const { profile, calls } = fakeProfile();
    const s = new ExpeditionSession(opts({ profile, runSeed: 11 }));
    expect(s.kind).toBe('expedition');
    expect([s.descent, s.runSeed, s.layout.floor, s.layout.descent, s.layout.areaLevel]).toEqual([2, 11, 1, 2, 5]);
    expect(mapDungeonInfo(s.world.map)).toMatchObject({ presentation: 'chamber', roomId: s.layout.entry });
    expect(dungeonHud(s.world)).toMatchObject({ areaId: 'ossuary', descent: 2, floor: 1, roomId: s.layout.entry, roomRole: 'entry' });
    expect(s.world.player()?.player?.level).toBe(3);
    expect(calls).toEqual(['heroSpec']);
    expect(new ExpeditionSession(opts({ start: { kind: 'continue' } })).descent).toBe(1);
    expect(new ExpeditionSession(opts({ debug: { floor: 3 } })).layout.floor).toBe(3);
  });

  it('presentation "floor" builds the whole floor world (every room\'s interactables)', () => {
    const s = new ExpeditionSession(opts({ presentation: 'floor' }));
    expect(mapDungeonInfo(s.world.map)?.presentation).toBe('floor');
    expect(new Set(interactables(s.world).map((v) => v.roomId)).size).toBeGreaterThan(5);
  });

  it('start launches the world (reset) and an expedition recorder; the W0 hooks; end closes once', () => {
    const s = new ExpeditionSession(opts({ debugDrops: true }));
    const h = fakeHost();
    s.start(h.host);
    expect(h.launched).toEqual([{ opts: { clock: 'reset', reason: 'expedition' } }]);
    expect(h.metas).toEqual([{ kind: 'expedition', tier: 'hollow', seed: 0, debugDrops: true }]);
    expect(s.afterFrame(16, 16, [])).toBe('continue');
    expect(s.pause('menu')).toBe('menu');
    expect(s.summary()).toBeNull();
    expect(s.floorMap()).toBeNull();
    expect(s.bagView()).toEqual({ badge: 0, rarity: null, full: false });
    expect(s.tapThroughAllowed()).toBe(false);
    expect(s.report).toBeNull();
    const before = JSON.stringify(dungeonHud(s.world));
    s.resume(); s.onHidden(); s.inventoryChanged(true); s.refreshLoadout(); s.applySettings(DEFAULT_SETTINGS);
    expect(JSON.stringify(dungeonHud(s.world))).toBe(before);
    s.end('rest');
    s.end('abandoned');
    expect(h.closed).toEqual(['abandoned']);
    expect(h.detached).toEqual([s]);
  });

  it('is not reachable yet: Game.ts never constructs it (F wires onDescend / onContinueExpedition behind `ossuary`)', () => {
    const game = fs.readFileSync(path.join(REPO_ROOT, 'src/app/Game.ts'), 'utf8');
    expect(game.includes('ExpeditionSession')).toBe(false);
  });
});
