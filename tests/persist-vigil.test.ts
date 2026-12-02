/**
 * The Vigil's persistence through the REAL ProfileService (Inc 3, stream C; SPEC §4.5–4.6, §5.5–5.6, §6.12 "Checkpoint" /
 * "Rewards", §8.2–8.5; docs/M2_INC3_HANDOFF.md R6, R7, R9). No save schema changed in Inc 3: every field used here exists
 * in HeroDoc / AccountDoc / RunDoc v1 since Inc 1–2 — these tests pin that they are written, reloaded and resumed.
 *  - The Vigil session on the authored GEN_VERSION 2 floor 3 (antechamber 7, arena 13), following F's recipe in the
 *    meta/expedition.ts header: the main path, the arena entry (`recordBossPhase(…, 1, …)` + a 'transition' checkpoint),
 *    the 50 % transition (`recordBossPhase(recordRoom(…), 2, …)` + the frame-spread 'bossPhase' safe point), a death in
 *    the arena (`recordBossDeath` → `noteDeath` → the retry world at the phase start with `startCarryOf`), the kill
 *    (`recordVigilKill`, the Vigil key, the first-kill ledger entry, Martyr's Tears, a drop) and `endExpedition('victory')`.
 *    Each stage is reloaded into a second service: Continue resumes INTO THE ARENA at the phase start with its phase carry
 *    (power cooldowns included, imported by the next world's PowerClock).
 *  - The same session killed after write k, and with one transient refusal at write k, for every k: Tears counted once,
 *    items and currency of the last hero write, Vigil progress consistent (descentsUnlocked follows vigilKills), a stored
 *    checkpoint in the live arena always holds its phase and phase carry, a checkpoint that shows the Vigil broken only
 *    beside a hero that booked the kill (destination first), and Continue always resumes 'exact'.
 *  - Every ledger field A's runtime advances (pity, anchors, first kills, named finds, the Mythic ramp) reaches storage
 *    at the next write on its own (`ledgerSig` covers it), HeroDoc.firsts.legendary at a Legendary / Mythic pickup, named
 *    items (power rolls, veiled ground form) through every sanitizer, and a rescued veiled relic is revealed and journalled.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService, type RealProfileService } from '../src/app/profile/ProfileService';
import type { ProfileWorldSource } from '../src/app/profile/types';
import { VIGIL_BOSS_ID } from '../src/content/dungeons/ossuary/boss';
import { emptyExpeditionStats, enterRoom, recordBossDeath, recordBossPhase, recordRoom, roomStartOf, startCarryOf } from '../src/meta/expedition';
import type { DungeonVersions, HeroCarry, HeroDoc, ProfileView, RunDoc } from '../src/meta/types';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore, sanitizeHeroDoc } from '../src/persist/hero';
import { sanitizeItem } from '../src/persist/items';
import { createRunStore, sanitizeRunDoc } from '../src/persist/run';
import { MemoryStorage } from '../src/persist/storage';
import { ossuarySpawnKey, ossuaryVigilKey } from '../src/sim/dungeon/keys';
import type { DungeonLayout, RoomProgress } from '../src/sim/dungeon/types';
import { heroPowerClock } from '../src/sim/items/powers/clock';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { cloneLedger } from '../src/sim/loot/ledger';
import type { GroundSnapshot, LootLedger } from '../src/sim/loot/types';
import { FaultyStorage, QuotaError } from './helpers/faultyStorage';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { SAMPLE_NAMED_NAMES, sampleNamedItem, sampleNamedItems, veiledNamedItem } from './fixtures/items/sampleNamed';
import { fixtureLayout, vigilFixtureLayout } from './fixtures/layouts';

/** The build's versions once B's GEN_VERSION 2 generator lands (simulated: the authored Vigil floor is floor 3). */
const V3: Readonly<DungeonVersions> = Object.freeze({ genVersion: 2, contentHash: 'vigil-fixture', encounterVersion: 1 });

/** ProfileService `dungeon`: floors 1–2 authored (Inc 2 shape), floor 3 the authored Vigil floor (R4). */
function vigilDungeon(): { versions(): DungeonVersions; layout(runSeed: number, descent: number, floor: number): DungeonLayout } {
  return {
    versions: () => ({ ...V3 }),
    layout: (runSeed, descent, floor) => {
      const l = floor >= 3 ? vigilFixtureLayout() : fixtureLayout(Math.max(1, Math.floor(floor)) as 1 | 2);
      return { ...l, runSeed: runSeed >>> 0, descent, genVersion: V3.genVersion, contentHash: V3.contentHash };
    },
  };
}

const LAYOUT = vigilFixtureLayout();
const ARENA = LAYOUT.boss!;
const ANTE = LAYOUT.antechamber!;

const carryOf = (o: Partial<HeroCarry>): HeroCarry => ({
  lifeFrac: 1, rage: 0, potions: 3, potionFill: 0, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {}, ...o,
});
/** The hero as it crosses into the arena (phase 1 start), at the 50 % transition (phase 2 start) and at the kill. */
const C_ENTRY = carryOf({ lifeFrac: 0.9, rage: 20, powerCooldowns: { 'relic0000001:penance': 4 } });
const C_P2 = carryOf({ lifeFrac: 0.55, rage: 60, potions: 1, potionFill: 0.5, dodgeCharges: 1, dodgeRecharge: 0.3, slotCooldowns: [0, 3, 0], powerCooldowns: { 'relic0000001:penance': 8.5, 'relic0000002:lastRite': 30 } });
const C_KILL = carryOf({ lifeFrac: 0.25, rage: 80, potions: 0, dodgeCharges: 0 });
/** The hero as the fight goes on after a phase start (the live checkpoint's RunDoc.carry, never a resume's carry). */
const C_HURT1 = carryOf({ lifeFrac: 0.7, rage: 40, potions: 2, powerCooldowns: { 'relic0000001:penance': 1 } });
const C_HURT2 = carryOf({ lifeFrac: 0.3, rage: 90, potions: 0, dodgeCharges: 0, powerCooldowns: {} });

const heldUids = (v: ProfileView): string[] =>
  [...Object.values(v.equipped), ...v.bag, ...v.recovered].filter((i): i is ItemInstance => !!i).map((i) => i.uid).sort();

/** Refuses exactly the `failAt`-th attempted write (1-based), once (as tests/persist-crash.test.ts). */
class TransientStorage extends FaultyStorage {
  attempts = 0;
  constructor(private readonly failAt: number) { super(); }
  override setItem(key: string, value: string): void {
    this.attempts++;
    if (this.attempts === this.failAt) {
      this.log.push({ op: 'set', key, ok: false, chars: value.length });
      throw new QuotaError(key);
    }
    super.setItem(key, value);
  }
}

type Stage = 'arena' | 'bossPhaseQueued' | 'bossPhase' | 'hidden' | 'retry' | 'killed' | 'victory';
interface Oracle { held: string[]; ash: number; tears: number }

const profile = (storage: FaultyStorage | MemoryStorage, now = 1_766_000_000_000): RealProfileService =>
  createProfileService({ storage, now: () => now, clock: () => 0, seed: () => 77, dungeon: vigilDungeon() });

/**
 * The Vigil expedition (module doc), deterministically. `onStage` runs after the op of that name (with the successful
 * writes counted before it). Returns the oracle of the last successful hero write and the final view.
 */
function vigilSession(storage: FaultyStorage, onStage?: (s: Stage, p: RealProfileService, writesBefore: number, killSec: number) => void): { oracle: Oracle; final: ProfileView; killSec: number } {
  const p = profile(storage);
  const heroWrites = (): number => storage.writtenKeys().filter((k) => k.startsWith('hc.hero.')).length;
  let doc: RunDoc | null = null;
  let ledger: LootLedger | null = null;
  let killed: number[] = [];
  let ground: GroundSnapshot[] = [];
  let cleared = false;
  let phase: 1 | 2 | undefined;
  let live: HeroCarry = C_ENTRY;
  let sec = 1500;
  let killSec = 0;
  let n = 0;
  const progress = (): RoomProgress => ({
    roomId: doc!.current.roomId, arrival: doc!.current.arrival, fromDoor: doc!.current.fromDoor, cleared, killedSpawns: [...killed],
    chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: doc!.current.visit, ...(phase !== undefined ? { bossPhase: phase } : {}),
  });
  // F's live checkpoint of the attached world (pulled at every run write).
  const source = (): ProfileWorldSource => ({
    ledger: () => ledger, hero: () => ({ level: 4, xp: 10 }), playSec: () => sec,
    runDoc: () => (doc ? recordRoom(doc, progress(), ground, live) : null),
  });
  const swap = (next: RunDoc): void => {
    doc = next;
    killed = [...next.current.killedSpawns];
    ground = next.ground.filter((g) => g.roomId === next.current.roomId);
    cleared = next.rooms.cleared.includes(next.current.roomId);
    phase = next.current.bossPhase;
    p.attachWorld(source());
  };
  const walk = (to: number): void => {
    const from = doc!.current.roomId;
    const e = LAYOUT.edges.find((x) => x.kind === 'door' && ((x.a === from && x.b === to) || (x.b === from && x.a === to)))!;
    cleared = true;
    swap(enterRoom(recordRoom(doc!, progress(), ground, live), to, 'door', e.id));
    p.checkpoint(doc, 'transition');
  };
  const take = (rarity: 'magic' | 'rare', source: 'kill' | 'boss'): void => {
    n++;
    p.lootSink().tryTakeItem(rollItem(new Rng(900 + n), {
      uid: `vigil${String(n).padStart(9, '0')}`, rarity, itemLevel: 5, source, areaId: 'ossuary', areaLevel: 5, heroLevel: 4, playSec: sec, baseId: 'kettle_hat', descent: 1, floor: 3,
    }));
  };
  const pump = (k: number) => (): void => { for (let i = 0; i < k; i++) p.pump(); };
  const ops: [Stage | null, () => void][] = [
    [null, () => { p.load(); }],
    [null, () => { const info = p.beginExpedition(1, V3, { floor: 3 }); ledger = cloneLedger(info.ledger); swap(info.doc); }], [null, pump(4)],
    ...[1, 2, 3, 4, 5, 6].flatMap((r): [Stage | null, () => void][] => [[null, () => walk(r)], [null, pump(5)]]),
    // Room 6: a kill with a pickup (its key rolled), then on to the antechamber.
    [null, () => { ledger!.rolledKeys.push(ossuarySpawnKey(ledger!.run, 1, 3, 6, 0)); killed.push(0); take('magic', 'kill'); p.lootSink().addCurrency('ash', 3); sec += 30; }],
    [null, () => walk(ANTE)], [null, pump(5)],
    // The arena: the usual transition, then phase 1's checkpoint (R6).
    [null, () => {
      cleared = true;
      swap(enterRoom(recordRoom(doc!, progress(), ground, live), ARENA, 'door', 11));
      phase = 1;
      doc = recordBossPhase(doc!, 1, live);
      p.checkpoint(doc, 'transition');
    }],
    // The fight goes on while the spread writes run: the pulled checkpoint's carry is the hero's live one.
    [null, () => { live = C_HURT1; sec += 10; }], ['arena', pump(5)],
    // The 50 % transition: phase 2 starts with the hero's carry of that moment ('bossPhase', frame-spread).
    [null, () => { live = C_P2; sec += 40; phase = 2; doc = recordBossPhase(recordRoom(doc!, progress(), ground, live), 2, live); }],
    ['bossPhaseQueued', () => { p.checkpoint(doc, 'bossPhase'); }], [null, () => { live = C_HURT1; }], ['bossPhase', pump(4)],
    // The app is hidden mid-fight (a phone call): the live checkpoint is flushed at once, its phase start kept.
    ['hidden', () => { live = C_HURT2; sec += 15; p.flushNow('hidden'); }],
    // A death in phase 2: the retry world stands in the arena at phase 2 with the phase carry (never the floor entry).
    [null, () => {
      sec += 25;
      live = carryOf({ lifeFrac: 0 });
      const dead = recordBossDeath(doc!, progress(), ground);
      p.noteDeath();
      ledger = p.runInfo().ledger;
      swap(dead);
      live = startCarryOf(dead);
      p.checkpoint(doc, 'transition');
    }], ['retry', pump(5)],
    // The kill: F books it, the loot burst rolls the Vigil key (first-kill bonus spent, Tears, a Rare), the room clears.
    [null, () => {
      sec += 85;
      killSec = sec;
      p.recordVigilKill(1, 85);
      ledger!.rolledKeys.push(ossuaryVigilKey(ledger!.run, 1));
      ledger!.vigilFirstKills.push(1);
      p.lootSink().addCurrency('tears', 2);
      p.lootSink().addCurrency('ash', 20);
      take('rare', 'boss');
      live = C_KILL;
      cleared = true;
      p.checkpoint(recordRoom(doc!, progress(), ground, live), 'roomClear');
    }], ['killed', pump(4)],
    ['victory', () => { p.endExpedition('victory', { ...emptyExpeditionStats(), roomsCleared: 8, floorsCleared: 1, deaths: 1, tears: 2, floorSec: [0, 0, sec - 1500] }); }],
  ];
  let oracle: Oracle = { held: [], ash: 0, tears: 0 };
  const record = (): void => { const v = p.view(); oracle = { held: heldUids(v), ash: v.wallet.ash, tears: v.wallet.tears }; };
  let hw = heroWrites();
  const step = (stage: Stage | null, op: () => void): void => {
    const before = storage.writes;
    op();
    if (oracle.held.length === 0) record();
    if (heroWrites() > hw) { record(); hw = heroWrites(); }
    if (stage) onStage?.(stage, p, before, killSec);
  };
  for (const [stage, op] of ops) step(stage, op);
  step(null, () => { p.flushNow('pagehide'); });
  return { oracle, final: p.view(), killSec };
}

/** A second app instance on the same storage (Continue after an app kill). */
function reload(storage: FaultyStorage | MemoryStorage): RealProfileService {
  const q = profile(storage, 1_766_000_000_500);
  q.load();
  return q;
}

describe('the Vigil session through the real ProfileService, reloaded at every stage (R6, R7, R9)', () => {
  it('resumes into the arena at the phase start with its phase carry; the kill and the victory persist', () => {
    const s = new FaultyStorage();
    const seen = new Set<Stage>();
    let heroId = '';
    vigilSession(s, (stage, p, writesBefore, killSec) => {
      seen.add(stage);
      heroId = p.view().heroId;
      const storedHero = (): HeroDoc => createHeroStore(heroId, { storage: s }).load()!;
      if (stage === 'bossPhaseQueued') {
        // SPEC §8.4: a gameplay safe point never writes in the frame that raised it.
        expect(s.writes).toBe(writesBefore);
        return;
      }
      const q = reload(s);
      const r = q.resumeExpedition?.(V3) ?? null;
      if (stage === 'victory') {
        expect(r).toBeNull();
        expect(createRunStore(heroId, { storage: s }).load()).toBeNull();
        expect(q.view().lastExpedition).toMatchObject({ end: 'victory', descent: 1, floorReached: 3, deaths: 1 });
        expect(q.view().progress).toMatchObject({ descentsUnlocked: 2, floorsCleared: 1 });
        // Descent II can start at once (the kill unlocked it).
        expect(q.beginExpedition(2, V3).descent).toBe(2);
        return;
      }
      expect(r!.kind).toBe('exact');
      const doc = r!.doc;
      const start = roomStartOf(doc, LAYOUT);
      expect(start.room.id).toBe(ARENA);
      expect([start.arrival, start.fromDoor]).toEqual(['door', 11]);
      if (stage === 'arena') {
        expect(doc.current).toMatchObject({ bossPhase: 1, phaseCarry: C_ENTRY });
        expect(start.bossPhase).toBe(1);
        expect(startCarryOf(doc)).toEqual(C_ENTRY);
      }
      if (stage === 'arena') expect(doc.carry).toEqual(C_HURT1);
      if (stage === 'bossPhase' || stage === 'hidden') expect(doc.carry).toEqual(stage === 'hidden' ? C_HURT2 : C_HURT1);
      if (stage === 'bossPhase' || stage === 'hidden' || stage === 'retry') {
        expect(doc.current).toMatchObject({ bossPhase: 2, phaseCarry: C_P2 });
        expect(start.bossPhase).toBe(2);
        expect(startCarryOf(doc)).toEqual(C_P2);
        // The world built from the checkpoint: its hero starts with the phase carry, power cooldowns imported (R9).
        const { w, hero } = makeDungeonWorld({ seed: 3, heroSpec: q.heroSpec(startCarryOf(doc)) });
        expect(hero!.health!.hp / hero!.health!.max).toBeCloseTo(0.55, 6);
        expect(hero!.player!.potionCharges).toBe(1);
        const clock = heroPowerClock(w, hero!);
        expect([clock.ready('relic0000001:penance', 8.4), clock.ready('relic0000001:penance', 8.5), clock.ready('relic0000002:lastRite', 29.9)]).toEqual([false, true, false]);
      }
      if (stage === 'bossPhase') {
        expect(doc.stats.deaths).toBe(0);
        expect(storedHero().ledger.attempt).toBe(0);
      }
      if (stage === 'retry') {
        // The retry: a new world of the arena (visit + 1), one death counted, the ledger's attempt + 1 (world.rng only).
        expect(doc.current.visit).toBe(2);
        expect(start.visit).toBe(2);
        expect([doc.stats.deaths, doc.floorStats.deaths]).toEqual([1, 1]);
        expect(storedHero().ledger.attempt).toBe(1);
        expect(storedHero().progress.deaths).toBe(1);
        expect(storedHero().progress.vigilKills).toEqual([]);
      }
      if (stage === 'killed') {
        // The kill is booked (hero first), the arena is cleared and its phase checkpoint is over.
        const h = storedHero();
        expect(h.progress).toMatchObject({ vigilKills: [1], descentsUnlocked: 2, floorsCleared: 1, deaths: 1 });
        expect(h.ledger.vigilFirstKills).toEqual([1]);
        expect(h.ledger.rolledKeys).toContain(ossuaryVigilKey(h.ledger.run, 1));
        expect(createAccountStore({ storage: s }).load()!.journal.bosses).toEqual({ [VIGIL_BOSS_ID]: { kills: 1, firstAtSec: killSec, bestSec: 85 } });
        expect(q.view().wallet).toMatchObject({ tears: 2, ash: 23 });
        expect(doc.rooms.cleared).toContain(ARENA);
        expect(doc.current.bossPhase).toBeUndefined();
        expect(start.bossPhase).toBeUndefined();
        expect(startCarryOf(doc)).toEqual(C_KILL);
      }
    });
    expect([...seen]).toEqual(['arena', 'bossPhaseQueued', 'bossPhase', 'hidden', 'retry', 'killed', 'victory']);
    // The banked wallet after the last flush: Tears once.
    expect(createAccountStore({ storage: s }).load()!.wallet).toMatchObject({ tears: 2, ash: 23 });
    expect(reload(s).view().wallet).toMatchObject({ tears: 2, ash: 23 });
  });
});

describe('Vigil kill booking across partial writes', () => {
  it.each([0, 1, 2, 3, 4])('can replay defeat after %i pumps of the boss checkpoint', pumps => {
    const storage = new FaultyStorage();
    const p = profile(storage);
    p.load();
    const { doc } = p.beginExpedition(1, V3, { floor: 3 });
    p.flushNow('pagehide');
    p.attachWorld({ ledger: () => null, hero: () => null, playSec: () => 180 });
    const first = p.recordVigilKill(1, 75);
    p.checkpoint(doc, 'bossPhase');
    for (let i = 0; i < pumps; i++) p.pump();
    const stored = () => createHeroStore(p.view().heroId, { storage }).load()!;
    const heroWasWritten = !!stored().lastVigilKill;
    expect(heroWasWritten).toBe(pumps >= 2);

    const q = reload(storage);
    q.resumeExpedition(V3);
    q.attachWorld({ ledger: () => null, hero: () => null, playSec: () => 200 });
    expect(q.recordVigilKill(1, 50)).toEqual(first);
    // Toggling the Vigil off after a partial checkpoint follows the old floor-3 gate.
    q.completeFloor(1, 3);
    q.flushNow('pagehide');
    expect(stored().progress).toMatchObject({ vigilKills: [1], floorsCleared: 1, descentsUnlocked: 2 });
    const account = createAccountStore({ storage }).load()!;
    expect(account.journal.bosses.vigil).toEqual({
      kills: 1, firstAtSec: heroWasWritten ? 180 : 200, bestSec: heroWasWritten ? 75 : 50,
    });
  });

  it('repairs the account after a successful hero write without replaying the defeated boss', () => {
    const storage = new FaultyStorage();
    const p = profile(storage);
    p.load();
    p.beginExpedition(1, V3, { floor: 3 });
    p.flushNow('pagehide');
    p.recordVigilKill(1, 70);
    storage.plan = { failKeys: /^hc\.account/ };
    expect(p.flushNow('pagehide')).toBe(false);
    expect(createAccountStore({ storage }).load()!.journal.bosses.vigil).toBeUndefined();
    storage.plan = {};
    const q = reload(storage);
    q.flushNow('pagehide');
    expect(createAccountStore({ storage }).load()!.journal.bosses.vigil).toMatchObject({ kills: 1, bestSec: 70 });
  });

  it('never publishes the journal before its kill is durable in the hero', () => {
    const storage = new FaultyStorage();
    const p = profile(storage);
    p.load();
    p.beginExpedition(1, V3, { floor: 3 });
    p.flushNow('pagehide');
    p.recordVigilKill(1, 70);
    storage.plan = { failKeys: /^hc\.hero\./ };
    expect(p.flushNow('pagehide')).toBe(false);
    expect(createAccountStore({ storage }).load()!.journal.bosses.vigil).toBeUndefined();
    storage.plan = {};
    expect(p.flushNow('pagehide')).toBe(true);
    expect(createAccountStore({ storage }).load()!.journal.bosses.vigil).toMatchObject({ kills: 1, bestSec: 70 });
  });
});

describe('the Vigil session killed after write k / one refusal at write k, for every k', () => {
  const clean = new FaultyStorage();
  const base = vigilSession(clean);
  const total = clean.writes;

  const check = (s: FaultyStorage, oracle: Oracle, label: string): void => {
    s.plan = {};
    const q = reload(s);
    const v = q.view();
    expect(heldUids(v), `${label}: items of the last hero write`).toEqual(oracle.held);
    expect([v.wallet.ash, v.wallet.tears], `${label}: currency (Tears included) counted once`).toEqual([oracle.ash, oracle.tears]);
    const heroId = v.heroId;
    const h = createHeroStore(heroId, { storage: s }).load();
    if (!h) return;
    // Vigil progress is consistent with itself: one kill unlocks Descent II and clears floor 3.
    expect([[], [1]], `${label}: vigilKills`).toContainEqual(h.progress.vigilKills);
    const k = h.progress.vigilKills[0] ?? 0;
    expect([h.progress.descentsUnlocked, h.progress.floorsCleared], `${label}: progress`).toEqual([1 + k, k]);
    expect(v.progress?.descentsUnlocked).toBe(1 + k);
    const run = createRunStore(heroId, { storage: s }).load();
    if (!run || run.run !== h.ledger.run || h.lastExpedition?.run === run.run) return;
    const keys = new Set(h.ledger.rolledKeys);
    for (const kk of [{ roomId: run.current.roomId, spawns: run.current.killedSpawns }, ...run.rooms.killed]) {
      for (const sp of kk.spawns) expect(keys.has(ossuarySpawnKey(run.run, run.descent, run.floor, kk.roomId, sp)), `${label}: kill ${kk.roomId}/${sp} key stored`).toBe(true);
    }
    // Destination first: a checkpoint that shows the Vigil broken stands beside a hero that booked the kill.
    if (run.rooms.cleared.includes(ARENA)) expect(k, `${label}: kill booked before the cleared arena`).toBe(1);
    // A checkpoint in the live arena always holds its phase and the carry of that phase's start.
    if (run.current.roomId === ARENA && !run.rooms.cleared.includes(ARENA)) {
      expect(run.current.bossPhase, `${label}: phase`).toBeDefined();
      expect(run.current.phaseCarry, `${label}: phase carry`).toEqual(run.current.bossPhase === 2 ? C_P2 : C_ENTRY);
    }
    const r = q.resumeExpedition?.(V3);
    expect(r?.kind, label).toBe('exact');
    expect(roomStartOf(r!.doc, LAYOUT).bossPhase).toBe(r!.doc.current.bossPhase);
  };

  it('the clean session reloads to its final state', () => {
    expect(total).toBeGreaterThanOrEqual(25);
    check(clean, base.oracle, 'no fault');
    const v = reload(clean).view();
    expect(heldUids(v)).toEqual(heldUids(base.final));
    expect(v.wallet).toEqual(base.final.wallet);
    expect(v.wallet.tears).toBe(2);
  });

  it('dies after write k, for every k', () => {
    for (let k = 0; k <= total; k++) {
      const s = new FaultyStorage({ failAfterWrites: k });
      const { oracle } = vigilSession(s);
      check(s, oracle, `die after write ${k}`);
    }
  });

  it('one transient refusal at write k, for every k: later safe points retry and the victory lands', () => {
    for (let k = 1; k <= total + 2; k++) {
      const s = new TransientStorage(k);
      const { oracle, final } = vigilSession(s);
      check(s, oracle, `transient refusal at write ${k}`);
      const v = reload(s).view();
      expect(v.wallet, `refusal ${k}: final wallet`).toEqual(final.wallet);
      expect(v.progress, `refusal ${k}: final progress`).toMatchObject({ descentsUnlocked: 2, floorsCleared: 1 });
    }
  });
});

// ───────────────────────────── the ledger, firsts, named items and Tears ─────────────────────────────

describe('every Inc 3 ledger field reaches storage on its own (pity, anchors, first kills, named finds; SPEC §4.5–4.6)', () => {
  type Mutation = [string, (l: LootLedger) => void];
  const MUTATIONS: Mutation[] = [
    ['rollsSinceLegendary', (l) => { l.rollsSinceLegendary += 7; }],
    ['legendaries', (l) => { l.legendaries += 1; }],
    ['mythics', (l) => { l.mythics += 1; }],
    ['pityForced', (l) => { l.pityForced += 1; }],
    ['anchors.interestingRare', (l) => { l.anchors.interestingRare = true; }],
    ['anchors.firstLegendary', (l) => { l.anchors.firstLegendary = true; }],
    ['anchors.essential2h', (l) => { l.anchors.essential2h = true; }],
    ['anchorFired.rare', (l) => { l.anchorFired.rare = true; }],
    ['anchorFired.legendary', (l) => { l.anchorFired.legendary = true; }],
    ['vigilFirstKills', (l) => { l.vigilFirstKills.push(2); }],
    ['namedFound', (l) => { l.namedFound.push('penitents_coil'); }],
    ['mythicEligibleSec', (l) => { l.mythicEligibleSec += 12.5; }],
    ['rolledKeys', (l) => { l.rolledKeys.push('o:1:d1:f3:vigil'); }],
  ];

  it.each(MUTATIONS)('%s alone: the next pagehide flush writes it, and a reload holds it', (_name, mutate) => {
    const m = new MemoryStorage();
    const p = createProfileService({ storage: m, now: () => 0, clock: () => 0, seed: () => 31 });
    p.load();
    const info = p.beginRun('ossuary', 5);
    const ledger = cloneLedger(info.ledger);
    p.attachWorld({ ledger: () => ledger, hero: () => null });
    p.flushNow('pagehide');
    const heroId = p.view().heroId;
    const before = createHeroStore(heroId, { storage: m }).load()!.ledger;
    expect(before).toEqual(ledger);
    mutate(ledger);
    expect(p.flushNow('pagehide')).toBe(true);
    const after = createHeroStore(heroId, { storage: m }).load()!.ledger;
    expect(after).toEqual(ledger);
    expect(after).not.toEqual(before);
    const q = createProfileService({ storage: m, seed: () => 31 });
    q.load();
    expect(q.runInfo().ledger).toEqual(ledger);
  });
});

describe('HeroDoc.firsts.legendary, journal.named and Tears at pickups (SPEC §4.6, §4.13, §7.10, §4.1 Tears)', () => {
  it('a revealed Legendary records firsts.legendary at the live playSec (mode ossuary); a later Mythic does not move it; both are journalled', () => {
    const m = new MemoryStorage();
    const p = createProfileService({ storage: m, now: () => 0, clock: () => 0, seed: () => 32 });
    p.load();
    p.beginRun('ossuary', 5);
    let sec = 3120;
    p.attachWorld({ ledger: () => null, hero: () => ({ level: 9, xp: 0 }), playSec: () => sec });
    const coil = sampleNamedItem(SAMPLE_NAMED_NAMES.find((n) => sampleNamedItem(n).rarity === 'legendary')!);
    const mythic = sampleNamedItem(SAMPLE_NAMED_NAMES.find((n) => sampleNamedItem(n).rarity === 'mythic')!);
    expect(p.lootSink().tryTakeItem(coil)).toBe(true);
    sec = 9000;
    expect(p.lootSink().tryTakeItem(mythic)).toBe(true);
    p.lootSink().addCurrency('tears', 2);
    p.flushNow('pagehide');
    const q = createProfileService({ storage: m, seed: () => 32 });
    q.load();
    expect(q.firsts?.()).toMatchObject({ legendary: { sec: 3120, mode: 'ossuary' } });
    const heroId = q.view().heroId;
    const stored = createHeroStore(heroId, { storage: m }).load()!;
    expect(stored.firsts.legendary).toEqual({ sec: 3120, mode: 'ossuary' });
    expect(stored.bag.filter(Boolean).map((i) => [i!.namedId, i!.veiled, i!.powerRolls])).toEqual([[coil.namedId, false, coil.powerRolls], [mythic.namedId, false, mythic.powerRolls]]);
    const journal = createAccountStore({ storage: m }).load()!.journal;
    expect(journal.named).toEqual({ [coil.namedId!]: 1, [mythic.namedId!]: 1 });
    expect(journal.bases[coil.baseId]).toBe(1);
    expect(q.view().wallet.tears).toBe(2);
  });

  it('a rescued veiled relic (a stale checkpoint\'s ground) is revealed in `recovered` and journalled; firsts stay pickup times', () => {
    const m = new MemoryStorage();
    const p = createProfileService({ storage: m, now: () => 0, clock: () => 0, seed: () => 33, dungeon: vigilDungeon() });
    p.load();
    const info = p.beginExpedition(1, V3, { floor: 3 });
    const relic = veiledNamedItem(SAMPLE_NAMED_NAMES[0]);
    expect(relic.veiled).toBe(true);
    const doc: RunDoc = { ...enterRoom(info.doc, 1, 'door', 0), ground: [{ item: relic, x: 20.5, y: 9.5, roomId: 1 }] };
    p.checkpoint(doc, 'menu');
    // The veiled relic survives the checkpoint's sanitizer as it is (veiled, its rolls).
    expect(createRunStore(p.view().heroId, { storage: m }).load()!.ground[0].item).toEqual(relic);
    // A courtyard run makes that checkpoint stale; the next expedition rescues its ground.
    p.beginRun('courtyard');
    p.savePoint('runEnd');
    const r = p.beginExpedition(1, V3);
    expect(r.rescue).toEqual({ rescued: 1, lost: 0 });
    const got = p.view().recovered.find((i) => i.uid === relic.uid)!;
    expect(got).toEqual({ ...relic, veiled: false });
    p.flushNow('pagehide');
    expect(createAccountStore({ storage: m }).load()!.journal.named).toEqual({ [relic.namedId!]: 1 });
    expect(p.firsts?.().legendary).toBeUndefined();
  });
});

describe('named items through every sanitizer (no schema change: powerRolls, namedId, veiled are ItemInstance v1 fields)', () => {
  it('all 15 named items round-trip sanitizeItem, the hero store (bag, worn, recovered) and the checkpoint ground (veiled)', () => {
    for (const it of sampleNamedItems()) {
      expect(sanitizeItem(JSON.parse(JSON.stringify(it))), it.namedId).toEqual(it);
      const veiled = { ...it, veiled: true };
      expect(sanitizeItem(JSON.parse(JSON.stringify(veiled))), `${it.namedId} veiled`).toEqual(veiled);
    }
    const items = sampleNamedItems();
    const m = new MemoryStorage();
    const p = createProfileService({ storage: m, now: () => 0, clock: () => 0, seed: () => 34 });
    p.load();
    p.savePoint('menu');
    const heroId = p.view().heroId;
    const stored = createHeroStore(heroId, { storage: m }).load()!;
    const doc: HeroDoc = { ...stored, bag: [...items.slice(0, 12), ...stored.bag.slice(12)], recovered: items.slice(12), equipped: { ...stored.equipped, ring2: items[0] } };
    expect(sanitizeHeroDoc(JSON.parse(JSON.stringify(doc)), heroId)).toEqual(doc);
    const run = { ...vigilSessionDocOnGround(), ground: items.map((item, i) => ({ item: { ...item, veiled: true }, x: 60 + i, y: 66.5, roomId: ARENA })) };
    expect(sanitizeRunDoc(JSON.parse(JSON.stringify(run)))!.ground).toEqual(run.ground);
  });

  it('power rolls are repaired: non-finite values dropped, a non-object removed; unknown keys kept', () => {
    const it = sampleNamedItem(SAMPLE_NAMED_NAMES[0]);
    const key = Object.keys(it.powerRolls!)[0];
    const bad = { ...JSON.parse(JSON.stringify(it)), powerRolls: { ...it.powerRolls, [key]: 'x', fromLater: 3, nan: null } };
    expect(sanitizeItem(bad)!.powerRolls).toEqual({ ...Object.fromEntries(Object.entries(it.powerRolls!).filter(([k]) => k !== key)), fromLater: 3 });
    expect('powerRolls' in sanitizeItem({ ...JSON.parse(JSON.stringify(it)), powerRolls: 7 })!).toBe(false);
    // A non-named item never gains the field.
    expect('powerRolls' in sanitizeItem(JSON.parse(JSON.stringify(rollItem(new Rng(5), { uid: 'plainitem00001', rarity: 'magic', itemLevel: 3, source: 'kill', areaId: 'ossuary', areaLevel: 3, heroLevel: 3, playSec: 0 }))))!).toBe(false);
  });
});

/** A RunDoc standing in the arena (a vehicle for ground items in the sanitizer check). */
function vigilSessionDocOnGround(): RunDoc {
  const d = vigilDungeon();
  const p = createProfileService({ storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 35, dungeon: d });
  p.load();
  const info = p.beginExpedition(1, V3, { floor: 3 });
  return recordBossPhase(enterRoom(info.doc, ARENA, 'door', 11), 1, C_ENTRY);
}
