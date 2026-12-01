/**
 * Inc 3 W0 delta, stream C (M2_PLAN §4.3 C; SPEC §5.6, §6.12, §8.2, §8.3, §8.5; docs/M2_INC3_HANDOFF.md). Seeded by the
 * lead; OWNER: stream C. Pins every documented default C works from in Inc 3 — when you replace a stub, edit only this
 * file:
 *  - FINAL save shapes (no schema change, no version bump: every Inc 3 field already exists, as built in Inc 1–2): the
 *    ledger's pity / anchor / first-kill / named fields and HeroDoc.firsts (HeroDoc v1), Martyr's Tears in the wallet and
 *    journal.bosses (AccountDoc v1), RunDoc.current.bossPhase / phaseCarry and HeroCarry.powerCooldowns (RunDoc v1);
 *  - the PowerClock carry seam: `heroCarry` takes the hero's clock export (sim/items/powers/clock.ts);
 *  - W0 bodies of the Vigil ops in meta/expedition.ts: `recordBossPhase`, `recordBossDeath`, `vigilKillProgress`;
 *  - STUB: `ProfileService.recordVigilKill` is an OPTIONAL member the real service does not implement yet (F
 *    feature-detects it; C implements it in Inc 3: replace that case);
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
import { emptyExpeditionStats, enterRoom, recordBossDeath, recordBossPhase, recordRoom, roomStartOf, vigilKillProgress } from '../src/meta/expedition';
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

  it('STUB: ProfileService.recordVigilKill is optional and not implemented yet (F feature-detects it until C lands it)', () => {
    const p = createProfileService({ storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 5 });
    p.load();
    expect('recordVigilKill' in p).toBe(false);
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
