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
import { itemTitle } from '../src/sim/items/describe';
import type { ItemInstance } from '../src/sim/items/types';
import { dropFrom, lootLedger, lootView } from '../src/sim/loot/runtime';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type FxEvent, type Rarity } from '../src/sim/types';
import { leaveItModel, stairsRows } from '../src/ui/expedition/stairs';
import { courtyardRows, expeditionRows, type CourtyardRow } from '../src/ui/screens/ResultsScreen';
import type { RunSummary, StairsSummary } from '../src/ui/types';
import { expeditionRunSummary } from './fixtures/expeditionUi';
import { sampleItems } from './fixtures/items/sample';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { worldLootSink } from './helpers/worldLootSink';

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

/**
 * runSeed 4, Descent I, floor 1: the entry's only door leads to main-path room 1, a transit with stragglers (unsealed).
 * [Edited by stream B with GEN_VERSION 2 (R1): runSeed 5 had this premise under GEN_VERSION 1; 4 is the first seed that
 * has it now.]
 */
const SEED = 4;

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

/** A row's text as the card shows it (parts joined by the separator). */
const rowText = (rows: CourtyardRow[], label: string): string | null => {
  const r = rows.find((x) => x.label === label);
  return r ? r.parts.map((p) => p.text).join(' · ') : null;
};

/** The "Items found" text of whole-expedition counts (rarity order, zero counts left out). */
const itemsText = (byR: Partial<Record<Rarity, number>>): string => {
  const words: Record<Rarity, string> = { common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary', mythic: 'Mythic', set: 'Set' };
  const parts = (['common', 'magic', 'rare', 'legendary', 'mythic', 'set'] as const).filter((r) => (byR[r] ?? 0) > 0).map((r) => `${byR[r]} ${words[r]}`);
  return parts.length > 0 ? parts.join(' · ') : 'None';
};

/** Open `n` real chests underfoot (A's rollDrops, auto pickup: real loot / currency FX) and let the hero gather them. */
function chests(s: ExpeditionSession, h: Host, n: number, tag: string): void {
  for (let i = 0; i < n; i++) {
    const hero = s.world.player()!;
    dropFrom(s.world, { kind: 'chest', key: `test:${tag}:${i}`, pos: { x: hero.pos.x, y: hero.pos.y }, roomId: s.world.director.dungeon!.roomId });
    for (let k = 0; k < 150; k++) frame(s, h);
  }
}

/** A deterministic pickup: the item through the world's loot sink (what the session tallies) and the frame's pickup FX. */
function pickup(s: ExpeditionSession, h: Host, profile: ProfileService, it: ItemInstance): void {
  expect(worldLootSink(s.world).tryTakeItem(it)).toBe(true);
  expect(profile.view().bag.some((b) => b?.uid === it.uid)).toBe(true);
  const fx: FxEvent[] = [{ type: 'loot', phase: 'pickup', gid: 1, uid: it.uid, rarity: it.rarity, veiled: false, pos: { x: 0, y: 0 }, method: 'walk' }];
  s.afterFrame((h.clock += 16), 16, fx);
}

function toStairs(s: ExpeditionSession, h: Host): StairsSummary {
  s.world.director.dungeon!.exit = { kind: 'stairs' };
  until(s, h, () => s.state === 'stairs', 5);
  return h.stairs.at(-1)!;
}

function toResults(s: ExpeditionSession, h: Host): RunSummary {
  expect(s.floor).toBe(3);
  s.world.director.dungeon!.exit = { kind: 'runEnd', result: 'cleared' };
  until(s, h, () => h.results.length > 0, 400);
  return h.results[0];
}

describe('expedition results count the WHOLE expedition after a Continue (QA Q18)', () => {
  it('two floors, Rest, Continue, the gate: Items found, Currency and Best find equal the RunDoc stats, the stairs and the Chapel', () => {
    const storage = new MemoryStorage();
    const profile = realProfile(storage);
    const s1 = new ExpeditionSession(opts(profile, { runSeed: 7 }));
    const h = fakeHost();
    s1.start(h);
    until(s1, h, () => s1.state === 'play');
    chests(s1, h, 2, 'f1');
    const f1 = toStairs(s1, h);
    s1.stairsDescend();
    until(s1, h, () => s1.floor === 2 && s1.state === 'play');
    chests(s1, h, 2, 'f2');
    // One best-find rule: a Legendary of item level 12 that is no upgrade beats an upgrade Legendary of level 9 (rarity,
    // then item level: the saved best find, the Chapel footer's); `bestFind` (upgrade first) would name the Pavise.
    const pavise = { ...sampleItems().find((i) => i.baseId === 'pavise')!, uid: 'best-rule-pavise' };
    const treads = { ...sampleItems().find((i) => i.baseId === 'soft_treads')!, uid: 'best-rule-treads', itemLevel: 12, veiled: false };
    pickup(s1, h, profile, pavise);
    pickup(s1, h, profile, treads);
    expect(profile.view().markers(pavise.uid)?.compare).toBe('upgrade');
    expect(profile.view().markers(treads.uid)?.compare).not.toBe('upgrade');
    const f2 = toStairs(s1, h);
    expect(f2.floor).toBe(2);
    expect(f2.stats.bestFindUid).toBe(treads.uid);
    const f2Best = rowText(stairsRows(f2), 'Best find');
    expect(f2Best).toBe(itemTitle(treads));
    s1.rest();
    const before = { items: { ...s1.doc.stats.itemsByRarity }, ash: s1.doc.stats.ash, embers: s1.doc.stats.embers };
    // What was found before the Continue: both floors' stairs counts.
    const preItems = Object.values(f1.stats.itemsByRarity).reduce((a, b) => a + b, 0) + Object.values(f2.stats.itemsByRarity).reduce((a, b) => a + b, 0);
    expect(preItems).toBeGreaterThanOrEqual(4);
    expect(before.ash).toBe(f1.stats.ash + f2.stats.ash);
    expect(before.ash).toBeGreaterThan(0);

    const s2 = new ExpeditionSession(opts(profile, { start: { kind: 'continue' } }));
    const h2 = fakeHost();
    s2.start(h2);
    until(s2, h2, () => s2.state === 'play');
    chests(s2, h2, 1, 'f3');
    const r = toResults(s2, h2);
    const s = s2.doc.stats;
    const last = profile.view().lastExpedition!;
    expect(Object.values(s.itemsByRarity).reduce((a, b) => a + b, 0)).toBeGreaterThan(preItems - 1);
    expect(r.expedition?.itemsByRarity).toEqual(last.itemsByRarity);
    const rows = expeditionRows(r);
    expect(rowText(rows, 'Items found')).toBe(itemsText(s.itemsByRarity));
    expect(rowText(rows, 'Items found')).toBe(itemsText(last.itemsByRarity));
    expect(s.ash).toBeGreaterThan(before.ash - 1);
    const currency = [s.ash > 0 ? `+${s.ash} Grave Ash` : null, s.embers > 0 ? `+${s.embers} Embers` : null].filter(Boolean).join(' · ');
    expect(rowText(rows, 'Currency')).toBe(currency);
    expect(r.spoils?.currency).toEqual({ ash: s.ash, ...(s.embers > 0 ? { embers: s.embers } : {}) });
    // The stairs card, the results card and the Chapel footer name the same item.
    expect(s.bestFindUid).toBe(treads.uid);
    expect(r.spoils?.bestFindUid).toBe(treads.uid);
    expect(rowText(rows, 'Best find')).toBe(f2Best);
    expect(last.bestFind?.name).toBe(f2Best);
    // Time, Cleared, Foes and XP were already the whole expedition's.
    expect(r.timeSec).toBe(s.floorSec.reduce((a, b) => a + b, 0));
    expect(r.expedition?.roomsCleared).toBe(s.roomsCleared);
  });

  it('an app kill mid-floor, then Continue and the gate: the rows still count what was found before the kill', () => {
    const storage = new MemoryStorage();
    const profile = realProfile(storage);
    const s1 = new ExpeditionSession(opts(profile, { runSeed: 7, debug: { floor: 3 } }));
    const h = fakeHost();
    s1.start(h);
    until(s1, h, () => s1.state === 'play');
    chests(s1, h, 3, 'kill');
    const found = profile.view().bag.filter(Boolean).length;
    expect(found).toBeGreaterThan(0);
    profile.flushNow('pagehide');
    // The app is killed: a fresh service on the same storage, Continue on the same floor.
    const profile2 = realProfile(storage);
    const s2 = new ExpeditionSession(opts(profile2, { start: { kind: 'continue' } }));
    expect(s2.startKind).toBe('exact');
    const h2 = fakeHost();
    s2.start(h2);
    until(s2, h2, () => s2.state === 'play');
    const r = toResults(s2, h2);
    const s = s2.doc.stats;
    const last = profile2.view().lastExpedition!;
    expect(Object.values(s.itemsByRarity).reduce((a, b) => a + b, 0)).toBe(found);
    const rows = expeditionRows(r);
    expect(rowText(rows, 'Items found')).toBe(itemsText(last.itemsByRarity));
    expect(rowText(rows, 'Items found')).toBe(itemsText(s.itemsByRarity));
    expect(s.ash).toBeGreaterThan(0);
    expect(rowText(rows, 'Currency')).toContain(`+${s.ash} Grave Ash`);
  });

  it('E\'s row model: expeditionRows reads expedition.itemsByRarity when present; the courtyard rows never do', () => {
    const base = expeditionRunSummary('gate');
    const one = { uid: 'x1', rarity: 'magic' as const, name: 'Grave Hood', upgrade: false };
    const withSpoils: RunSummary = { ...base, spoils: { ...base.spoils!, items: [one] } };
    // Without the field (an older summary): counted from this session's spoils, as before.
    expect(rowText(expeditionRows(withSpoils), 'Items found')).toBe('1 Magic');
    const whole: RunSummary = { ...withSpoils, expedition: { ...withSpoils.expedition!, itemsByRarity: { common: 7, magic: 3, rare: 1 } } };
    const rows = expeditionRows(whole);
    expect(rows.find((r) => r.label === 'Items found')).toEqual({
      label: 'Items found', kind: 'rarity',
      parts: [{ text: '7 Common', rarity: 'common' }, { text: '3 Magic', rarity: 'magic' }, { text: '1 Rare', rarity: 'rare' }],
    });
    expect(rows.map((r) => r.label)).toEqual(expeditionRows(withSpoils).map((r) => r.label));
    expect(rowText(expeditionRows({ ...whole, expedition: { ...whole.expedition!, itemsByRarity: {} } }), 'Items found')).toBe('None');
    // The courtyard card is unchanged (no expedition block is read).
    expect(rowText(courtyardRows(whole), 'Items found')).toBe('1 Magic');
  });
});

describe('"Leave it?" is offered when a Rare+ item lies anywhere on the floor (SPEC §7.2, PLAN §3.2; QA Q25)', () => {
  it('a Rare in RunDoc.ground in another room: listed at the stairs; Go back resumes play; Leave it → Descend starts floor 2', () => {
    const layout = generateFloor(SEED, 1, 1);
    const other = layout.mainPath[1];
    expect(other).not.toBe(layout.entry);
    const rare: ItemInstance = { ...sampleItems().find((i) => i.rarity === 'rare' && !i.veiled)!, uid: 'left-behind-rare' };
    const magic: ItemInstance = { ...sampleItems().find((i) => i.rarity === 'magic')!, uid: 'left-behind-magic' };
    const profile = realProfile();
    const real = expeditionOps(profile);
    // The checkpoint holds the floor's ground (R1): a Rare and a Magic left in main-path room 1 (a Continue's RunDoc).
    const ops: ExpeditionOps = {
      ...real,
      begin: (d, v, o) => {
        const info = real.begin(d, v, o);
        const ground = [...info.doc.ground, { item: rare, x: 12, y: 9, roomId: other }, { item: magic, x: 13, y: 9, roomId: other }];
        return { ...info, doc: { ...info.doc, ground } };
      },
    };
    const s = new ExpeditionSession(opts(profile, { runSeed: SEED, ops }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => s.state === 'play');
    expect(s.doc.current.roomId).toBe(layout.entry);
    const left = [{ uid: rare.uid, rarity: 'rare', name: itemTitle(rare), roomId: other }];

    const first = toStairs(s, h);
    expect(s.state).toBe('stairs');
    expect(h.suspended).toBe(true);
    expect(first.leftBehind).toEqual(left);
    expect(leaveItModel(first)).toMatchObject({ question: 'Leave it?', leave: 'Leave it', back: 'Go back', items: [{ name: itemTitle(rare), rarity: 'rare' }] });

    // Go back: the exit is cleared and play resumes (the hero walks back for it).
    s.leaveIt('goBack');
    expect(dungeonHud(s.world)?.exit).toBeNull();
    expect(s.state).toBe('play');
    expect(h.suspended).toBe(false);
    for (let i = 0; i < 4; i++) frame(s, h);
    expect(s.state).toBe('play');

    // Back at the stairs: offered again; Leave it keeps the summary up (the screen shows it), Descend starts floor 2.
    const again = toStairs(s, h);
    expect(h.stairs).toHaveLength(2);
    expect(again.leftBehind).toEqual(left);
    s.leaveIt('leave');
    expect(s.state).toBe('stairs');
    s.stairsDescend();
    until(s, h, () => s.floor === 2 && s.state === 'play');
    expect(s.layout.floor).toBe(2);
    expect(s.doc.current).toMatchObject({ roomId: s.layout.entry, arrival: 'entry' });
    // What was left behind is lost with floor 1 (SPEC §4.8): never in the new floor's ground, never in the bag.
    expect(s.doc.ground.some((g) => g.item.uid === rare.uid)).toBe(false);
    expect(profile.view().bag.some((it) => it?.uid === rare.uid)).toBe(false);
  });

  it('nothing Rare+ on the floor: no "Leave it?" step (a Magic left behind is not listed)', () => {
    const magic: ItemInstance = { ...sampleItems().find((i) => i.rarity === 'magic')!, uid: 'left-magic-only' };
    const profile = realProfile();
    const real = expeditionOps(profile);
    const layout = generateFloor(SEED, 1, 1);
    const ops: ExpeditionOps = {
      ...real,
      begin: (d, v, o) => {
        const info = real.begin(d, v, o);
        return { ...info, doc: { ...info.doc, ground: [{ item: magic, x: 12, y: 9, roomId: layout.mainPath[1] }] } };
      },
    };
    const s = new ExpeditionSession(opts(profile, { runSeed: SEED, ops }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => s.state === 'play');
    const st = toStairs(s, h);
    expect(st.leftBehind).toEqual([]);
  });
});

/** A walkable tile centre of `s`'s world between `min` and `max` u from the hero (beyond walk-over and the magnet). */
function awayFromHero(s: ExpeditionSession, min = 4.5, max = 7): { x: number; y: number } {
  const w = s.world;
  const hero = w.player()!;
  const m = w.map;
  for (let y = 1; y < m.height - 1; y++) {
    for (let x = 1; x < m.width - 1; x++) {
      const i = y * m.width + x;
      if (m.solid[i] === 1 || m.floor[i] === 0) continue;
      const d = Math.hypot(x + 0.5 - hero.pos.x, y + 0.5 - hero.pos.y);
      if (d >= min && d <= max) return { x: x + 0.5, y: y + 0.5 };
    }
  }
  throw new Error('no walkable tile away from the hero');
}

/** What the profile holds now: the wallet and the uids of the bag, the equipped and the recovered items. */
function holdings(profile: ProfileService): { ash: number; embers: number; uids: Set<string> } {
  const v = profile.view();
  const uids = new Set<string>();
  for (const it of v.bag) if (it) uids.add(it.uid);
  for (const it of Object.values(v.equipped)) if (it) uids.add(it.uid);
  for (const it of v.recovered) uids.add(it.uid);
  return { ash: v.wallet.ash ?? 0, embers: v.wallet.embers ?? 0, uids };
}

const itemCount = (st: { itemsByRarity: Record<Rarity, number> }): number => Object.values(st.itemsByRarity).reduce((a, b) => a + b, 0);

describe('ExpeditionStats count what A\'s settleLoot banks when a world is left (QA fix round, F1 verifier)', () => {
  it('a door taken right after a clear: the gather in flight and the currency piles reach the profile and the stats alike', () => {
    const layout = generateFloor(SEED, 1, 1);
    const profile = realProfile();
    const s = new ExpeditionSession(opts(profile, { runSeed: SEED }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => s.state === 'play');
    go(s, h, layout.mainPath[1]);
    clearRoom(s, h);
    const sealed = layout.mainPath[2];
    go(s, h, sealed);
    // A chest's loot lands away from the hero (no walk-over, no magnet) while the room is sealed; the clear then queues
    // its gather (one item per 3 steps) and frees the piles — and the hero leaves at once.
    dropFrom(s.world, { kind: 'chest', key: 'test:settle:swap', pos: awayFromHero(s), roomId: sealed });
    for (let i = 0; i < 90; i++) frame(s, h);
    const onGround = lootView(s.world)!;
    expect(onGround.currency.length).toBeGreaterThan(0);
    expect(onGround.ground.filter((g) => g.state !== 'taken').length).toBeGreaterThan(0);
    until(s, h, () => {
      for (const e of s.world.entities) if (e.kind === 'enemy' && e.alive && !e.remove) killEntity(s.world, e, s.world.player() ?? null, null);
      return roomProgress(s.world)?.cleared === true;
    });
    frame(s, h);   // the clear's checkpoint
    // The live checkpoint (the committed doc plus this window's tallies) against what the profile holds right now.
    const live = s.runDoc()!;
    const before = { held: holdings(profile), stats: structuredClone(live.stats), floor: structuredClone(live.floorStats) };
    go(s, h, layout.mainPath[3]);
    const after = holdings(profile);
    const newUids = [...after.uids].filter((u) => !before.held.uids.has(u));
    // The premise: the swap's settle banked the piles and took the gathered items (into the old world's FX queue,
    // which nothing drains: the next world is on screen).
    expect(after.ash).toBeGreaterThan(before.held.ash);
    expect(newUids.length).toBeGreaterThan(0);
    // What reached the profile is what the statistics count (the results, stairs and Chapel rows read them).
    expect(s.doc.stats.ash - before.stats.ash).toBe(after.ash - before.held.ash);
    expect(s.doc.stats.embers - before.stats.embers).toBe(after.embers - before.held.embers);
    expect(itemCount(s.doc.stats) - itemCount(before.stats)).toBe(newUids.length);
    expect(s.doc.floorStats.ash - before.floor.ash).toBe(after.ash - before.held.ash);
    expect(itemCount(s.doc.floorStats) - itemCount(before.floor)).toBe(newUids.length);
  });

  it('the floor-3 gate: piles still on the ground are banked, and the results\' Currency row counts them', () => {
    const profile = realProfile();
    const s = new ExpeditionSession(opts(profile, { runSeed: 7, debug: { floor: 3 } }));
    const h = fakeHost();
    s.start(h);
    until(s, h, () => s.state === 'play');
    const start = holdings(profile);
    dropFrom(s.world, { kind: 'chest', key: 'test:settle:gate', pos: awayFromHero(s), roomId: s.world.director.dungeon!.roomId });
    for (let i = 0; i < 30; i++) frame(s, h);
    expect(lootView(s.world)!.currency.length).toBeGreaterThan(0);
    const r = toResults(s, h);
    const end = holdings(profile);
    expect(end.ash).toBeGreaterThan(start.ash);
    expect(s.doc.stats.ash).toBe(end.ash - start.ash);
    expect(s.doc.stats.embers).toBe(end.embers - start.embers);
    const currency = [`+${end.ash - start.ash} Grave Ash`, ...(end.embers > start.embers ? [`+${end.embers - start.embers} Oath Embers`] : [])].join(' · ');
    expect(rowText(expeditionRows(r), 'Currency')).toBe(currency);
    expect(profile.view().lastExpedition?.itemsByRarity).toEqual(r.expedition?.itemsByRarity);
  });
});
