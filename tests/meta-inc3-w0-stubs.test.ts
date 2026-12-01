/**
 * Inc 3 W0 delta, stream C (M2_PLAN §4.3 C; SPEC §5.6, §6.12, §8.2, §8.3, §8.5; docs/M2_INC3_HANDOFF.md). Seeded by the
 * lead; OWNER: stream C. Pins every documented default C works from in Inc 3 — when you replace a stub, edit only this
 * file:
 *  - FINAL save shapes (no schema change, no version bump: every Inc 3 field already exists, as built in Inc 1–2): the
 *    ledger's pity / anchor / first-kill / named fields and HeroDoc.firsts (HeroDoc v1), Martyr's Tears in the wallet and
 *    journal.bosses (AccountDoc v1), RunDoc.current.bossPhase / phaseCarry and HeroCarry.powerCooldowns (RunDoc v1);
 *  - the PowerClock carry seam: `heroCarry` takes the hero's clock export (sim/items/powers/clock.ts);
 *  - W0 bodies of the Vigil ops in meta/expedition.ts: `recordBossPhase`, `recordBossDeath`, `vigilKillProgress`;
 *    REFINED by C in Inc 3 (cases below): phases only advance, a death retries in the room the folded checkpoint is in
 *    (a floor world's too), a cleared arena drops its phase state, `startCarryOf`, `withoutVigil` (the kill switch with a
 *    checkpoint inside the arena), non-finite Descents read as I;
 *  - `ProfileService.recordVigilKill`: was an OPTIONAL member the real service did not implement (the W0 stub case);
 *    C implemented it in Inc 3 — the case below now pins the real booking (F feature-detects it; the whole service flow
 *    with crashes and reloads is tests/persist-vigil.test.ts);
 *  - DECISION R1 (GEN_VERSION): the frozen Inc 2 floor-3 save tests/fixtures/saves/inc2/profile-floor3.json resumes 'exact'
 *    while GEN_VERSION is 1 and 'shifted' once B bumps it — regenerated at floor 3's entry, its ground moved to `recovered`,
 *    nothing else lost (SPEC §8.5 "restarts at its entry; nothing you carry is lost"). Frozen: never re-write it.
 *    Writer: HC_SAVES_OUT_INC2_FLOOR3=tests/fixtures/saves/inc2/profile-floor3.json npx vitest run tests/meta-inc3-w0-stubs.test.ts
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import { SHIFTED_NOTICE } from '../src/content/dungeons/ossuary/descents';
import { vigilFallbackLayout } from '../src/content/dungeons/ossuary/fallback';
import {
  completeFloorProgress, emptyExpeditionStats, enterRoom, recordBossDeath, recordBossPhase, recordRoom, roomStartOf, startCarryOf, vigilKillProgress,
  vigilKillsOn, withoutVigil,
} from '../src/meta/expedition';
import { newHeroDoc } from '../src/meta/profile';
import type { HeroDoc, RunDoc } from '../src/meta/types';
import { createAccountStore, sanitizeAccountDoc } from '../src/persist/account';
import { createHeroStore, sanitizeHeroDoc } from '../src/persist/hero';
import { createRunStore, sanitizeRunDoc } from '../src/persist/run';
import { MemoryStorage } from '../src/persist/storage';
import { GEN_VERSION, VIGIL_GEN_VERSION, dungeonVersions, generateFloor } from '../src/sim/dungeon/generate';
import { ossuarySpawnKey } from '../src/sim/dungeon/keys';
import type { RoomProgress } from '../src/sim/dungeon/types';
import { createHero, heroCarry } from '../src/sim/hero/create';
import type { HeroCarry } from '../src/sim/hero/types';
import { heroPowerClock } from '../src/sim/items/powers/clock';
import { rollItem } from '../src/sim/items/roll';
import { cloneLedger } from '../src/sim/loot/ledger';
import { World } from '../src/sim/world';
import { vigilFixtureLayout } from './fixtures/layouts';
import { sampleRunDoc } from './fixtures/runDoc';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { env, fs, path, REPO_ROOT } from './helpers/node';

const carry = (o: Partial<HeroCarry> = {}): HeroCarry => ({
  lifeFrac: 0.6, rage: 30, potions: 2, potionFill: 0.25, dodgeCharges: 1, dodgeRecharge: 0.4, slotCooldowns: [0, 2, 0], powerCooldowns: { 'u1:penance': 3.5 }, ...o,
});

/** A RunDoc whose current room is the Vigil arena (13) of the authored Vigil floor, entered from the antechamber (door 11). */
function arenaDoc(): RunDoc {
  const l = vigilFixtureLayout();
  const base = sampleRunDoc();
  const doc: RunDoc = { ...base, floor: 3, genVersion: 2, rooms: { ...base.rooms, cleared: [0, 1, 2, 3, 4, 5, 6, 7], visited: [0, 1, 2, 3, 4, 5, 6, 7], killed: [] } };
  return enterRoom(doc, l.boss!, 'door', 11);
}

const arenaProgress = (o: Partial<RoomProgress> = {}): RoomProgress => ({
  roomId: 13, arrival: 'door', fromDoor: 11, cleared: false, killedSpawns: [], chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: 1, ...o,
});

describe('Vigil RunDoc ops (meta/expedition.ts; W0 bodies C refines)', () => {
  it('recordBossPhase: current.bossPhase and a copy of the phase-start carry; RunDoc.carry untouched', () => {
    const doc = arenaDoc();
    const c = carry();
    const next = recordBossPhase(doc, 2, c);
    expect(next.current).toMatchObject({ roomId: 13, bossPhase: 2, phaseCarry: c });
    expect(next.current.phaseCarry).not.toBe(c);
    expect(next.current.phaseCarry!.powerCooldowns).not.toBe(c.powerCooldowns);
    expect(next.carry).toEqual(doc.carry);
    expect(doc.current.bossPhase).toBeUndefined();
  });

  it('recordBossDeath: the hero retries in the arena at the phase reached with the phase carry (never the floor entry); deaths + 1', () => {
    const l = vigilFixtureLayout();
    const doc = recordBossPhase(arenaDoc(), 1, carry({ lifeFrac: 1 }));
    const dead = recordBossDeath(doc, arenaProgress({ bossPhase: 2 }), []);
    expect(dead.current).toMatchObject({ roomId: 13, arrival: 'door', fromDoor: 11, bossPhase: 2, phaseCarry: carry({ lifeFrac: 1 }) });
    expect(dead.current.visit).toBe(doc.current.visit + 1);
    expect([dead.stats.deaths, dead.floorStats.deaths]).toEqual([doc.stats.deaths + 1, doc.floorStats.deaths + 1]);
    expect(roomStartOf(dead, l)).toMatchObject({ room: { id: 13 }, bossPhase: 2, arrival: 'door', fromDoor: 11, visit: dead.current.visit });
    // No phase reported and none saved: phase 1, the doc's carry as the phase carry.
    const fresh = recordBossDeath(arenaDoc(), arenaProgress(), []);
    expect(fresh.current.bossPhase).toBe(1);
    expect(fresh.current.phaseCarry).toEqual(arenaDoc().carry);
  });

  it('vigilKillProgress: vigilKills[d − 1] + 1 (zero-filled), floor 3 cleared, the next Descent unlocked (≤ 5)', () => {
    const h = newHeroDoc('h1', 7, 0);
    const a = vigilKillProgress(h, 2);
    expect(a.progress).toMatchObject({ vigilKills: [0, 1], floorsCleared: h.progress.floorsCleared + 1, descentsUnlocked: 3 });
    const b = vigilKillProgress(vigilKillProgress(a, 2), 5);
    expect(b.progress).toMatchObject({ vigilKills: [0, 2, 0, 0, 1], descentsUnlocked: 5 });
    expect(h.progress.vigilKills).toEqual([]);
  });
});

describe('Vigil RunDoc ops: C\'s Inc 3 refinements (SPEC §5.6, §6.12 "Checkpoint")', () => {
  it('recordBossPhase: phases only advance — a repeated arena-entry call after a retry or resume at phase 2 changes nothing', () => {
    const p2 = recordBossPhase(recordBossPhase(arenaDoc(), 1, carry({ lifeFrac: 1 })), 2, carry({ lifeFrac: 0.4 }));
    expect(recordBossPhase(p2, 1, carry({ lifeFrac: 1 }))).toBe(p2);
    // The same phase again replaces the carry (a retry's world starts with that carry anyway).
    expect(recordBossPhase(p2, 2, carry({ lifeFrac: 0.3 })).current.phaseCarry!.lifeFrac).toBe(0.3);
  });

  it('recordBossDeath: the phase reached is the higher of the world\'s and the saved one; the saved phase carry is kept', () => {
    const doc = recordBossPhase(arenaDoc(), 2, carry({ lifeFrac: 0.5 }));
    // A world that (wrongly) reports phase 1 cannot put the Vigil back to full life.
    const dead = recordBossDeath(doc, arenaProgress({ bossPhase: 1 }), []);
    expect(dead.current).toMatchObject({ roomId: 13, bossPhase: 2, phaseCarry: carry({ lifeFrac: 0.5 }) });
    // Kills and ground of the arena stay (the room of death keeps them).
    const drop = { ...sampleRunDoc().ground[0].item, uid: 'arenadrop00001' };
    const g = recordBossDeath(doc, arenaProgress({ bossPhase: 2, killedSpawns: [0] }), [{ item: drop, x: 65, y: 67, roomId: 13 }]);
    expect(g.current.killedSpawns).toEqual([0]);
    expect(g.ground.map((x) => x.roomId)).toContain(13);
  });

  it('recordBossDeath in a FLOOR world: the retry is in the room the hero died in (the folded checkpoint\'s), not the doc\'s lagging room', () => {
    const l = vigilFixtureLayout();
    // The floor world's committed doc still stands in the antechamber; the hero crossed the arena door inside that world.
    const ante = enterRoom(arenaDoc(), l.antechamber!, 'door', 6);
    const p = arenaProgress({ presentation: 'floor', bossPhase: 1 });
    const dead = recordBossDeath(ante, p, []);
    expect(dead.current).toMatchObject({ roomId: 13, arrival: 'door', fromDoor: 11, bossPhase: 1 });
    expect(dead.current.phaseCarry).toEqual(ante.carry);
    expect(roomStartOf(dead, l)).toMatchObject({ room: { id: 13 }, bossPhase: 1, arrival: 'door', fromDoor: 11 });
  });

  it('the arena cleared (the Vigil broken) ends its phase checkpoint: recordRoom drops it, roomStartOf gives none, startCarryOf is RunDoc.carry', () => {
    const l = vigilFixtureLayout();
    const doc = recordBossPhase(arenaDoc(), 2, carry({ lifeFrac: 0.5 }));
    expect(startCarryOf(doc)).toEqual(carry({ lifeFrac: 0.5 }));
    expect(startCarryOf(doc)).not.toBe(doc.current.phaseCarry);
    const live = carry({ lifeFrac: 0.2, potions: 0 });
    const won = recordRoom(doc, arenaProgress({ cleared: true, bossPhase: 2 }), [], live);
    expect(won.current.bossPhase).toBeUndefined();
    expect(won.current.phaseCarry).toBeUndefined();
    expect(roomStartOf(won, l)).toMatchObject({ room: { id: 13 }, cleared: true });
    expect(roomStartOf(won, l).bossPhase).toBeUndefined();
    expect(startCarryOf(won)).toEqual(live);
    // A defensive check of roomStartOf alone: a cleared arena never starts a fight, whatever the doc holds.
    const odd: RunDoc = { ...doc, rooms: { ...doc.rooms, cleared: [...doc.rooms.cleared, 13] } };
    expect(roomStartOf(odd, l).bossPhase).toBeUndefined();
    // A death after the kill re-enters the cleared arena without a phase.
    const late = recordBossDeath(won, arenaProgress({ cleared: true }), []);
    expect(late.current).toMatchObject({ roomId: 13, arrival: 'door', fromDoor: 11 });
    expect(late.current.bossPhase).toBeUndefined();
    expect(startCarryOf(late)).toEqual(live);
  });

  it('withoutVigil (the `vigil` kill switch, R3): a checkpoint inside the arena moves to the antechamber through the arena door, phase dropped', () => {
    const l = vigilFixtureLayout();
    const doc = recordBossPhase(recordBossPhase(arenaDoc(), 1, carry({ lifeFrac: 1 })), 2, carry({ lifeFrac: 0.45 }));
    const out = withoutVigil(doc, l);
    expect(out.current).toMatchObject({ roomId: l.antechamber!, arrival: 'door', fromDoor: 11, killedSpawns: [] });
    expect(out.current.bossPhase).toBeUndefined();
    expect(out.carry).toEqual(carry({ lifeFrac: 0.45 }));
    expect([out.stats, out.ground, out.rooms.cleared]).toEqual([doc.stats, doc.ground, doc.rooms.cleared]);
    expect(roomStartOf(out, l)).toMatchObject({ room: { id: l.antechamber! }, arrival: 'door', fromDoor: 11 });
    // Anywhere else (or a floor without an arena) it is the doc itself.
    const ante = enterRoom(arenaDoc(), l.antechamber!, 'door', 11);
    expect(withoutVigil(ante, l)).toBe(ante);
    expect(withoutVigil(doc, { ...l, boss: null })).toBe(doc);
  });

  it('a non-finite Descent never reaches the saved progress (reads as Descent I); vigilKills stays positional', () => {
    const h = newHeroDoc('h3', 9, 0);
    expect(vigilKillProgress(h, Number.NaN).progress).toMatchObject({ vigilKills: [1], descentsUnlocked: 2 });
    expect(completeFloorProgress(h, Number.NaN, 3).progress.descentsUnlocked).toBe(2);
    const holey: HeroDoc = { ...h, progress: { ...h.progress, vigilKills: [2, Number.NaN, 1] } };
    expect(vigilKillProgress(holey, 2).progress.vigilKills).toEqual([2, 1, 1]);
    expect([vigilKillsOn(holey, 1), vigilKillsOn(holey, 2), vigilKillsOn(holey, 3), vigilKillsOn(holey, 4)]).toEqual([2, 0, 1, 0]);
    // The sanitizer repairs a bad entry in place (index = Descent − 1), never shifting the later Descents.
    const back = sanitizeHeroDoc({ ...JSON.parse(JSON.stringify(h)), progress: { ...h.progress, vigilKills: [1, null, 'x', -2, 3.7] } }, 'h3')!;
    expect(back.progress.vigilKills).toEqual([1, 0, 0, 0, 3]);
  });
});

describe('Inc 3 save shapes are FINAL in v1 (no migration needed)', () => {
  it('RunDoc v1 keeps bossPhase, phaseCarry and the power cooldowns through the sanitizer', () => {
    const doc = recordBossPhase(arenaDoc(), 2, carry({ powerCooldowns: { 'u1:penance': 3.5, 'u2:lastRite': 88 } }));
    const back = sanitizeRunDoc(JSON.parse(JSON.stringify(doc)))!;
    expect(back.current).toMatchObject({ bossPhase: 2, phaseCarry: { powerCooldowns: { 'u1:penance': 3.5, 'u2:lastRite': 88 } } });
    expect(back.carry.powerCooldowns).toEqual(doc.carry.powerCooldowns);
  });

  it('HeroDoc v1 keeps the pity / anchor / first-kill / named ledger fields and the Legendary first; AccountDoc v1 keeps Tears and journal.bosses', () => {
    const h: HeroDoc = newHeroDoc('h2', 11, 0);
    h.ledger = { ...cloneLedger(h.ledger), rollsSinceLegendary: 211, legendaries: 1, mythics: 0, pityForced: 1,
      anchors: { interestingRare: true, firstLegendary: true, essential2h: false }, anchorFired: { rare: true, legendary: true },
      vigilFirstKills: [1, 2], namedFound: ['penitents_coil'], mythicEligibleSec: 120 };
    h.firsts = { legendary: { sec: 3120, mode: 'ossuary' } };
    h.progress = { ...h.progress, vigilKills: [1, 1], descentsUnlocked: 3 };
    const back = sanitizeHeroDoc(JSON.parse(JSON.stringify(h)), 'h2')!;
    expect(back.ledger).toEqual(h.ledger);
    expect(back.firsts).toEqual(h.firsts);
    expect(back.progress).toEqual(h.progress);
    const acc = { ...createAccountStore({ storage: new MemoryStorage() }).load() };
    const a = { ...acc, wallet: { ash: 10, embers: 2, tears: 2 }, journal: { ...acc.journal, bosses: { vigil: { kills: 3, firstAtSec: 960, bestSec: 71.5 } } } };
    const aBack = sanitizeAccountDoc(JSON.parse(JSON.stringify(a)))!;
    expect(aBack.wallet.tears).toBe(2);
    expect(aBack.journal.bosses).toEqual({ vigil: { kills: 3, firstAtSec: 960, bestSec: 71.5 } });
  });

  it('a power cooldown armed in one world arrives in the next through HeroCarry (the PowerClock carry seam)', () => {
    const a = makeChamberWorld();
    heroPowerClock(a.w, a.hero!).arm('u1:penance', a.w.time, 8);
    const c = heroCarry(a.w, a.hero!);
    expect(c.powerCooldowns).toEqual({ 'u1:penance': 8 });
    const saved = sanitizeRunDoc(JSON.parse(JSON.stringify({ ...sampleRunDoc(), carry: c })))!.carry;
    const w2 = new World(a.w.map, 2);
    const hero2 = createHero(w2, { x: 3, y: 3 }, { heroId: 'h', level: 1, xp: 0, equipped: {}, carry: saved });
    const clock2 = heroPowerClock(w2, hero2);
    expect([clock2.ready('u1:penance', 7.9), clock2.ready('u1:penance', 8)]).toEqual([false, true]);
  });

  it('the carried cooldowns decay by the world\'s time where a clock runs; without a clock they are carried unchanged (R9)', () => {
    const a = makeChamberWorld();
    const clock = heroPowerClock(a.w, a.hero!);
    clock.arm('u1:penance', 0, 8);
    clock.arm('u2:toll', 0, 2);
    a.w.time = 3;
    // At w.time 3: 5 s left on the first, the second has run out and is not carried.
    expect(heroCarry(a.w, a.hero!).powerCooldowns).toEqual({ 'u1:penance': 5 });
    // A world that never made a clock (no named item worn) passes the carried map on as it came in.
    const b = makeChamberWorld({ heroSpec: { carry: { ...carry(), powerCooldowns: { 'u1:penance': 5, 'u3:rite': 12 } } } });
    b.w.time = 40;
    expect(heroCarry(b.w, b.hero!).powerCooldowns).toEqual({ 'u1:penance': 5, 'u3:rite': 12 });
  });

  it('ProfileService.recordVigilKill (C, Inc 3; was the W0 stub): HeroDoc progress + journal.bosses, once per expedition, nothing written', () => {
    const m = new MemoryStorage();
    let sec = 0;
    const p = createProfileService({ storage: m, now: () => 0, clock: () => 0, seed: () => 5 });
    p.load();
    expect(typeof p.recordVigilKill).toBe('function');
    p.savePoint('menu');
    const heroId = p.view().heroId;
    const stored = (): HeroDoc => createHeroStore(heroId, { storage: m }).load()!;
    const journal = () => createAccountStore({ storage: m }).load()!.journal.bosses;
    // Descent I, first kill ever: the live playSec (the attached world's) is the journal's firstAtSec.
    p.beginRun('ossuary');
    p.attachWorld({ ledger: () => null, hero: () => null, playSec: () => sec });
    sec = 960.5;
    expect(p.recordVigilKill(1, 92.25)).toEqual({ descentsUnlocked: 2, firstOnDescent: true, firstEver: true });
    // Booked in memory only: F's safe point writes it.
    expect(stored().progress.vigilKills).toEqual([]);
    expect(p.view().progress).toMatchObject({ descentsUnlocked: 2, floorsCleared: 1 });
    // The same expedition again (a repeated 'defeated' event): nothing booked twice.
    expect(p.recordVigilKill(1, 50)).toEqual({ descentsUnlocked: 2, firstOnDescent: true, firstEver: true });
    p.savePoint('runEnd');
    expect(stored().progress).toMatchObject({ vigilKills: [1], descentsUnlocked: 2, floorsCleared: 1 });
    expect(journal()).toEqual({ vigil: { kills: 1, firstAtSec: 960.5, bestSec: 92.25 } });
    // A later expedition on Descent I: not the first on it, a faster fight is the best.
    p.beginRun('ossuary');
    sec = 2000;
    expect(p.recordVigilKill(1, 71.5)).toEqual({ descentsUnlocked: 2, firstOnDescent: false, firstEver: false });
    // Then Descent II: the first there unlocks III; a fight time that is not a number > 0 leaves the best alone.
    p.beginRun('ossuary');
    expect(p.recordVigilKill(2, Number.NaN)).toEqual({ descentsUnlocked: 3, firstOnDescent: true, firstEver: false });
    p.flushNow('pagehide');
    expect(stored().progress).toMatchObject({ vigilKills: [2, 1], descentsUnlocked: 3, floorsCleared: 3 });
    expect(journal()).toEqual({ vigil: { kills: 3, firstAtSec: 960.5, bestSec: 71.5 } });
    // The in-memory debug hero books the same but writes nothing.
    const d = createProfileService({ mode: 'debug', now: () => 0, clock: () => 0, seed: () => 6 });
    d.load();
    expect(d.recordVigilKill(5, 80)).toEqual({ descentsUnlocked: 5, firstOnDescent: true, firstEver: true });
    expect(d.view().progress).toMatchObject({ descentsUnlocked: 5 });
  });
});

// ───────────────────────────── the GEN_VERSION migration (decision R1) ─────────────────────────────

const FLOOR3 = path.join(REPO_ROOT, 'tests/fixtures/saves/inc2/profile-floor3.json');

/** A typical Inc 2 profile saved mid floor 3 of Descent I on the REAL Inc 2 dungeon (GEN_VERSION 1): Rare+ ground left. */
function floor3Profile(storage: MemoryStorage) {
  const p = createProfileService({ storage, now: () => 1_765_300_000_000, clock: () => 0, seed: () => 20261210 });
  p.load();
  const real = dungeonVersions();
  const info = p.beginExpedition(1, real, { floor: 3 });
  const ledger = cloneLedger(info.ledger);
  let doc: RunDoc = info.doc;
  p.attachWorld({ ledger: () => ledger, hero: () => ({ level: 4, xp: 120 }), runDoc: () => doc });
  const layout = generateFloor(info.runSeed, 1, 3);
  const entry = layout.rooms.find((r) => r.id === layout.entry)!;
  const door = entry.doors[0];
  const room = layout.rooms.find((r) => r.id === door.to)!;
  const c = carry({ powerCooldowns: {} });
  const prog = (roomId: number, killed: number[], cleared: boolean, fromDoor: number | null): RoomProgress => ({
    roomId, arrival: fromDoor === null ? 'entry' : 'door', fromDoor, cleared, killedSpawns: killed, chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: 1,
  });
  doc = enterRoom(recordRoom(doc, prog(entry.id, [], true, null), [], c), room.id, 'door', door.id);
  p.checkpoint(doc, 'transition');
  for (let i = 0; i < 4; i++) p.pump();
  ledger.rolledKeys.push(ossuarySpawnKey(info.run, 1, 3, room.id, 0));
  p.lootSink().tryTakeItem(rollItem(new Rng(301), { uid: 'inc2floor3b001', rarity: 'magic', itemLevel: 5, source: 'kill', areaId: 'ossuary', areaLevel: 4, heroLevel: 4, playSec: 1400, baseId: 'girdle', descent: 1, floor: 3 }));
  p.lootSink().addCurrency('ash', 55);
  const rare = rollItem(new Rng(302), { uid: 'inc2floor3g001', rarity: 'rare', itemLevel: 5, source: 'kill', areaId: 'ossuary', areaLevel: 4, heroLevel: 4, playSec: 1450, baseId: 'kettle_hat', descent: 1, floor: 3 });
  const spot = room.spawns[0].pos;
  doc = recordRoom(doc, prog(room.id, [0], false, door.id), [{ item: rare, x: spot.x, y: spot.y, roomId: room.id }], c);
  p.checkpoint(doc, 'roomClear');
  for (let i = 0; i < 4; i++) p.pump();
  p.flushNow('pagehide');
  return p;
}

const heldUids = (h: { equipped: Partial<Record<string, { uid: string }>>; bag: readonly ({ uid: string } | null)[]; recovered: readonly { uid: string }[] }): string[] =>
  [...Object.values(h.equipped), ...h.bag, ...h.recovered].filter((i): i is { uid: string } => !!i).map((i) => i.uid).sort();

describe('GEN_VERSION 2 and a saved Inc 2 floor 3 (decision R1; SPEC §6.1, §8.5)', () => {
  it.runIf(!!env.HC_SAVES_OUT_INC2_FLOOR3)('writes the frozen Inc 2 floor-3 profile (tests/fixtures/saves/inc2/profile-floor3.json)', () => {
    const m = new MemoryStorage();
    const p = floor3Profile(m);
    const heroId = p.view().heroId;
    const keys = ['hc.account.a', 'hc.account.b', `hc.hero.${heroId}.a`, `hc.hero.${heroId}.b`, `hc.run.${heroId}.a`, `hc.run.${heroId}.b`];
    const slots = Object.fromEntries(keys.map((k) => [k, m.getItem(k)]).filter((e): e is [string, string] => e[1] !== null));
    const out = {
      key: 'inc2-profile-floor3', producedBy: 'tests/meta-inc3-w0-stubs.test.ts floor3Profile() (M2 Inc 2 build at the Inc 3 W0 delta, GEN_VERSION 1)',
      note: 'Real SaveStore slot strings of hc.account, hc.hero.<id> and hc.run.<id>: an expedition saved mid floor 3 of Descent I on the real GEN_VERSION 1 dungeon, a Rare left on the ground. Frozen: it resumes exact under GEN_VERSION 1 and shifted (ground to recovered, nothing else lost) under GEN_VERSION 2.',
      heroId, versions: dungeonVersions(), slots,
      values: { account: createAccountStore({ storage: m }).load(), hero: createHeroStore(heroId, { storage: m }).load(), run: createRunStore(heroId, { storage: m }).load() },
    };
    fs.writeFileSync(env.HC_SAVES_OUT_INC2_FLOOR3 as string, `${JSON.stringify(out, null, 2)}\n`);
  });

  it('the frozen fixture is present', () => {
    expect(fs.existsSync(FLOOR3)).toBe(true);
  });

  const load = () => {
    const f = JSON.parse(fs.readFileSync(FLOOR3, 'utf8')) as { heroId: string; slots: Record<string, string>; values: { account: { wallet: unknown }; hero: HeroDoc; run: RunDoc } };
    const m = new MemoryStorage();
    for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
    return { f, m };
  };

  it.runIf(fs.existsSync(FLOOR3))('this build loads it; it resumes exact while GEN_VERSION is 1, shifted once B bumps it', () => {
    const { f, m } = load();
    expect(f.values.run).toMatchObject({ floor: 3, descent: 1, genVersion: 1 });
    expect(f.values.run.ground.map((g) => g.item.rarity)).toContain('rare');
    const p = createProfileService({ storage: m, seed: () => 1 });
    expect(p.load()).toMatchObject({ source: 'stored', heroId: f.heroId, saveHealth: 'ok' });
    const r = p.resumeExpedition(dungeonVersions())!;
    expect(r.kind).toBe(GEN_VERSION === 1 ? 'exact' : 'shifted');
  });

  it.runIf(fs.existsSync(FLOOR3))('under GEN_VERSION 2 (B\'s generator simulated by the authored Vigil floor): shifted to the 5 × 5 floor\'s entry, ground to recovered, nothing else lost', () => {
    const { f, m } = load();
    const v2 = { ...dungeonVersions(), genVersion: VIGIL_GEN_VERSION, contentHash: 'gen2-simulated' };
    const gen2 = { versions: () => v2, layout: (s: number, d: number, fl: number) => (fl === 3 ? vigilFallbackLayout(s, d) : generateFloor(s, d, fl)) };
    const p = createProfileService({ storage: m, seed: () => 1, dungeon: gen2 });
    p.load();
    const before = { wallet: p.view().wallet, held: heldUids(p.view()), ledger: createHeroStore(f.heroId, { storage: m }).load()!.ledger };
    const r = p.resumeExpedition(v2)!;
    expect(r.kind).toBe('shifted');
    expect(r.notice).toContain(SHIFTED_NOTICE);
    expect(r.rescue).toEqual({ rescued: f.values.run.ground.length, lost: 0 });
    const l = vigilFallbackLayout(f.values.run.runSeed, 1);
    expect(r.doc).toMatchObject({ floor: 3, descent: 1, genVersion: VIGIL_GEN_VERSION, contentHash: 'gen2-simulated', ground: [], current: { roomId: l.entry, arrival: 'entry' } });
    expect(r.doc.stats).toEqual(f.values.run.stats);
    expect(r.doc.carry).toEqual(f.values.run.carry);
    // Nothing the hero carries is lost: every item held before is still held, the left-behind Rare is now under recovered.
    const view = p.view();
    expect(view.wallet).toEqual(before.wallet);
    expect(heldUids(view)).toEqual([...before.held, ...f.values.run.ground.map((g) => g.item.uid)].sort());
    expect(view.recovered.map((i) => i.uid)).toEqual(f.values.run.ground.map((g) => g.item.uid));
    expect(createHeroStore(f.heroId, { storage: m }).load()!.ledger).toEqual(before.ledger);
  });
});

describe('stats helpers stay as in Inc 2', () => {
  it('emptyExpeditionStats counts Tears (the Vigil first-kill reward)', () => {
    expect(emptyExpeditionStats().tears).toBe(0);
  });
});
