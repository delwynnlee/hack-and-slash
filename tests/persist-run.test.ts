/**
 * The expedition checkpoint `hc.run.<heroId>` (SPEC §8.1, §8.2, §8.4, §8.5; M2_PLAN §3.8 C `persist-run`; rulings R5, R7,
 * R17–R21 of docs/M2_INC2_HANDOFF.md). Owner: stream C.
 *  - persist/run.ts: `sanitizeRunDoc` round trips every fixture, repairs field by field, rejects what is not a checkpoint;
 *    the store (key, slots, fallback, two instances).
 *  - ProfileService: `beginExpedition` (the run advance written before the first RunDoc, queued hero → run → account),
 *    `checkpoint` (R20 transition spread), the live checkpoint pulled at every run write (pagehide mid-encounter), the
 *    destination-first rule (a stored RunDoc never outruns the stored hero), the kill switch (`load` never judges a RunDoc,
 *    R19), RunDoc ↔ ledger validation (R18), resume exact / replan / shifted / stale (rescue to `recovered`), death
 *    bookkeeping (R7), Descent progress, rolledKeys persistence, `endExpedition` and HeroDoc.lastExpedition (an Inc 1
 *    build tolerates the field: frozen validator), the Inc 2 ProfileView members and the resume data path budget.
 * A FakeWorld stands for F's ExpeditionSession world source (ledger copy, level / XP, live checkpoint via meta's
 * `recordRoom`, kill counts); the real loot runtime is exercised by tests/persist-crash.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { createProfileService, type RealProfileService } from '../src/app/profile/ProfileService';
import type { ProfileWorldSource } from '../src/app/profile/types';
import { SHIFTED_NOTICE } from '../src/content/dungeons/ossuary/descents';
import { emptyExpeditionStats, enterRoom, expeditionSeed, newRunDoc, nextFloor, recordDeath, recordRoom, roomStartOf } from '../src/meta/expedition';
import type { ExpeditionStats, HeroCarry, LootLedger, RunDoc } from '../src/meta/types';
import { RUN_GROUND_MAX } from '../src/meta/types';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore, sanitizeHeroDoc } from '../src/persist/hero';
import { createRunStore, runKey, sanitizeRunDoc } from '../src/persist/run';
import { MemoryStorage } from '../src/persist/storage';
import { dungeonVersions, generateFloor } from '../src/sim/dungeon/generate';
import { ossuarySpawnKey } from '../src/sim/dungeon/keys';
import type { RoomProgress } from '../src/sim/dungeon/types';
import type { GroundSnapshot } from '../src/sim/loot/types';
import { FaultyStorage } from './helpers/faultyStorage';
import { sampleInc2Item } from './fixtures/items/sampleInc2';
import { fixtureLayout } from './fixtures/layouts';
import { FIXTURE_VERSIONS as V, fixtureDungeon, restRunDoc, sampleRunDoc } from './fixtures/runDoc';
import { sanitizeHeroDocInc1 } from './fixtures/saves/inc1/heroValidate.inc1';
import { largestItem, worstRunDoc } from './fixtures/saves/inc1/worstCase';

const T0 = 1_765_000_000_000;
const CARRY: HeroCarry = { lifeFrac: 0.6, rage: 12, potions: 2, potionFill: 0.5, dodgeCharges: 1, dodgeRecharge: 0.3, slotCooldowns: [0, 4, 0], powerCooldowns: {} };

function makeProfile(storage: FaultyStorage | MemoryStorage, o: { dungeon?: ReturnType<typeof fixtureDungeon>; now?: number } = {}): RealProfileService {
  return createProfileService({ storage, now: () => o.now ?? T0, clock: () => 0, seed: () => 7, dungeon: o.dungeon ?? fixtureDungeon() });
}

/** A stored hero (written), whose ledger is at run `run`. */
function storedHero(storage: FaultyStorage | MemoryStorage, run = 5): RealProfileService {
  const p = makeProfile(storage);
  p.load();
  p.syncLedger({ ...p.runInfo().ledger, run });
  expect(p.savePoint('menu')).toBe(true);
  return p;
}

/** F's world source over one chamber of `base` (see module doc): kills push the spawn's drop key and count XP. */
class FakeWorld implements ProfileWorldSource {
  readonly l: LootLedger;
  lv: number;
  xpv: number;
  sec = 0;
  readonly killed: number[];
  ground: GroundSnapshot[] = [];
  cleared = false;
  readonly byDef: Record<string, number> = {};
  constructor(p: RealProfileService, readonly base: RunDoc) {
    const info = p.runInfo();
    this.l = info.ledger;
    this.lv = info.heroLevel;
    this.xpv = p.view().hero.xp;
    this.killed = [...base.current.killedSpawns];
  }
  ledger(): LootLedger { return this.l; }
  hero(): { level: number; xp: number } { return { level: this.lv, xp: this.xpv }; }
  playSec(): number { return this.sec; }
  kills(): Readonly<Record<string, number>> { return this.byDef; }
  progress(): RoomProgress {
    const b = this.base;
    return {
      roomId: b.current.roomId, arrival: b.current.arrival, fromDoor: b.current.fromDoor, cleared: this.cleared, killedSpawns: [...this.killed],
      chestsOpened: b.rooms.chestsOpened, fontsUsed: b.rooms.fontsUsed, secretRevealed: b.rooms.secretRevealed, visit: b.current.visit,
    };
  }
  runDoc(): RunDoc { return recordRoom(this.base, this.progress(), this.ground, CARRY); }
  kill(spawn: number, defId = 'husk'): string {
    const b = this.base;
    const key = ossuarySpawnKey(this.l.run, b.descent, b.floor, b.current.roomId, spawn);
    this.l.rolledKeys.push(key);
    this.killed.push(spawn);
    this.byDef[defId] = (this.byDef[defId] ?? 0) + 1;
    this.xpv += 10;
    return key;
  }
}

const writes = (s: FaultyStorage, from = 0): string[] => s.writtenKeys().slice(from).map((k) => k.replace(/\.[ab]$/, '').replace(/\.h\w+$/, ''));
const stats = (o: Partial<ExpeditionStats>): ExpeditionStats => ({ ...emptyExpeditionStats(), ...o });

describe('persist/run.ts: sanitizeRunDoc and the store', () => {
  it('every fixture checkpoint, a fresh one and the worst case survive a JSON round trip unchanged', () => {
    const fresh = newRunDoc({ runSeed: 9, run: 1, descent: 3, floor: 1, versions: V, presentation: 'floor', entryRoomId: 0, carry: CARRY, playSec: 0, startedAt: T0 });
    for (const d of [sampleRunDoc(), sampleRunDoc({ deathInRoom: true }), restRunDoc(), fresh, worstRunDoc()]) {
      expect(sanitizeRunDoc(JSON.parse(JSON.stringify(d)))).toEqual(d);
    }
  });

  it('repairs field by field: enums defaulted, ids whole and unique, kills folded, ground capped, carry and stats clamped', () => {
    const d = sampleRunDoc();
    const raw = JSON.parse(JSON.stringify(d)) as Record<string, any>;
    raw.presentation = 'iso';
    raw.current = { roomId: 3.7, fromDoor: 11, arrival: 'teleport', visit: 'x', killedSpawns: [0, 0, 2, -1, 'x', 2.5] };
    raw.rooms.cleared = [0, 0, 1, -3, 1e9, 8];
    raw.rooms.killed = [{ roomId: 3, spawns: [4] }, { roomId: 5, spawns: [] }, { roomId: 6, spawns: [1] }, { roomId: 6, spawns: [2, 1] }, null];
    raw.rooms.visits = [1, -1, 'a', 2.9];
    const item = d.ground[0].item;
    raw.ground = [
      ...Array.from({ length: RUN_GROUND_MAX + 5 }, (_, k) => ({ item: { ...item, uid: `g${k}` }, x: 1.5, y: 'y', roomId: 3 })),
      { item: { uid: 'g1' } }, { item: null }, 7,
    ];
    raw.carry = { lifeFrac: 3, rage: -4, potions: -1, potionFill: 2, dodgeCharges: 1.7, slotCooldowns: [NaN, 2], powerCooldowns: { a: 1, b: -1, c: 'x' } };
    raw.stats = { kills: -5, itemsByRarity: { rare: 2, bogus: 9 }, bestFindUid: 7, floorSec: [10, -2, 'x'] };
    delete raw.floorStats;
    const dropped = { items: 0 };
    const r = sanitizeRunDoc(raw, dropped)!;
    expect(r.presentation).toBe('chamber');
    // A known fromDoor and an unknown arrival: a door arrival (the resume places the hero at that door); a missing visit
    // is the room's visit count (rooms.visits[3], repaired to 2).
    expect(r.current).toEqual({ roomId: 3, fromDoor: 11, arrival: 'door', visit: 2, killedSpawns: [0, 2, 4] });
    expect(r.rooms.cleared).toEqual([0, 1, 8]);
    // The current room's listed kills joined current.killedSpawns; an empty list and a repeated room merged.
    expect(r.rooms.killed).toEqual([{ roomId: 6, spawns: [1, 2] }]);
    expect(r.rooms.visits).toEqual([1, 0, 0, 2]);
    expect(r.ground).toHaveLength(RUN_GROUND_MAX);
    expect(r.ground[0]).toMatchObject({ x: 1.5, y: 0, roomId: 3 });
    expect(dropped.items).toBe(3);
    expect(r.carry).toEqual({ lifeFrac: 1, rage: 0, potions: 0, potionFill: 1, dodgeCharges: 1, dodgeRecharge: 0, slotCooldowns: [0, 2, 0], powerCooldowns: { a: 1 } });
    expect(r.stats).toMatchObject({ kills: 0, bestFindUid: null, floorSec: [10, 0, 0] });
    expect(r.stats.itemsByRarity).toEqual({ common: 0, magic: 0, rare: 2, legendary: 0, set: 0, mythic: 0 });
    expect(r.floorStats).toEqual(emptyExpeditionStats());
    // Idempotent.
    expect(sanitizeRunDoc(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('rejects what is not an Ossuary checkpoint (the other slot is then tried)', () => {
    const d = sampleRunDoc() as unknown as Record<string, unknown>;
    const without = (k: string): unknown => { const c = JSON.parse(JSON.stringify(d)); delete c[k]; return c; };
    for (const bad of [null, [], 'x', 7, { ...d, dungeonId: 'courtyard' }, without('run'), without('runSeed'), without('current'), without('descent'), without('floor'),
      { ...d, current: { ...sampleRunDoc().current, roomId: -1 } }, { ...d, run: 'five' }]) {
      expect(sanitizeRunDoc(bad)).toBeNull();
    }
  });

  it('the store: frozen key, version 1, no defaults; a corrupt newest slot falls back; a second instance is refused; clear', () => {
    expect([runKey('h1'), runKey('h1', 'hc.dev.')]).toEqual(['hc.run.h1', 'hc.dev.run.h1']);
    const m = new MemoryStorage();
    const s = createRunStore('h1', { storage: m });
    expect([s.key, s.version, s.load()]).toEqual(['hc.run.h1', 1, null]);
    const a = sampleRunDoc();
    const b = { ...sampleRunDoc(), playSec: 999 };
    expect(s.save(a)).toBe(true);
    expect(s.save(b)).toBe(true);
    const slot = s.lastLoad.slot as 'a' | 'b';
    m.setItem(`hc.run.h1.${slot}`, (m.getItem(`hc.run.h1.${slot}`) as string).replace('"playSec":999', '"playSec":998'));
    const again = createRunStore('h1', { storage: m });
    expect(again.load()).toEqual(a);
    expect(again.lastLoad.source).toBe('fallback');
    // Two app instances (tabs): the one that did not see the other's write is refused, never overwrites it.
    const m2 = new MemoryStorage();
    createRunStore('h1', { storage: m2 }).save(a);
    const t1 = createRunStore('h1', { storage: m2 });
    const t2 = createRunStore('h1', { storage: m2 });
    t1.load(); t2.load();
    expect(t1.save(b)).toBe(true);
    expect(t2.save(a)).toBe(false);
    expect(t2.conflict).toBe(true);
    expect(createRunStore('h1', { storage: m2 }).load()).toEqual(b);
    t1.clear();
    expect([m2.getItem('hc.run.h1.a'), m2.getItem('hc.run.h1.b'), createRunStore('h1', { storage: m2 }).load()]).toEqual([null, null, null]);
  });
});

describe('ProfileService: starting and checkpointing an expedition', () => {
  it('beginExpedition advances the run in the hero write that precedes the first RunDoc write (queued hero → run → account)', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const before = s.writes;
    const info = p.beginExpedition(2, V);
    expect([info.run, info.ledger.rolledKeys, info.descent, info.floor, info.areaLevel]).toEqual([1, [], 2, 1, 5]);
    expect(info.runSeed).toBe(expeditionSeed(info.ledger.seed, 1));
    expect(info.doc).toMatchObject({ run: 1, descent: 2, floor: 1, areaLevels: [5, 6, 7], ...V, current: { roomId: 0, arrival: 'entry', visit: 1 } });
    expect(info.doc.carry).toMatchObject({ lifeFrac: 1, rage: 0, slotCooldowns: [0, 0, 0] });
    // Nothing in the tap frame; then one document per frame from the next on, in the write order.
    expect(s.writes).toBe(before);
    for (let i = 0; i < 4; i++) p.pump();
    expect(writes(s, before)).toEqual(['hc.hero', 'hc.run', 'hc.account']);
    // Device tests → Storage and report v3 Saves see the run slot.
    const heroId = p.view().heroId;
    expect(p.storageUsage().keys.map((k) => k.key)).toContain(`hc.run.${heroId}.${s.writtenKeys().find((k) => k.startsWith('hc.run.'))!.slice(-1)}`);
    expect(p.saveStats().runChars).toBeGreaterThan(0);
    const q = makeProfile(s);
    q.load();
    expect(q.expedition()).toEqual(info.doc);
    expect(q.runInfo()).toMatchObject({ run: 1, firstRuns: true });
    expect(q.view().progress).toMatchObject({ runs: 1 });
    expect(q.view().expedition).toEqual({
      descent: 2, floor: 1, floors: 3, chamber: 1, roomsCleared: 0, roomsTotal: 13, areaLevel: 5, atFloorEntry: true, shifted: false, presentation: 'chamber',
    });
    expect(createAccountStore({ storage: s }).load()?.records.expeditions).toBe(1);
  });

  it('checkpoint (R20): a transition and a room clear write nothing in their frame, then hero → run → account one per frame; stairs / menu at once', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const info = p.beginExpedition(1, V);
    for (let i = 0; i < 4; i++) p.pump();
    const w = new FakeWorld(p, enterRoom(info.doc, 1, 'door', 0));
    p.attachWorld(w);
    w.kill(0);
    let n = s.writes;
    expect(p.checkpoint(w.runDoc(), 'transition')).toBe(true);
    expect(s.writes).toBe(n);
    p.pump();
    expect(s.writes).toBe(n);
    p.pump(); p.pump(); p.pump();
    expect(writes(s, n)).toEqual(['hc.hero', 'hc.run', 'hc.account']);
    expect(p.saveStats()).toMatchObject({ maxSpreadFrames: 4 });
    w.kill(1);
    n = s.writes;
    p.checkpoint(w.runDoc(), 'roomClear');
    expect(s.writes).toBe(n);
    p.pump(); p.pump(); p.pump(); p.pump();
    expect(writes(s, n)).toEqual(['hc.hero', 'hc.run', 'hc.account']);
    w.kill(2);
    n = s.writes;
    p.checkpoint(w.runDoc(), 'stairs');
    expect(writes(s, n)).toEqual(['hc.hero', 'hc.run', 'hc.account']);
    expect(createRunStore(p.view().heroId, { storage: s }).load()?.current.killedSpawns).toEqual([0, 1, 2]);
    expect(p.saveStats().runChars).toBeGreaterThan(1000);
  });

  it('the live checkpoint is pulled from the world at every run write: a pagehide mid-encounter keeps its kills and ground', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const info = p.beginExpedition(1, V);
    const w = new FakeWorld(p, enterRoom(info.doc, 2, 'door', 1));
    p.attachWorld(w);
    w.kill(0); w.kill(3);
    w.ground = [{ item: sampleInc2Item('heater'), x: 37.5, y: 9.5, roomId: 2 }];
    // No checkpoint since the swap: the flush pulls the live one.
    expect(p.flushNow('pagehide')).toBe(true);
    const stored = createRunStore(p.view().heroId, { storage: s }).load()!;
    expect(stored.current).toMatchObject({ roomId: 2, arrival: 'door', fromDoor: 1, killedSpawns: [0, 3] });
    expect(stored.ground.map((g) => g.item.uid)).toEqual([sampleInc2Item('heater').uid]);
    // The hero write of the same flush carries the two keys (written first).
    expect(createHeroStore(p.view().heroId, { storage: s }).load()?.ledger.rolledKeys).toEqual([ossuarySpawnKey(1, 1, 1, 2, 0), ossuarySpawnKey(1, 1, 1, 2, 3)]);
  });

  it('the stairs with the old floor\'s world still attached: the next floor\'s checkpoint stands (a stale world is never pulled)', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const info = p.beginExpedition(1, V);
    const w = new FakeWorld(p, enterRoom(info.doc, 7, 'door', 6));
    p.attachWorld(w);
    w.kill(0);
    p.completeFloor(1, 1);
    const next = nextFloor(w.runDoc(), fixtureLayout(2), CARRY);
    expect(p.checkpoint(next, 'stairs')).toBe(true);
    expect(p.flushNow('pagehide')).toBe(true);
    expect(createRunStore(p.view().heroId, { storage: s }).load()).toEqual(next);
    // The next floor's world attaches: its live checkpoint is pulled again.
    const w2 = new FakeWorld(p, next);
    p.attachWorld(w2);
    w2.kill(4);
    p.flushNow('hidden');
    expect(createRunStore(p.view().heroId, { storage: s }).load()?.current).toMatchObject({ roomId: 0, killedSpawns: [4] });
  });

  it('destination first: a run write writes a hero that changed since its own queued write, and never runs ahead of a failed one', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const info = p.beginExpedition(1, V);
    for (let i = 0; i < 4; i++) p.pump();
    const w = new FakeWorld(p, enterRoom(info.doc, 2, 'door', 1));
    p.attachWorld(w);
    w.kill(0);
    let n = s.writes;
    p.checkpoint(w.runDoc(), 'roomClear');
    p.pump(); p.pump();                       // hold, hero
    w.kill(1);                                // a kill (its key) lands between the hero and the run write
    p.pump();                                 // run: the hero is written again first
    expect(writes(s, n)).toEqual(['hc.hero', 'hc.hero', 'hc.run']);
    const heroKeys = createHeroStore(p.view().heroId, { storage: s }).load()!.ledger.rolledKeys;
    expect(heroKeys).toContain(ossuarySpawnKey(1, 1, 1, 2, 1));
    // Hero writes refused: the run is not written either (it would hold kills the stored hero has not seen).
    p.pump();
    s.plan = { failKeys: /^hc\.hero/ };
    w.kill(2);
    n = s.writes;
    expect(p.checkpoint(w.runDoc(), 'stairs')).toBe(false);
    expect(writes(s, n).filter((k) => k === 'hc.run')).toEqual([]);
    expect(p.saveHealth).toBe('failing');
    expect(createRunStore(p.view().heroId, { storage: s }).load()?.current.killedSpawns).toEqual([0, 1]);
    // Storage back: the next safe point writes hero, then run.
    s.plan = {};
    n = s.writes;
    expect(p.savePoint('menu')).toBe(true);
    expect(writes(s, n).slice(0, 2)).toEqual(['hc.hero', 'hc.run']);
    expect(createRunStore(p.view().heroId, { storage: s }).load()?.current.killedSpawns).toEqual([0, 1, 2]);
  });
});

describe('ProfileService: judging a stored checkpoint (kill switch, R18, R19; SPEC §8.5)', () => {
  /** A stored hero at ledger run 5 with `doc` stored as its checkpoint. */
  function withDoc(doc: RunDoc, run = 5): { s: FaultyStorage; heroId: string } {
    const s = new FaultyStorage();
    const p = storedHero(s, run);
    const heroId = p.view().heroId;
    expect(createRunStore(heroId, { storage: s }).save(doc)).toBe(true);
    return { s, heroId };
  }
  const runSlots = (s: FaultyStorage, heroId: string): (string | null)[] => [s.getItem(`hc.run.${heroId}.a`), s.getItem(`hc.run.${heroId}.b`)];

  it('load never judges it: a stale checkpoint stays byte-identical through load and a whole courtyard run (ossuary hidden)', () => {
    const { s, heroId } = withDoc(sampleRunDoc(), 5);
    const before = runSlots(s, heroId);
    const p = makeProfile(s);
    expect(p.load().run).toBe('exact');
    // The courtyard start advances ledger.run: the checkpoint becomes stale, untouched.
    p.beginRun('courtyard');
    p.savePoint('transition');
    p.lootSink().addCurrency('ash', 3);
    p.savePoint('runEnd');
    p.flushNow('pagehide');
    expect(runSlots(s, heroId)).toEqual(before);
    const q = makeProfile(s);
    const r = q.load();
    expect(r.run).toBe('stale');
    expect(r.notes).toContain(`hc.run.${heroId}: stale, kept until a resume or start`);
    expect(q.view().expedition).toBeNull();
    expect(q.expedition()).toEqual(sampleRunDoc());
    expect(runSlots(s, heroId)).toEqual(before);
  });

  it('exact: resumed as saved, nothing written; the Continue line counts visited and regular cleared rooms (R12, R21)', () => {
    const { s } = withDoc(sampleRunDoc());
    const p = makeProfile(s);
    p.load();
    expect(p.view().expedition).toEqual({
      descent: 1, floor: 2, floors: 3, chamber: 8, roomsCleared: 6, roomsTotal: 12, areaLevel: 3, atFloorEntry: false, shifted: false, presentation: 'chamber',
    });
    const n = s.writes;
    const r = p.resumeExpedition(V)!;
    expect([r.kind, r.notice, r.run, r.firstRuns]).toEqual(['exact', null, 5, true]);
    expect(r.doc).toEqual(sampleRunDoc());
    expect(roomStartOf(r.doc, fixtureLayout(2))).toMatchObject({ killedSpawns: [0, 2], arrival: 'door', fromDoor: 11, cleared: false });
    expect(s.writes).toBe(n);
    // Rested at the stairs: the line says so.
    const rest = withDoc(restRunDoc());
    const q = makeProfile(rest.s);
    q.load();
    expect(q.view().expedition).toMatchObject({ floor: 2, chamber: 1, roomsCleared: 0, atFloorEntry: true });
  });

  it('replan (encounterVersion only, R5): layout, clears, chests and ground kept; kills of uncleared rooms dropped and written', () => {
    const { s, heroId } = withDoc(sampleRunDoc({ deathInRoom: true }));
    const v2 = { ...V, encounterVersion: 2 };
    const p = makeProfile(s, { dungeon: fixtureDungeon(v2) });
    expect(p.load().run).toBe('replan');
    expect(p.view().expedition).toMatchObject({ shifted: false, chamber: 8 });
    const r = p.resumeExpedition(v2)!;
    expect([r.kind, r.notice]).toEqual(['replan', null]);
    expect([r.doc.encounterVersion, r.doc.rooms.killed, r.doc.current.killedSpawns, r.doc.rooms.cleared, r.doc.ground.length]).toEqual([2, [], [], [0, 1, 8, 2, 9, 10], 2]);
    expect(createRunStore(heroId, { storage: s }).load()).toEqual(r.doc);
  });

  it('shifted (layout versions): the ground goes to recovered (hero first), the floor restarts at its entry with the notice', () => {
    const { s, heroId } = withDoc(sampleRunDoc());
    const shifted = fixtureDungeon({ ...V, contentHash: 'next' });
    const p = makeProfile(s, { dungeon: shifted });
    expect(p.load().run).toBe('shifted');
    expect(p.view().expedition).toMatchObject({ shifted: true });
    const n = s.writes;
    const r = p.resumeExpedition(shifted.versions())!;
    expect([r.kind, r.notice]).toEqual(['shifted', SHIFTED_NOTICE]);
    expect(r.doc).toMatchObject({ contentHash: 'next', floor: 2, ground: [], current: { roomId: 0, arrival: 'entry' }, rooms: { cleared: [], visited: [0] } });
    expect(r.doc.stats).toEqual(sampleRunDoc().stats);
    expect(writes(s, n)).toEqual(['hc.hero', 'hc.run']);
    const hero = createHeroStore(heroId, { storage: s }).load()!;
    expect(hero.recovered.map((i) => i.uid)).toEqual(sampleRunDoc().ground.map((g) => g.item.uid));
    expect(p.view().recovered.map((i) => i.rarity)).toEqual(['rare', 'common']);
  });

  it('stale (R18): Continue gives null, the ground is rescued to recovered and then the slots are removed', () => {
    const { s, heroId } = withDoc(sampleRunDoc(), 6);
    const p = makeProfile(s);
    expect(p.load().run).toBe('stale');
    const n = s.writes;
    expect(p.resumeExpedition(V)).toBeNull();
    expect(writes(s, n)).toEqual(['hc.hero']);
    expect(runSlots(s, heroId)).toEqual([null, null]);
    expect(createHeroStore(heroId, { storage: s }).load()!.recovered).toHaveLength(2);
    expect(p.expedition()).toBeNull();
    // The hero write refused: the slots stay (rescued again next time; the uid check never duplicates).
    const b = withDoc(sampleRunDoc(), 6);
    const q = makeProfile(b.s);
    q.load();
    b.s.plan = { failKeys: /^hc\.hero/ };
    expect(q.resumeExpedition(V)).toBeNull();
    expect(runSlots(b.s, b.heroId).some((x) => x !== null)).toBe(true);
    b.s.plan = {};
    const again = makeProfile(b.s);
    again.load();
    expect(again.resumeExpedition(V)).toBeNull();
    expect(again.view().recovered).toHaveLength(2);
  });

  it('beginExpedition over a stored checkpoint rescues its ground first (a stale one, or a current one replaced)', () => {
    const { s, heroId } = withDoc(sampleRunDoc(), 6);
    const p = makeProfile(s);
    p.load();
    const info = p.beginExpedition(1, V);
    expect(info.run).toBe(7);
    for (let i = 0; i < 4; i++) p.pump();
    expect(createHeroStore(heroId, { storage: s }).load()!.recovered.map((i) => i.uid)).toEqual(sampleRunDoc().ground.map((g) => g.item.uid));
    expect(createRunStore(heroId, { storage: s }).load()).toEqual(info.doc);
  });
});

describe('ProfileService: death, floors, keys and the end of an expedition', () => {
  it('death (SPEC §5.6, R7, R20): noteDeath detaches the world, attempt + 1, deaths + 1; the rise keeps the room of death\'s kills', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const info = p.beginExpedition(1, V);
    const room = enterRoom(info.doc, 2, 'door', 1);
    const w = new FakeWorld(p, room);
    p.attachWorld(w);
    w.kill(0); w.kill(1);
    const doc = recordDeath(room, w.progress(), [], fixtureLayout(1).entry, CARRY);
    const ledger = p.noteDeath();
    expect([ledger.attempt, ledger.rolledKeys.length]).toEqual([1, 2]);
    // The world of death is gone: its stale ledger copy (attempt 0) can no longer overwrite the + 1.
    w.l.attempt = 0;
    expect(p.runInfo().ledger.attempt).toBe(1);
    expect(p.checkpoint(doc, 'transition')).toBe(true);
    for (let i = 0; i < 4; i++) p.pump();
    const q = makeProfile(s);
    q.load();
    expect(q.view().progress?.deaths).toBe(1);
    const r = q.resumeExpedition(V)!;
    expect(r.ledger.attempt).toBe(1);
    expect(r.doc.current).toMatchObject({ roomId: 0, arrival: 'respawn', killedSpawns: [] });
    expect(r.doc.rooms.killed).toEqual([{ roomId: 2, spawns: [0, 1] }]);
    expect(r.doc.stats.deaths).toBe(1);
    // Walking back into the room of death: its dead stay dead.
    expect(roomStartOf(enterRoom(r.doc, 2, 'door', 1), fixtureLayout(1)).killedSpawns).toEqual([0, 1]);
  });

  it('Descent progress (SPEC §5.5): floors 1–2 count; completing floor 3 unlocks the next Descent, never beyond V', () => {
    const s = new MemoryStorage();
    const p = makeProfile(s);
    p.load();
    expect(p.completeFloor(1, 1)).toEqual({ descentsUnlocked: 1 });
    expect(p.completeFloor(1, 2)).toEqual({ descentsUnlocked: 1 });
    expect(p.completeFloor(1, 3)).toEqual({ descentsUnlocked: 2 });
    expect(p.completeFloor(1, 3)).toEqual({ descentsUnlocked: 2 });
    expect(p.completeFloor(5, 3)).toEqual({ descentsUnlocked: 5 });
    expect(p.completeFloor(2, 3)).toEqual({ descentsUnlocked: 5 });
    expect(p.view().progress).toMatchObject({ descentsUnlocked: 5, floorsCleared: 6 });
    p.savePoint('stairs');
    const q = makeProfile(s);
    q.load();
    expect(q.view().progress).toMatchObject({ descentsUnlocked: 5, floorsCleared: 6 });
    // enterFloor: the compare area follows the floor, the deepest Descent reached is recorded.
    q.enterFloor(4, 2, 12);
    q.savePoint('menu');
    expect(createAccountStore({ storage: s }).load()?.records.deepestDescent).toBe(4);
  });

  it('rolledKeys persistence: written with the hero, kept through a death and the next floor, returned by resume and runInfo; cleared only by a new start', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const info = p.beginExpedition(1, V);
    const w = new FakeWorld(p, enterRoom(info.doc, 2, 'door', 1));
    p.attachWorld(w);
    const k0 = w.kill(0);
    p.noteDeath();
    const w2 = new FakeWorld(p, enterRoom(info.doc, 4, 'door', 3));
    p.attachWorld(w2);
    const k1 = w2.kill(1);
    p.checkpoint(nextFloor(w2.runDoc(), fixtureLayout(2), CARRY), 'stairs');
    p.attachWorld(null);
    const q = makeProfile(s);
    q.load();
    expect(q.runInfo().ledger.rolledKeys).toEqual([k0, k1]);
    expect(q.resumeExpedition(V)!.ledger.rolledKeys).toEqual([k0, k1]);
    expect(q.beginExpedition(1, V).ledger.rolledKeys).toEqual([]);
  });

  it('endExpedition records the Chapel footer on the hero, removes the run slots, keeps the fastest time; an ended run is never resumed', () => {
    const s = new FaultyStorage();
    const p = storedHero(s, 0);
    const info = p.beginExpedition(1, V);
    const heater = sampleInc2Item('heater');
    expect(p.lootSink().tryTakeItem(heater)).toBe(true);
    const w = new FakeWorld(p, { ...enterRoom(info.doc, 2, 'door', 1), floor: 3, playSec: 900 });
    p.attachWorld(w);
    const final = stats({ roomsCleared: 37, deaths: 1, floorSec: [300, 280, 320], bestFindUid: heater.uid, itemsByRarity: { common: 9, magic: 5, rare: 1, legendary: 0, set: 0, mythic: 0 } });
    p.endExpedition('gate', final);
    const heroId = p.view().heroId;
    expect([s.getItem(`hc.run.${heroId}.a`), s.getItem(`hc.run.${heroId}.b`)]).toEqual([null, null]);
    const last = { descent: 1, floorReached: 3, roomsCleared: 37, timeSec: 900, deaths: 1, itemsByRarity: { common: 9, magic: 5, rare: 1 }, bestFind: { name: 'Heater', rarity: 'rare' }, end: 'gate', endedAt: T0 };
    expect(p.view().lastExpedition).toEqual(last);
    expect(p.view().expedition).toBeNull();
    const q = makeProfile(s);
    q.load();
    expect(q.view().lastExpedition).toEqual(last);
    expect(q.expedition()).toBeNull();
    expect(createAccountStore({ storage: s }).load()?.records.fastestExpeditionSec).toBe(900);
    // An abandoned one never sets a fastest time; a slower gate keeps the faster one.
    q.beginExpedition(1, V);
    q.endExpedition('abandoned', stats({ floorSec: [30] }));
    expect(createAccountStore({ storage: s }).load()?.records.fastestExpeditionSec).toBe(900);
    expect(q.view().lastExpedition?.end).toBe('abandoned');
    // The removal failed (a slot left behind): the ended run's checkpoint is discarded, never resumed, its ground not rescued.
    const r = new FaultyStorage();
    const a = storedHero(r, 0);
    const started = a.beginExpedition(1, V);
    for (let i = 0; i < 4; i++) a.pump();
    const leftover = { ...started.doc, ground: [{ item: sampleInc2Item('heater'), x: 9.5, y: 9.5, roomId: 0 }] };
    a.checkpoint(leftover, 'menu');
    const slots = Object.fromEntries(r.entries().filter(([k]) => k.includes('.run.')));
    a.endExpedition('abandoned', stats({}));
    for (const [k, v] of Object.entries(slots)) r.setItem(k, v);
    const b = makeProfile(r);
    expect(b.load().run).toBe('stale');
    expect(b.view().expedition).toBeNull();
    expect(b.resumeExpedition(V)).toBeNull();
    expect(b.view().recovered).toEqual([]);
  });

  it('HeroDoc.lastExpedition is additive (lead ruling): the frozen Inc 1 validator loads the hero with every Inc 1 field equal', () => {
    const s = new MemoryStorage();
    const p = makeProfile(s);
    p.load();
    p.beginExpedition(1, V);
    p.endExpedition('gate', stats({ roomsCleared: 12, floorSec: [280] }));
    const heroId = p.view().heroId;
    const stored = createHeroStore(heroId, { storage: s }).load()!;
    expect(stored.lastExpedition).toMatchObject({ run: 1, end: 'gate', roomsCleared: 12 });
    const raw = JSON.parse(JSON.stringify(stored));
    const inc1 = sanitizeHeroDocInc1(raw, heroId);
    expect(inc1).not.toBeNull();
    const { lastExpedition: _dropped, ...inc1Fields } = stored;
    void _dropped;
    expect(inc1).toEqual(inc1Fields);
    // And this build's validator keeps it (idempotent).
    expect(sanitizeHeroDoc(raw, heroId)).toEqual(stored);
    expect(sanitizeHeroDoc({ ...raw, lastExpedition: { end: 'gate' } }, heroId)?.lastExpedition).toBeUndefined();
  });
});

describe('the resume data path (SPEC §8.5: Continue → same chamber ≤ 2 s; MASTER §9)', () => {
  it('load + resume + regenerate (B\'s generator) + roomStartOf of a 40-ground-item checkpoint, measured within the budget', () => {
    const s = new MemoryStorage();
    const p = createProfileService({ storage: s, now: () => T0, clock: () => 0, seed: () => 7 });
    p.load();
    const info = p.beginExpedition(3, dungeonVersions());
    const layout = generateFloor(info.runSeed, 3, 1);
    const big = largestItem();
    const rooms = layout.rooms.map((r) => r.id);
    const doc: RunDoc = {
      ...enterRoom(info.doc, rooms[1], 'door', layout.edges.find((e) => e.a === layout.entry || e.b === layout.entry)!.id),
      ground: Array.from({ length: RUN_GROUND_MAX }, (_, i) => ({ item: { ...big, uid: `r${String(i).padStart(13, '0')}` }, x: 20.5 + (i % 5), y: 9.5, roomId: rooms[i % rooms.length] })),
    };
    p.checkpoint(doc, 'menu');
    const t0 = performance.now();
    const q = createProfileService({ storage: s, now: () => T0, clock: () => 0, seed: () => 7 });
    q.load();
    const r = q.resumeExpedition(dungeonVersions())!;
    const again = generateFloor(r.doc.runSeed, r.doc.descent, r.doc.floor);
    const start = roomStartOf(r.doc, again);
    const ms = performance.now() - t0;
    expect(r.kind).toBe('exact');
    expect(start.room.id).toBe(rooms[1]);
    expect(r.doc.ground).toHaveLength(RUN_GROUND_MAX);
    // The device budget is 2 s for the whole resume (smoke and report v3 measure the tap → first frame); the data path
    // is a small part of it (a few ms in node).
    expect(ms).toBeLessThan(2000);
  });
});
