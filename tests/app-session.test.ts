/**
 * Sessions (SPEC §2.5, §6.11, §8.4, §8.7; stream F). DOM-free: every session runs against a fake SessionHost and
 * real worlds.
 *
 *  - CourtyardSession on C's real ProfileService (in-memory storage): the run starts the ledger's next run,
 *    builds the hero from the profile and an arena world with the room director and the loot runtime; encounter
 *    clears are frame-spread safe points; a full bot run ends on the director's run end, gathers what is left,
 *    flushes the profile and shows the courtyard results (spoils, area, run id); a defeat ends the same way;
 *    played time reaches the profile; a mid-run equip re-applies the hero's loadout; the bag view follows the
 *    profile; the loot settings apply mid-run; `?forceDrop` drops the forced rarity on the first kill.
 *  - The soak extraction (W0, M1 behaviour): the bot plays every step, pause shows only the pill, loops swap
 *    with `clock: 'keep'`, and the planned time ends on the soak report.
 *  - Debug URL parameters (debugQuery.ts).
 */
import { describe, expect, it } from 'vitest';
import { debugFromQuery } from '../src/app/debugQuery';
import { GROUND_CONVERT_ASH } from '../src/content/loot/rules';
import { DEFAULT_SETTINGS, type Settings } from '../src/app/contracts';
import { createProfileService } from '../src/app/profile/ProfileService';
import { bagViewOf, bestFind, CourtyardSession } from '../src/app/session/CourtyardSession';
import { RESULTS_DELAY_MS } from '../src/app/session/LabSession';
import { RevealSession } from '../src/app/session/RevealSession';
import { SoakSession } from '../src/app/session/SoakSession';
import type { GameSession, LaunchOpts, SessionHost, TelemetryEnd, TelemetryMeta } from '../src/app/session/types';
import { RunTelemetry } from '../src/app/telemetry/RunTelemetry';
import { MemoryStorage } from '../src/persist/storage';
import { courtyardStage } from '../src/sim/dungeon/courtyard';
import { dungeonHud } from '../src/sim/dungeon/director';
import { installedPowers } from '../src/sim/items/powers';
import { lootStats, lootView } from '../src/sim/loot/runtime';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { applyStatus } from '../src/sim/status';
import { emptyIntent, type FxEvent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { courtyardEncounters } from '../src/ui/screens/ResultsScreen';
import type { RunSummary } from '../src/ui/types';
import { skilledBot, withRoomNav } from './balance/bots';
import { sampleNamedItem } from './fixtures/items/sampleNamed';

interface FakeHost extends SessionHost {
  launches: LaunchOpts[];
  results: RunSummary[];
  closed: TelemetryEnd[];
  soakPill: boolean[];
  soakEnded: number;
  detached: GameSession[];
  mode: string;
}

function fakeHost(profileOn: boolean, profile: ReturnType<typeof createProfileService> | null): FakeHost {
  let telemetry: RunTelemetry | null = null;
  let world: World | null = null;
  const h: FakeHost = {
    launches: [], results: [], closed: [], soakPill: [], soakEnded: 0, detached: [], mode: 'playing',
    launchWorld: (w: World, opts: LaunchOpts) => { world = w; h.launches.push(opts); if (opts.clock !== 'reset') telemetry?.attach(w, 1); return 1; },
    beginTelemetry: (m: TelemetryMeta) => {
      telemetry = new RunTelemetry({
        kind: m.kind, id: `${m.kind}-test`, tier: m.tier, seed: m.seed, build: 'test', startedAt: 0, settings: { ...DEFAULT_SETTINGS },
        device: { userAgent: 'test', platform: 'test', touchPoints: 0, standalone: false, orientation: 'landscape', dpr: 1, screen: '1x1', viewport: '1x1', cores: 1 } as never,
        ...(m.debugDrops ? { debugDrops: true } : {}),
      }, { now: () => 0 });
      if (world) telemetry.attach(world);
      return telemetry;
    },
    closeTelemetry: (s: TelemetryEnd) => { h.closed.push(s); if (telemetry && !telemetry.finished) telemetry.finish(s); },
    get telemetry() { return telemetry; },
    report: () => (telemetry ? { report: telemetry.report(), title: 't', text: 'x' } : null),
    enterResults: () => { h.mode = 'results'; },
    quitToTitle: () => { h.mode = 'title'; },
    detach: (s: GameSession) => { h.detached.push(s); },
    ui: {
      showResults: (s: RunSummary) => { h.results.push(s); },
      soak: { setPaused: (p: boolean) => { h.soakPill.push(p); }, update: () => undefined, hide: () => undefined },
      beginSoak: () => undefined,
      endSoak: () => { h.soakEnded++; },
    } as never,
    renderer: { bakeStats: () => ({ bakes: 1, lastMs: 12, maxMs: 12, recentMs: [12], residentRtMB: 4, chunks: { full: 1, far: 0 }, lruDrops: 0, drawCalls: 10 }) } as never,
    audio: { bakeBusyMs: 100, pendingBakes: 0 } as never,
    stats: { fps: 60 } as never,
    features: { enabled: () => true },
    get profile() { return profileOn ? profile : null; },
    now: () => 0,
  };
  return h;
}

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over });

/** Step a session's world `seconds` of sim time with `intent`, calling afterFrame every 4 steps (≈ 15 fps). */
function play(s: CourtyardSession, host: FakeHost, seconds: number, opts: { immortal?: boolean; bot?: ReturnType<typeof withRoomNav>; until?: () => boolean } = {}): number {
  const w = s.world;
  let now = 0;
  let fx: FxEvent[] = [];
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps; i++) {
    const hero = w.player();
    if (opts.immortal && hero?.health) hero.health.hp = hero.health.max;
    stepWorld(w, opts.bot ? opts.bot.intent(w) : emptyIntent(), SIM_DT);
    if (i % 4 === 3) {
      now += 4 * SIM_DT * 1000;
      fx = w.drainFx();
      host.telemetry?.handleFx(fx, w.playerId);
      host.telemetry?.observe(w);
      if (s.afterFrame(now, 66, fx) === 'end') return now;
    }
    if (opts.until?.()) return now;
  }
  return now;
}

function newCourtyard(over: Partial<ConstructorParameters<typeof CourtyardSession>[0]> = {}, storage = new MemoryStorage()) {
  const profile = createProfileService({ mode: 'normal', storage, now: () => 1_700_000_000_000, clock: () => 0, seed: () => 12345 });
  profile.load();
  const s = new CourtyardSession({ profile, settings: settings(), runSeed: 7, debugDrops: false, ...over });
  const host = fakeHost(true, profile);
  return { profile, s, host, storage };
}

describe('Device Tests reveal', () => {
  it.each(['legendary', 'mythic'] as const)('starts with one veiled %s and reveals it into a disposable bag', rarity => {
    const demo = new RevealSession(rarity, settings());
    const host = fakeHost(true, demo.memoryProfile);
    demo.start(host);
    play(demo, host, 2);
    const drops = lootView(demo.world)!.ground.filter(g => g.state === 'ground');
    expect(drops).toHaveLength(1);
    const { gid, item } = drops[0];
    expect(item).toMatchObject({ rarity, veiled: true });
    expect(demo.world.entities.some(e => e.team === 'enemy')).toBe(false);
    stepWorld(demo.world, { ...emptyIntent(), pickupId: gid }, SIM_DT);
    expect(demo.memoryProfile.view().bag).toContainEqual(expect.objectContaining({ uid: item.uid, rarity, veiled: false }));
    expect(host.telemetry?.meta.debugDrops).toBe(true);
    demo.end('abandoned');
    const next = new RevealSession(rarity, settings());
    expect(next.memoryProfile.view().bag.filter(Boolean)).toHaveLength(0);
  });
});

describe('CourtyardSession (SPEC §6.11)', () => {
  it('starts the next run: hero from the profile, arena world in dungeon mode, loot installed, the run-start write', () => {
    const { profile, s, host, storage } = newCourtyard();
    expect(s.info.run).toBe(1);
    expect(s.areaLevel).toBe(2); // Lv 1 → area clamp(0, 2, 4) = 2
    s.start(host);
    const w = s.world;
    expect(w.director.mode).toBe('dungeon');
    expect(dungeonHud(w)?.areaId).toBe('courtyard');
    expect(w.player()?.player?.heroId).toBe(profile.view().heroId);
    expect(lootView(w)).not.toBeNull();
    expect(host.launches).toEqual([{ clock: 'reset', reason: 'courtyard run' }]);
    expect(host.telemetry?.meta.kind).toBe('courtyard');
    expect(host.telemetry?.m2).not.toBeNull();
    // The run-start write reached storage (the account and the hero).
    const id = profile.view().heroId;
    const has = (k: string): boolean => storage.getItem(`${k}.a`) !== null || storage.getItem(`${k}.b`) !== null;
    expect(has(`hc.hero.${id}`)).toBe(true);
    expect(has('hc.account')).toBe(true);
    // A second run advances the run counter.
    const s2 = new CourtyardSession({ profile, settings: settings(), runSeed: 7, debugDrops: false });
    expect(s2.info.run).toBe(2);
  });

  it('installs the worn named power on entry and follows mid-run equip changes', () => {
    const profile = createProfileService({ mode: 'normal', storage: new MemoryStorage() });
    profile.load();
    const coil = sampleNamedItem('penitentsCoil');
    profile.syncHero(coil.requiredLevel, 0);
    expect(profile.lootSink().tryTakeItem(coil)).toBe(true);
    expect(profile.actions.equip(coil.uid, 'ring1').ok).toBe(true);
    const s = new CourtyardSession({ profile, settings: settings(), runSeed: 7, debugDrops: false });
    s.start(fakeHost(true, profile));
    const hero = s.world.player()!;
    expect(installedPowers(s.world, hero)).toEqual([coil.uid]);

    expect(profile.actions.unequip('ring1').ok).toBe(true);
    s.inventoryChanged(true);
    expect(installedPowers(s.world, hero)).toEqual([]);
    expect(profile.actions.equip(coil.uid, 'ring2').ok).toBe(true);
    s.inventoryChanged(true);
    expect(installedPowers(s.world, hero)).toEqual([coil.uid]);
  });

  it('a full bot run: clears are safe points, the run end gathers, flushes and shows the courtyard results', () => {
    const { profile, s, host } = newCourtyard();
    s.start(host);
    const playBefore = profile.playSec();
    const bot = withRoomNav(skilledBot(3), { loot: true });
    let checkpoints = 0;
    let last = 0;
    play(s, host, 240, {
      immortal: true, bot,
      until: () => {
        const seq = dungeonHud(s.world)?.checkpointSeq ?? 0;
        if (seq > last) { checkpoints++; last = seq; }
        return host.results.length > 0;
      },
    });
    expect(checkpoints).toBe(6);
    expect(host.results).toHaveLength(1);
    const r = host.results[0];
    expect(r.kind).toBe('courtyard');
    expect(r.outcome).toBe('victory');
    expect(r.wave).toBe(6);
    expect(r.areaLevel).toBe(2);
    expect(r.runId).toBe('courtyard-test');
    expect(r.spoils).toBeDefined();
    // The urn guarantees at least one item, and the first-runs urn is a Magic upgrade (SPEC §1.3).
    expect(r.spoils!.items.length).toBeGreaterThanOrEqual(1);
    expect(r.spoils!.items.some((i) => i.rarity === 'magic')).toBe(true);
    expect(r.spoils!.bestFindUid).not.toBeNull();
    expect(r.spoils!.xp).toBeGreaterThan(0);
    expect(host.closed).toEqual(['victory']);
    expect(host.mode).toBe('results');
    // Played time reached the profile; nothing is left dirty (the runEnd flush) and the ground is empty.
    expect(profile.playSec()).toBeGreaterThan(playBefore + 60);
    expect(profile.saveStats().failures).toBe(0);
    expect(lootView(s.world)?.ground.filter((g) => g.state !== 'taken' && !g.hidden).length).toBe(0);
    // Report v3 sections exist.
    const rep = host.telemetry!.report();
    expect(rep.m2?.rooms.filter((x) => x.result === 'cleared')).toHaveLength(6);
    expect(rep.m2?.loot?.bySource.some((b) => b.source === 'urn')).toBe(true);
  }, 30_000);

  it('a defeat ends the run with the defeat results after the banner', () => {
    const { s, host } = newCourtyard();
    s.start(host);
    play(s, host, 6);
    const hero = s.world.player();
    expect(hero).toBeDefined();
    if (hero?.health) hero.health.hp = 0;
    hero!.alive = false;
    stepWorld(s.world, emptyIntent(), SIM_DT);
    expect(s.world.director.phase).toBe('defeat');
    expect(s.afterFrame(10_000, 16, [])).toBe('continue');
    expect(s.afterFrame(10_000 + RESULTS_DELAY_MS - 1, 16, [])).toBe('continue');
    expect(s.afterFrame(10_000 + RESULTS_DELAY_MS + 1, 16, [])).toBe('end');
    expect(host.results[0].outcome).toBe('defeat');
    expect(host.closed).toEqual(['defeat']);
  });

  it('?forceDrop=rare: the first kill drops a Rare; the report flags debug drops', () => {
    const { s, host } = newCourtyard({ debugForce: 'rare', debugDrops: true });
    s.start(host);
    const bot = withRoomNav(skilledBot(1));
    play(s, host, 60, { immortal: true, bot, until: () => (lootStats(s.world)?.roll.debugForced ?? 0) > 0 });
    const ls = lootStats(s.world);
    expect(ls?.roll.debugForced).toBe(1);
    expect(ls?.roll.byRarity.rare).toBeGreaterThanOrEqual(1);
    expect(host.telemetry?.meta.debugDrops).toBe(true);
  }, 30_000);

  it('mid-run equip re-applies the hero loadout; the bag view follows the profile; loot settings apply mid-run', () => {
    const { profile, s, host } = newCourtyard({ debugForce: 'rare', debugDrops: true });
    s.start(host);
    const bot = withRoomNav(skilledBot(2), { loot: true });
    play(s, host, 120, { immortal: true, bot, until: () => profile.view().bag.some((it) => it && it.rarity === 'rare') });
    const v = profile.view();
    const rare = v.bag.find((it) => it && it.rarity === 'rare');
    expect(rare).toBeTruthy();
    const bag = s.bagView();
    expect(bag.badge).toBeGreaterThanOrEqual(1);
    expect(bag.rarity === 'rare' || bag.rarity === 'magic').toBe(true);
    const hero = s.world.player()!;
    const before = JSON.stringify(Object.keys((hero.data['hero.equipped'] as object) ?? {}).sort());
    const r = profile.actions.equip(rare!.uid);
    if (r.ok) {
      s.inventoryChanged(true);
      const eq = hero.data['hero.equipped'] as Record<string, { uid: string }>;
      expect(Object.values(eq).some((it) => it.uid === rare!.uid)).toBe(true);
    } else {
      // An unequippable Rare (level requirement): the loadout stays as it was.
      expect(JSON.stringify(Object.keys((hero.data['hero.equipped'] as object) ?? {}).sort())).toBe(before);
    }
    profile.actions.markSeen(profile.view().bag.filter((it) => it).map((it) => it!.uid));
    s.inventoryChanged(false);
    expect(s.bagView().badge).toBe(0);
    s.applySettings(settings({ lootHideCommonBelow: 20, lootGather: false, autoPickup: false }));
  }, 30_000);

  it('end(abandoned) closes the recorder, flushes and detaches; pause shows the menu', () => {
    const { s, host } = newCourtyard();
    s.start(host);
    expect(s.pause('menu')).toBe('menu');
    play(s, host, 2);
    s.end('abandoned');
    s.end('abandoned');
    expect(host.closed).toEqual(['abandoned']);
    expect(host.detached).toEqual([s]);
    expect(s.summary()?.kind).toBe('courtyard');
  });

  it('tap-through is allowed only outside an encounter', () => {
    const { s, host } = newCourtyard();
    s.start(host);
    expect(s.tapThroughAllowed()).toBe(true); // the 3 s intro
    play(s, host, 4, { until: () => s.world.director.phase === 'fighting' });
    expect(s.world.director.phase).toBe('fighting');
    expect(s.tapThroughAllowed()).toBe(false);
  });
});

describe('CourtyardSession run end vs a quit during the banner (Inc 1 fixer, QA "telemetry run end status")', () => {
  /** Kill the hero, then deliver over-frames one at a time; returns after `frames` afterFrame calls. */
  function dieAndFrames(s: CourtyardSession, host: FakeHost, frames: number): void {
    const w = s.world;
    play(s, host, 6);
    const hero = w.player()!;
    hero.health!.hp = 0;
    hero.alive = false;
    let now = 100_000;
    let delivered = 0;
    for (let i = 0; i < 240 && delivered < frames; i++) {
      stepWorld(w, emptyIntent(), SIM_DT);
      const fx = w.drainFx();
      host.telemetry?.handleFx(fx, w.playerId);
      now += 16;
      s.afterFrame(now, 16, fx);
      if (w.director.phase === 'defeat') delivered++;
    }
    expect(w.director.phase).toBe('defeat');
  }

  it('the recorder closes with the result on the frame after the run end, before the banner ends', () => {
    const { s, host } = newCourtyard();
    s.start(host);
    dieAndFrames(s, host, 2);
    expect(host.telemetry?.finished).toBe(true);
    expect(host.telemetry?.status).toBe('defeat');
    expect(host.results).toEqual([]);              // the results screen still waits for the banner
    s.end('abandoned');                            // pause → Quit during the banner
    expect(host.closed).not.toContain('abandoned');
    expect(host.telemetry?.status).toBe('defeat');
  });

  it('a quit on the very over-frame (recorder still open) records the result, not "abandoned"', () => {
    const { s, host } = newCourtyard();
    s.start(host);
    dieAndFrames(s, host, 1);
    s.end('abandoned');
    expect(host.closed).toEqual(['defeat']);
    expect(host.telemetry?.status).toBe('defeat');
  });
});

describe('death after a clear: the results count the encounters cleared (fix 2, QA LIFE-1)', () => {
  /** Play (immortal bot) until `armAt`, then leave the hero at 1 life, flasks spent, a source-less burn ticking. */
  function dieAfter(armAt: (s: CourtyardSession) => boolean): { s: CourtyardSession; host: FakeHost; banner: string; roomsCleared: number } {
    const { s, host } = newCourtyard();
    s.start(host);
    const bot = withRoomNav(skilledBot(4), { loot: true });
    play(s, host, 400, { immortal: true, bot, until: () => armAt(s) });
    expect(armAt(s)).toBe(true);
    const hero = s.world.player()!;
    hero.health!.hp = 1;
    hero.player!.potionCharges = 0;
    applyStatus(s.world, hero, null, 'burn', 2, 2);
    let banner = '';
    let roomsCleared = -1;
    const w = s.world;
    let now = 1_000_000;
    for (let i = 0; i < 60 * 30 && host.results.length === 0; i++) {
      stepWorld(w, emptyIntent(), SIM_DT);
      if (i % 4 !== 3) continue;
      const fx = w.drainFx();
      for (const f of fx) if (f.type === 'announce' && f.style === 'defeat') { banner = f.sub ?? ''; roomsCleared = dungeonHud(w)?.roomsCleared ?? -1; }
      host.telemetry?.handleFx(fx, w.playerId);
      host.telemetry?.observe(w);
      now += 66;
      s.afterFrame(now, 66, fx);
    }
    expect(host.results).toHaveLength(1);
    return { s, host, banner, roomsCleared };
  }

  it('dying between encounters after 2 clears: 2 of 6 cleared, "encounter 3", as the banner and the report say', () => {
    const { host, banner, roomsCleared } = dieAfter((s) => courtyardStage(s.world) === 'between' && (dungeonHud(s.world)?.roomsCleared ?? 0) === 2);
    const r = host.results[0];
    expect(r.outcome).toBe('defeat');
    expect(roomsCleared).toBe(2);
    expect(r.encountersCleared).toBe(2);
    expect(courtyardEncounters(r)).toEqual({ cleared: 2, at: 3 });
    expect(banner).toContain(`encounter ${courtyardEncounters(r).at} of 6`);
    expect(host.telemetry!.report().m2!.rooms.filter((x) => x.result === 'cleared')).toHaveLength(2);
  }, 60_000);

  it('dying at the reliquary after all 6 clears: 6 of 6 cleared, "encounter 6"', () => {
    const { host, banner } = dieAfter((s) => courtyardStage(s.world) === 'chest');
    const r = host.results[0];
    expect(r.outcome).toBe('defeat');
    expect(r.encountersCleared).toBe(6);
    expect(courtyardEncounters(r)).toEqual({ cleared: 6, at: 6 });
    expect(banner).toContain('encounter 6 of 6');
  }, 60_000);

  it('courtyardEncounters: victory, a death mid-fight, and summaries without the field (wave fallback)', () => {
    const base = { totalWaves: 6, timeSec: 1, kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0, tier: 'hollow', newRecord: false, kind: 'courtyard' } as const;
    expect(courtyardEncounters({ ...base, outcome: 'victory', wave: 6, encountersCleared: 6 })).toEqual({ cleared: 6, at: 6 });
    expect(courtyardEncounters({ ...base, outcome: 'defeat', wave: 4, encountersCleared: 3 })).toEqual({ cleared: 3, at: 4 });
    expect(courtyardEncounters({ ...base, outcome: 'defeat', wave: 4 })).toEqual({ cleared: 3, at: 4 });
    expect(courtyardEncounters({ ...base, outcome: 'defeat', wave: 1 })).toEqual({ cleared: 0, at: 1 });
  });
});

describe('report v3 currency vs the results screen (fix 2, QA LIFE-2)', () => {
  it("the run-end collection's Ash reaches the report's pickups.currency (Game frame order)", () => {
    const { s, host } = newCourtyard({ runSeed: 3 });
    s.start(host);
    const w = s.world;
    const bot = withRoomNav(skilledBot(7), { loot: false });
    let now = 0;
    let atEnd = -1;
    for (let i = 0; i < 60 * 400 && host.results.length === 0; i++) {
      const hero = w.player();
      if (hero?.health) hero.health.hp = hero.health.max;
      stepWorld(w, bot.intent(w), SIM_DT);
      if (i % 4 !== 3) continue;
      // Game.playFrame: drainFx → telemetry.handleFx → session.afterFrame
      const fx = w.drainFx();
      host.telemetry?.handleFx(fx, w.playerId);
      host.telemetry?.observe(w);
      const ground = lootView(w)?.currency.filter((c) => c.id === 'ash').reduce((a, c) => a + c.amount, 0) ?? 0;
      const ended = (s as unknown as { endedAt: number }).endedAt >= 0;
      now += 66;
      s.afterFrame(now, 66, fx);
      if (!ended && (s as unknown as { endedAt: number }).endedAt >= 0) atEnd = ground;   // the run-end frame
    }
    expect(host.results).toHaveLength(1);
    const r = host.results[0];
    expect(r.outcome).toBe('victory');
    expect(atEnd).toBeGreaterThan(0);   // some Ash was still on the ground at the run end
    const m2 = host.telemetry!.report().m2!;
    const resultsAsh = r.spoils!.currency.ash ?? 0;
    expect(m2.pickups.currency.ash + m2.loot!.converted * GROUND_CONVERT_ASH).toBe(resultsAsh);
  }, 60_000);
});

describe('courtyard helpers', () => {
  it('bagViewOf: unseen Magic+ count, best unseen rarity, full', () => {
    const it = (rarity: 'common' | 'magic' | 'rare', seen: boolean) => ({ uid: `${rarity}${seen}`, rarity, itemLevel: 1, flags: { seen, junk: false, favourite: false } });
    const view = (bag: unknown[]) => ({ bag }) as never;
    expect(bagViewOf(null)).toEqual({ badge: 0, rarity: null, full: false });
    expect(bagViewOf(view([it('common', false), it('magic', false), it('rare', true), null]))).toEqual({ badge: 1, rarity: 'magic', full: false });
    expect(bagViewOf(view([it('rare', false), it('magic', false)]))).toEqual({ badge: 2, rarity: 'rare', full: true });
  });

  it('bestFind: rarity first, then a clear upgrade, then item level', () => {
    const it = (uid: string, rarity: 'common' | 'magic' | 'rare', itemLevel: number) => ({ uid, rarity, itemLevel }) as never;
    expect(bestFind([], () => false)).toBeNull();
    expect(bestFind([it('a', 'magic', 3), it('b', 'rare', 1)], () => false)).toBe('b');
    expect(bestFind([it('a', 'magic', 3), it('b', 'magic', 2)], (u) => u === 'b')).toBe('b');
    expect(bestFind([it('a', 'magic', 3), it('b', 'magic', 4)], () => false)).toBe('b');
  });
});

describe('debug URL parameters (SPEC §8.7)', () => {
  it('debug parameters select the in-memory hero; ?devSave=1 the hc.dev. namespace; forced drops flag the report', () => {
    expect(debugFromQuery('')).toEqual({ mode: 'normal', debugDrops: false });
    expect(debugFromQuery('?noGovernor')).toEqual({ mode: 'normal', debugDrops: false });
    expect(debugFromQuery('?forceDrop=rare')).toEqual({ mode: 'debug', forceDrop: 'rare', debugDrops: true });
    expect(debugFromQuery('?devSave=1&courtyardSeed=7&forceDrop=rare')).toEqual({ mode: 'devSave', forceDrop: 'rare', courtyardSeed: 7, debugDrops: true });
    expect(debugFromQuery('?devSave=1')).toEqual({ mode: 'devSave', debugDrops: false });
    expect(debugFromQuery('?heroLevel=5')).toEqual({ mode: 'debug', heroLevel: 5, debugDrops: true });
    expect(debugFromQuery('?heroLevel=99').heroLevel).toBe(20);
    expect(debugFromQuery('?forceDrop=banana').forceDrop).toBeUndefined();
    expect(debugFromQuery('?dungeonSeed=3').mode).toBe('debug');
  });

  it('fix 2 (QA LIFE-3): a malformed percent-escape never throws; the key still selects the in-memory hero', () => {
    for (const q of ['?forceDrop=%', '?heroLevel=%E0%A4%A', '?floor=%', '?forceDrop=rare%']) {
      expect(() => debugFromQuery(q), q).not.toThrow();
      const d = debugFromQuery(q);
      expect(d.mode, q).toBe('debug');          // never 'normal': a broken debug link must not open the owner's hero
      expect(d.forceDrop, q).toBeUndefined();   // the validators reject the raw value
      expect(d.heroLevel, q).toBeUndefined();
      expect(d.debugDrops, q).toBe(true);
    }
    expect(debugFromQuery('?devSave=%zz')).toEqual({ mode: 'normal', debugDrops: false });
    expect(debugFromQuery('?devSave=1&forceDrop=%')).toEqual({ mode: 'devSave', debugDrops: false });
    expect(debugFromQuery('?utm=%&x=1')).toEqual({ mode: 'normal', debugDrops: false });
    expect(debugFromQuery('?forceDrop=%72are')).toEqual({ mode: 'debug', forceDrop: 'rare', debugDrops: true });
  });
});

describe('SoakSession (the W0 extraction, M1 behaviour)', () => {
  it('the bot plays every step, pause shows only the pill, finishing shows the soak report', () => {
    const host = fakeHost(false, null);
    const s = new SoakSession(1000, undefined);
    s.start(host);
    expect(host.launches[0]).toEqual({ clock: 'reset', reason: 'soak' });
    expect(host.telemetry?.meta.kind).toBe('soak');
    expect(host.profile).toBeNull();
    const i = s.intent(s.world, emptyIntent());
    expect(i).not.toBeNull();
    expect(s.pause('menu')).toBe('pill');
    s.resume();
    expect(host.soakPill).toEqual([true, false]);
    expect(s.summary()).toBeNull();
    // 1 s of planned play: the clock runs out on the frames' intervals.
    expect(s.afterStats(0, 600)).toBe('continue');
    expect(s.afterStats(600, 600)).toBe('end');
    expect(host.closed).toEqual(['completed']);
    expect(host.soakEnded).toBe(1);
    s.dispose();
  });
});
