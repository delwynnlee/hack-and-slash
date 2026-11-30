/**
 * Crash fault injection (SPEC §8.4; M2_PLAN §2.8 C persist-crash). A deterministic courtyard session — first
 * entry, a run start, kills with item and currency pickups, frame-spread room clears, an equip, salvages, a junk
 * mark, a menu save, the run end and a pagehide flush — runs on the REAL ProfileService over a fault-injecting
 * storage, then the profile is reloaded from what storage holds:
 *  - "fail after write k" for every k (the process dies after its k-th successful write; nothing after it lands);
 *  - "fail only write k" for every k (one transient refusal; later safe points retry).
 * After every reload: no item lost (everything held at the last successful hero write is held, unless its
 * salvage was acknowledged), no item duplicated (no uid twice, no held uid in removedUids), currency counted
 * exactly once (every pickup before the last successful hero write, plus every acknowledged salvage yield, and
 * nothing else), XP / level / run exactly as of the last successful hero write. With no fault, the reload equals
 * the final in-memory profile.
 *
 * Inc 2 (C, the expedition checkpoint `hc.run`):
 *  - the named case "hero saved, run write failed, re-kill" on the REAL loot runtime (installLoot, a registered
 *    Ossuary spawn key, killEntity, collectGround): the kill's item and XP reach the stored hero, the run write is
 *    refused, the app dies; Continue re-arms the spawn (it is not in the stored checkpoint) and killing it again drops
 *    nothing, grants no currency and no XP, and the bag is unchanged (SPEC §8.4, §8.5);
 *  - an expedition session (begin, transitions, kills with pickups, XP and ground, a death, the stairs) killed after
 *    write k for every k, and with one transient refusal at write k for every k (later safe points retry): on reload the
 *    stored checkpoint never holds a kill whose key the stored hero lacks (destination first), no uid is both held and on
 *    the saved ground, items held and XP / level at the last hero write are held, currency counts once, and Continue
 *    resumes whatever checkpoint landed; a refusal before the final flush reloads to the final state.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService, type RealProfileService } from '../src/app/profile/ProfileService';
import type { ProfileWorldSource } from '../src/app/profile/types';
import { xpToNextLevel } from '../src/content/classes/revenant';
import { enterRoom, nextFloor, recordDeath, recordRoom } from '../src/meta/expedition';
import type { HeroCarry, ProfileView, RunDoc } from '../src/meta/types';
import { createHeroStore } from '../src/persist/hero';
import { createRunStore } from '../src/persist/run';
import type { KeyValueStorage } from '../src/persist/storage';
import { killEntity } from '../src/sim/combat';
import { ossuarySpawnKey } from '../src/sim/dungeon/keys';
import type { RoomProgress } from '../src/sim/dungeon/types';
import { createEnemy } from '../src/sim/enemies/factory';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance, Rarity } from '../src/sim/items/types';
import { cloneLedger } from '../src/sim/loot/ledger';
import { collectGround, installLoot, lootLedger, lootStats, lootView, registerLootSource, updateLoot } from '../src/sim/loot/runtime';
import type { GroundSnapshot, LootLedger } from '../src/sim/loot/types';
import type { DamageSpec, Entity } from '../src/sim/types';
import { emptyIntent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { FaultyStorage, QuotaError } from './helpers/faultyStorage';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { fixtureLayout } from './fixtures/layouts';
import { FIXTURE_VERSIONS as V, fixtureDungeon } from './fixtures/runDoc';

/** Refuses exactly the `failAt`-th attempted write (1-based), once. */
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

const RARITIES: Rarity[] = ['common', 'magic', 'rare', 'magic', 'common'];
const BASES = ['band', 'greathelm', 'kettle_hat', 'studded_jack', 'riding_boots', 'girdle', 'signet'];

function killDrop(i: number): ItemInstance {
  return rollItem(new Rng(1000 + i), {
    uid: `kill${String(i).padStart(10, '0')}`, rarity: RARITIES[i % RARITIES.length], itemLevel: 1 + (i % 3), source: 'kill',
    areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 10 * i, baseId: BASES[i % BASES.length],
  });
}

interface Expect { held: Set<string>; currency: number; level: number; xp: number; run: number }

const heldUids = (v: ProfileView): string[] => [
  ...Object.values(v.equipped).map((i) => i!.uid), ...v.bag.filter((c): c is ItemInstance => !!c).map((c) => c.uid), ...v.recovered.map((r) => r.uid),
];
const walletTotal = (v: ProfileView): number => v.wallet.ash + v.wallet.embers * 1000 + v.wallet.tears * 1_000_000;

/** Run the session; returns the oracle of what a reload must show, and the final in-memory view. */
function session(storage: KeyValueStorage & { writtenKeys(): string[] }): { oracle: Expect; final: ProfileView; p: RealProfileService; opsBeforeFlush: number } {
  const p = createProfileService({ storage, now: () => 1_700_000_000_000, clock: () => 0, seed: () => 99 });
  const heroWrites = (): number => storage.writtenKeys().filter((k) => k.startsWith('hc.hero.')).length;
  let ledger: LootLedger | null = null;
  let level = 1;
  let xp = 0;
  let sec = 0;
  let picked = 0;           // currency picked up so far (ash + embers × 1000)
  let salvageYield = 0;     // acknowledged salvages (same weighting)
  const salvaged = new Set<string>();
  let oracle: Expect = { held: new Set(), currency: 0, level: 1, xp: 0, run: 0 };
  let kills = 0;

  const kill = (): void => {
    const i = ++kills;
    ledger!.rolledKeys.push(`cy:${ledger!.run}:p1:e${i}`);
    xp += 85;
    while (level < 20 && xp >= xpToNextLevel(level)) { xp -= xpToNextLevel(level); level++; }
    sec += 7;
    const sink = p.lootSink();
    sink.tryTakeItem(killDrop(i));
    sink.addCurrency('ash', 2 + (i % 4));
    picked += 2 + (i % 4);
    if (i % 3 === 0) { sink.addCurrency('embers', 1); picked += 1000; }
  };
  const bagUid = (pred: (it: ItemInstance) => boolean): string | null => p.view().bag.find((c): c is ItemInstance => !!c && pred(c))?.uid ?? null;
  const salvage = (uids: (string | null)[]): void => {
    const list = uids.filter((u): u is string => !!u);
    if (list.length === 0) return;
    const before = walletTotal(p.view());
    if (p.actions.salvage(list).ok) {
      salvageYield += walletTotal(p.view()) - before;
      for (const u of list) salvaged.add(u);
    }
  };
  const pump = (n: number) => (): void => { for (let i = 0; i < n; i++) p.pump(); };

  const ops: (() => void)[] = [
    () => { p.load(); },
    () => {
      const info = p.beginRun('courtyard');
      ledger = cloneLedger(info.ledger);
      p.attachWorld({ ledger: () => ledger, hero: () => ({ level, xp }), playSec: () => sec });
    },
    () => { p.savePoint('transition'); },
    kill, kill, kill,
    () => { p.savePoint('roomClear'); }, pump(3),
    kill, kill,
    () => { p.savePoint('roomClear'); }, pump(2),          // the account write is still queued…
    kill,                                                  // …and a pickup lands before it
    () => { const u = bagUid((c) => c.baseId === 'band' || c.baseId === 'signet'); if (u) p.actions.equip(u); },
    () => salvage([bagUid((c) => c.rarity === 'common' && !c.flags.favourite)]),
    () => { const u = bagUid((c) => c.rarity === 'magic'); if (u) p.actions.markJunk(u, true); },
    () => { p.savePoint('menu'); },
    kill, kill,
    () => { p.savePoint('roomClear'); }, pump(3),
    () => salvage([bagUid((c) => c.flags.junk), bagUid((c) => c.rarity === 'rare')]),
    () => { p.attachWorld(null); p.savePoint('runEnd'); },
  ];
  const record = (): void => {
    const v = p.view();
    oracle = { held: new Set(heldUids(v)), currency: picked, level, xp, run: ledger ? ledger.run : 0 };
  };
  // Nothing persisted = the same fresh hero again (the seed is fixed).
  let hw = heroWrites();
  for (const op of ops) {
    op();
    if (oracle.held.size === 0) record();       // initial state after load
    const now = heroWrites();
    if (now > hw) { record(); hw = now; }
  }
  const opsBeforeFlush = (storage as unknown as { attempts?: number; writes: number }).attempts ?? (storage as unknown as { writes: number }).writes;
  p.flushNow('pagehide');
  if (heroWrites() > hw) record();
  for (const u of salvaged) oracle.held.delete(u);
  oracle.currency += salvageYield;
  return { oracle, final: p.view(), p, opsBeforeFlush };
}

function reloadAndCheck(storage: FaultyStorage, oracle: Expect, label: string): ProfileView {
  storage.plan = {};
  const p = createProfileService({ storage, now: () => 1_700_000_000_001, clock: () => 0, seed: () => 99 });
  p.load();
  const v = p.view();
  const held = heldUids(v);
  expect(new Set(held).size, `${label}: no uid twice`).toBe(held.length);
  expect([...held].sort(), `${label}: exactly the items of the last hero write minus acknowledged salvages`).toEqual([...oracle.held].sort());
  for (const u of held) expect(p.lootSink().knownUid(u)).toBe(true);
  expect(walletTotal(v), `${label}: currency counted exactly once`).toBe(oracle.currency);
  expect([v.hero.level, v.hero.xp], `${label}: XP and level of the last hero write`).toEqual([oracle.level, oracle.xp]);
  const run = p.beginRun('courtyard').run - 1;
  expect(run, `${label}: run number of the last hero write`).toBe(oracle.run);
  return v;
}

describe('persist-crash: fault injection over the real ProfileService', () => {
  const clean = new FaultyStorage();
  const base = session(clean);
  const totalWrites = clean.writes;

  it('the clean session writes enough to exercise every write position, and reloads to its final state', () => {
    expect(totalWrites).toBeGreaterThanOrEqual(12);
    const v = reloadAndCheck(clean, base.oracle, 'no fault');
    expect(heldUids(v).sort()).toEqual(heldUids(base.final).sort());
    expect(v.wallet).toEqual(base.final.wallet);
    expect(v.equipped.ring1?.uid ?? v.equipped.ring2?.uid).toBeDefined();
  });

  it('the process dies after write k, for every k', () => {
    for (let k = 0; k <= totalWrites; k++) {
      const s = new FaultyStorage({ failAfterWrites: k });
      const { oracle } = session(s);
      reloadAndCheck(s, oracle, `die after write ${k}`);
    }
  });

  it('one transient refusal at write k, for every k: later safe points retry and nothing is lost', () => {
    for (let k = 1; k <= totalWrites + 2; k++) {
      const s = new TransientStorage(k);
      const { oracle, final, opsBeforeFlush } = session(s);
      const v = reloadAndCheck(s, oracle, `transient refusal at write ${k}`);
      // A refusal before the final flush is retried by it: the reload equals the final in-memory profile.
      if (k <= opsBeforeFlush) {
        expect(heldUids(v).sort(), `refusal ${k}: final items`).toEqual(heldUids(final).sort());
        expect(v.wallet, `refusal ${k}: final wallet`).toEqual(final.wallet);
      }
    }
  });

  it('account writes failing for a whole run while hero writes succeed: currency waits on the hero and is banked once', () => {
    const s = new FaultyStorage();
    const first = createProfileService({ storage: s, seed: () => 99 });   // the profile exists (account + hero stored)
    first.load();
    expect(first.savePoint('transition')).toBe(true);
    s.plan = { failKeys: /^hc\.account/ };
    const { oracle, final } = session(s);
    expect(final.saveHealth).toBe('failing');
    const v = reloadAndCheck(s, oracle, 'account refused');
    expect(walletTotal(v)).toBe(oracle.currency);
    // A second reload (the first one banked nothing to storage yet) still counts it once.
    const again = createProfileService({ storage: s, seed: () => 99 });
    again.load();
    expect(walletTotal(again.view())).toBe(oracle.currency);
    // Once the account can be written, the banking is persisted and the batch leaves the hero.
    again.savePoint('transition');
    const third = createProfileService({ storage: s, seed: () => 99 });
    third.load();
    expect(walletTotal(third.view())).toBe(oracle.currency);
  });
});

// ───────────────────────────── Inc 2: the expedition checkpoint ─────────────────────────────

const KILL: DamageSpec = { base: { physical: 1e6 }, tags: ['attack', 'melee'], canCrit: false, stagger: 0, knockback: 0, unscaled: true };
const CARRY: HeroCarry = { lifeFrac: 0.7, rage: 5, potions: 2, potionFill: 0, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} };
const ossuaryProfile = (storage: KeyValueStorage): RealProfileService =>
  createProfileService({ storage, now: () => 1_765_000_000_000, clock: () => 0, seed: () => 42, dungeon: fixtureDungeon() });

/** A real loot world for one chamber (courtyard test map; the loot runtime does not care), the hero from the profile. */
function lootWorld(p: RealProfileService, ledger: LootLedger, carry: HeroCarry | null): { w: World; hero: Entity; step(n: number): void } {
  const { w, hero } = makeDungeonWorld({ seed: 11, heroSpec: p.heroSpec(carry) });
  installLoot(w, {
    ledger, sink: p.lootSink(), filter: { commonBelow: 0, magicBelow: 0 }, gather: false, autoPickup: false,
    ctx: { areaId: 'ossuary', areaLevel: 2, descent: 1, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false, debugForce: 'rare' },
  });
  const step = (n: number): void => { for (let i = 0; i < n; i++) { updateLoot(w, emptyIntent()); w.time += 1 / 60; } };
  return { w, hero: hero!, step };
}

function killSpawn(w: World, key: string): void {
  const sp = w.map.playerSpawn;
  const e = createEnemy(w, 'husk', { x: sp.x + 3, y: sp.y }, { spawnStyle: 'none' });
  registerLootSource(e, { kind: 'elite', key, pos: { x: e.pos.x, y: e.pos.y }, roomId: 2 });
  killEntity(w, e, w.player() ?? null, KILL);
}

const heroUids = (v: ProfileView): string[] => heldUids(v).sort();

describe('persist-crash (Inc 2): "hero saved, run write failed, re-kill" on the real loot runtime', () => {
  it('the re-armed spawn drops nothing, grants no currency and no XP, and the bag is unchanged', () => {
    const s = new FaultyStorage();
    const p = ossuaryProfile(s);
    p.load();
    const info = p.beginExpedition(1, V);
    const room: RunDoc = enterRoom(info.doc, 2, 'door', 1);
    p.checkpoint(room, 'transition');
    for (let i = 0; i < 4; i++) p.pump();
    const key = ossuarySpawnKey(info.run, 1, 1, 2, 0);

    // World 1: the spawn dies, its forced Rare (and any currency) is picked up, its XP granted.
    const one = lootWorld(p, info.ledger, room.carry);
    const killed: number[] = [];
    const progress = (): RoomProgress => ({ roomId: 2, arrival: 'door', fromDoor: 1, cleared: false, killedSpawns: killed, chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: room.current.visit });
    const src: ProfileWorldSource = {
      ledger: () => lootLedger(one.w), hero: () => ({ level: one.hero.player!.level, xp: one.hero.player!.xp ?? 0 }),
      runDoc: () => recordRoom(room, progress(), [], CARRY),
    };
    p.attachWorld(src);
    killSpawn(one.w, key);
    killed.push(0);
    one.step(90);
    expect(collectGround(one.w).taken).toBeGreaterThanOrEqual(1);
    const xpAfterKill = one.hero.player!.xp ?? 0;
    expect(xpAfterKill).toBeGreaterThan(0);
    const bag = heroUids(p.view());
    const wallet = p.view().wallet;

    // The safe point: the hero write lands, the run write is refused; then the app dies.
    s.plan = { failKeys: /^hc\.run/ };
    p.checkpoint(src.runDoc!()!, 'roomClear');
    for (let i = 0; i < 4; i++) p.pump();
    const heroId = p.view().heroId;
    expect(createHeroStore(heroId, { storage: s }).load()!.ledger.rolledKeys).toEqual([key]);
    expect(createRunStore(heroId, { storage: s }).load()!.current.killedSpawns).toEqual([]);

    // Continue: the spawn is re-armed (the stored checkpoint never saw it die) with its unchanged key.
    s.plan = {};
    const q = ossuaryProfile(s);
    q.load();
    const r = q.resumeExpedition(V)!;
    expect([r.kind, r.doc.current.roomId, r.doc.current.killedSpawns]).toEqual(['exact', 2, []]);
    expect(r.ledger.rolledKeys).toEqual([key]);
    expect(heroUids(q.view())).toEqual(bag);
    expect(q.view().wallet).toEqual(wallet);
    expect(q.view().hero.xp).toBe(xpAfterKill);

    // World 2: kill it again.
    const two = lootWorld(q, r.ledger, r.doc.carry);
    q.attachWorld({ ledger: () => lootLedger(two.w), hero: () => ({ level: two.hero.player!.level, xp: two.hero.player!.xp ?? 0 }) });
    killSpawn(two.w, key);
    two.step(90);
    expect(lootStats(two.w)!.skippedKeys).toBe(1);
    expect(lootView(two.w)!.ground).toEqual([]);
    expect(lootView(two.w)!.currency).toEqual([]);
    expect(collectGround(two.w)).toEqual({ taken: 0, lost: 0, currency: 0 });
    expect(two.hero.player!.xp ?? 0).toBe(xpAfterKill);
    q.flushNow('pagehide');
    const after = ossuaryProfile(s);
    after.load();
    expect(heroUids(after.view())).toEqual(bag);
    expect(after.view().wallet).toEqual(wallet);
    expect(after.view().hero.xp).toBe(xpAfterKill);
  });
});

/** The expedition session's oracle: what a reload must show (see the module doc). */
interface RunOracle { held: Set<string>; currency: number; level: number; xp: number }

/** An expedition session over a fault-injecting storage (deterministic; no real world: keys, pickups, XP and ground by hand). */
function expeditionSession(storage: FaultyStorage): { oracle: RunOracle; final: ProfileView; opsBeforeFlush: number } {
  const p = ossuaryProfile(storage);
  const heroWrites = (): number => storage.writtenKeys().filter((k) => k.startsWith('hc.hero.')).length;
  let doc: RunDoc | null = null;
  let ledger: LootLedger | null = null;
  let killed: number[] = [];
  let ground: GroundSnapshot[] = [];
  let picked = 0;
  let n = 0;
  let level = 1;
  let xp = 0;
  let oracle: RunOracle = { held: new Set(), currency: 0, level: 1, xp: 0 };
  const source = (): ProfileWorldSource => ({
    ledger: () => ledger, hero: () => ({ level, xp }),
    runDoc: () => (doc ? recordRoom(doc, progress(), ground.filter((g) => g.roomId === doc!.current.roomId), CARRY) : null),
  });
  const progress = (): RoomProgress => ({
    roomId: doc!.current.roomId, arrival: doc!.current.arrival, fromDoor: doc!.current.fromDoor, cleared: false, killedSpawns: [...killed],
    chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: doc!.current.visit,
  });
  /** Swap into `roomId` (F's recipe: recordRoom → enterRoom → a new world → checkpoint 'transition'). */
  const enter = (roomId: number, edge: number): void => {
    doc = enterRoom(recordRoom(doc!, progress(), ground.filter((g) => g.roomId === doc!.current.roomId), CARRY), roomId, 'door', edge);
    killed = [...doc.current.killedSpawns];
    ground = [...doc.ground];
    p.attachWorld(source());
    p.checkpoint(doc, 'transition');
  };
  const kill = (pick: boolean): void => {
    const spawn = killed.length;
    ledger!.rolledKeys.push(ossuarySpawnKey(ledger!.run, doc!.descent, doc!.floor, doc!.current.roomId, spawn));
    killed.push(spawn);
    n++;
    // The kill's XP (levels up along the way): it reaches the profile through the world source, as in the game.
    xp += 85;
    while (level < 20 && xp >= xpToNextLevel(level)) { xp -= xpToNextLevel(level); level++; }
    const item = rollItem(new Rng(500 + n), {
      uid: `oss${String(n).padStart(11, '0')}`, rarity: RARITIES[n % RARITIES.length], itemLevel: 2, source: 'kill', areaId: 'ossuary', areaLevel: 2,
      heroLevel: 1, playSec: n, baseId: BASES[n % BASES.length],
    });
    if (pick) { p.lootSink().tryTakeItem(item); p.lootSink().addCurrency('ash', 2); picked += 2; } else ground.push({ item, x: 20.5, y: 9.5, roomId: doc!.current.roomId });
  };
  const pump = (k: number) => (): void => { for (let i = 0; i < k; i++) p.pump(); };
  const ops: (() => void)[] = [
    () => { p.load(); },
    () => { const info = p.beginExpedition(1, V); doc = info.doc; ledger = cloneLedger(info.ledger); p.attachWorld(source()); }, pump(4),
    () => enter(1, 0), pump(2), () => kill(true), pump(2),
    () => kill(false), () => { p.checkpoint(source().runDoc!()!, 'roomClear'); }, pump(1), () => kill(true), pump(3),
    () => enter(2, 1), pump(4), () => kill(true), () => kill(false),
    () => { p.savePoint('menu'); },
    // A death in room 2: detach, noteDeath, the rise at the entry.
    () => { const d = recordDeath(doc!, progress(), ground.filter((g) => g.roomId === 2), 0, CARRY); p.noteDeath(); ledger = p.runInfo().ledger; doc = d; killed = []; ground = [...d.ground]; p.attachWorld(source()); p.checkpoint(d, 'transition'); }, pump(4),
    () => enter(1, 0), pump(4), () => kill(true), pump(1),
    // The stairs: the next floor's entry.
    () => { p.completeFloor(1, 1); doc = nextFloor(source().runDoc!()!, fixtureLayout(2), CARRY); killed = []; ground = []; p.checkpoint(doc, 'stairs'); },
    () => kill(true),
  ];
  const record = (): void => { oracle = { held: new Set(heldUids(p.view())), currency: picked, level, xp }; };
  let hw = heroWrites();
  const step = (op: () => void): void => {
    op();
    if (oracle.held.size === 0) record();
    if (heroWrites() > hw) { record(); hw = heroWrites(); }
  };
  for (const op of ops) step(op);
  const opsBeforeFlush = (storage as unknown as { attempts?: number }).attempts ?? storage.writes;
  step(() => { p.flushNow('hidden'); });
  return { oracle, final: p.view(), opsBeforeFlush };
}

describe('persist-crash (Inc 2): an expedition killed after write k, for every k', () => {
  const clean = new FaultyStorage();
  const base = expeditionSession(clean);
  const total = clean.writes;

  const check = (s: FaultyStorage, oracle: RunOracle, label: string): void => {
    s.plan = {};
    const q = ossuaryProfile(s);
    q.load();
    const v = q.view();
    const held = heldUids(v);
    expect(new Set(held).size, `${label}: no uid twice`).toBe(held.length);
    expect([...held].sort(), `${label}: items of the last hero write`).toEqual([...oracle.held].sort());
    expect(v.wallet.ash, `${label}: currency once`).toBe(oracle.currency);
    expect([v.hero.level, v.hero.xp], `${label}: XP and level of the last hero write, counted once`).toEqual([oracle.level, oracle.xp]);
    const heroId = v.heroId;
    const storedHero = createHeroStore(heroId, { storage: s }).load();
    const storedRun = createRunStore(heroId, { storage: s }).load();
    if (!storedRun || !storedHero) return;
    // Destination first: every kill the stored checkpoint holds is a key the stored hero has rolled.
    const keys = new Set(storedHero.ledger.rolledKeys);
    const kills = [{ roomId: storedRun.current.roomId, spawns: storedRun.current.killedSpawns }, ...storedRun.rooms.killed];
    for (const k of kills) for (const sp of k.spawns) {
      expect(keys.has(ossuarySpawnKey(storedRun.run, storedRun.descent, storedRun.floor, k.roomId, sp)), `${label}: room ${k.roomId} spawn ${sp} key stored`).toBe(true);
    }
    // No uid held and on the saved ground at once (reconcile drops the ground copy); Continue resumes what landed.
    const ground = q.expedition()?.ground.map((g) => g.item.uid) ?? [];
    for (const u of ground) expect(held.includes(u), `${label}: ${u} held and on the ground`).toBe(false);
    if (storedRun.run === storedHero.ledger.run) expect(q.resumeExpedition(V)?.kind, label).toBe('exact');
  };

  it('the clean session reloads to its final state', () => {
    expect(total).toBeGreaterThanOrEqual(15);
    check(clean, base.oracle, 'no fault');
    const q = ossuaryProfile(clean);
    q.load();
    expect(heldUids(q.view()).sort()).toEqual(heldUids(base.final).sort());
    expect(q.expedition()).toMatchObject({ floor: 2, current: { roomId: 0, arrival: 'entry' } });
    // The session's XP crossed at least one level (so "XP once" is a real check across the k loops).
    expect(base.oracle.level).toBeGreaterThan(1);
    expect([q.view().hero.level, q.view().hero.xp]).toEqual([base.final.hero.level, base.final.hero.xp]);
  });

  it('dies after write k: the checkpoint never outruns the hero, nothing held is lost or doubled, currency and XP once', () => {
    for (let k = 0; k <= total; k++) {
      const s = new FaultyStorage({ failAfterWrites: k });
      const { oracle } = expeditionSession(s);
      check(s, oracle, `die after write ${k}`);
    }
  });

  it('one transient refusal at write k, for every k: later safe points retry; a refusal before the final flush loses nothing', () => {
    for (let k = 1; k <= total + 2; k++) {
      const s = new TransientStorage(k);
      const { oracle, final, opsBeforeFlush } = expeditionSession(s);
      check(s, oracle, `transient refusal at write ${k}`);
      if (k <= opsBeforeFlush) {
        const q = ossuaryProfile(s);
        q.load();
        const v = q.view();
        expect(heldUids(v).sort(), `refusal ${k}: final items`).toEqual(heldUids(final).sort());
        expect(v.wallet, `refusal ${k}: final wallet`).toEqual(final.wallet);
        expect([v.hero.level, v.hero.xp], `refusal ${k}: final XP`).toEqual([final.hero.level, final.hero.xp]);
        expect(q.expedition(), `refusal ${k}: the final checkpoint`).toMatchObject({ floor: 2, current: { roomId: 0 } });
      }
    }
  });
});
