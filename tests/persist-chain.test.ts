/**
 * The save chain (SPEC §8.3; M1_PLAN §1.1 #5): every earlier fixture loads in this build, side by side.
 *  - The M1 fixtures (tests/fixtures/saves/m1/: settings, records, reports) and an Inc 1 profile on ONE storage:
 *    the profile boots, plays and saves without ever touching an M1 key, and the M1 stores still load unchanged.
 *  - tests/fixtures/saves/inc1/profile.json: real `hc.account` / `hc.hero.<id>` slot strings written by this build
 *    from a typical early profile (a few courtyard runs: items, an equip, a salvage, currency, Lv 3). It loads with
 *    nothing to reconcile and equals its recorded values. Refresh (stream C / lead, only with a migration for any
 *    schema change): HC_SAVES_OUT=tests/fixtures/saves/inc1/profile.json npx vitest run tests/persist-chain.test.ts
 *  - Inc 2 (C): the Inc 1 profile under this build (no checkpoint, nothing written by load / view / Continue, an
 *    expedition starts and resumes on top of it); a typical Inc 2 profile (an ended and a saved expedition, an Enhance)
 *    round-trips; `tests/fixtures/saves/inc2/profile.json` (account, hero AND run slot strings) is written by
 *    HC_SAVES_OUT_INC2=tests/fixtures/saves/inc2/profile.json npx vitest run tests/persist-chain.test.ts — the Inc 2
 *    integration commits it (M2_PLAN §1.4 step 3), and from then on it must load and resume 'exact'.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import { emptyExpeditionStats, enterRoom, nextFloor, recordRoom } from '../src/meta/expedition';
import type { RunDoc } from '../src/meta/types';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore } from '../src/persist/hero';
import { createRecordsStore } from '../src/persist/records';
import { createReportsStore } from '../src/persist/reports';
import { createRunStore } from '../src/persist/run';
import { createSettingsStore } from '../src/persist/settings';
import { MemoryStorage } from '../src/persist/storage';
import { rollItem } from '../src/sim/items/roll';
import type { Rarity } from '../src/sim/items/types';
import { cloneLedger } from '../src/sim/loot/ledger';
import { env, fs, path, REPO_ROOT } from './helpers/node';
import { fixtureLayout } from './fixtures/layouts';
import { FIXTURE_VERSIONS as V, fixtureDungeon } from './fixtures/runDoc';
import records from './fixtures/saves/m1/records.json';
import reports from './fixtures/saves/m1/reports.json';
import settings from './fixtures/saves/m1/settings.json';

const INC1 = path.join(REPO_ROOT, 'tests/fixtures/saves/inc1/profile.json');

/** A typical early profile, deterministically (fixed seed and clock). */
function typicalProfile(storage: MemoryStorage) {
  const p = createProfileService({ storage, now: () => 1_764_000_000_000, clock: () => 0, seed: () => 20261202 });
  p.load();
  const rarities: Rarity[] = ['magic', 'common', 'common', 'magic', 'rare', 'common', 'magic'];
  const bases = ['band', 'kettle_hat', 'riding_boots', 'studded_jack', 'greathelm', 'girdle', 'signet'];
  let n = 0;
  for (let run = 0; run < 3; run++) {
    const info = p.beginRun('courtyard');
    const ledger = cloneLedger(info.ledger);
    p.attachWorld({ ledger: () => ledger, hero: () => ({ level: 1 + run, xp: 40 * run + 12.5 }), playSec: () => 180 * run + 60 });
    p.savePoint('transition');
    for (let k = 0; k < 4; k++) {
      n++;
      ledger.rolledKeys.push(`cy:${info.run}:p${k + 1}:e${k + 1}`);
      p.lootSink().tryTakeItem(rollItem(new Rng(n), {
        uid: `inc1fixture${String(n).padStart(3, '0')}`, rarity: rarities[n % rarities.length], itemLevel: 1 + (n % 4), source: k === 0 ? 'urn' : 'kill',
        areaId: 'courtyard', areaLevel: 2, heroLevel: 1 + run, playSec: 180 * run + 30 * k, baseId: bases[n % bases.length],
      }));
      p.lootSink().addCurrency('ash', 3 + k);
    }
    p.savePoint('roomClear');
    p.pump(); p.pump(); p.pump();
    p.attachWorld(null);
    p.addPlaySec(180);
    p.savePoint('runEnd');
  }
  const ring = p.view().bag.find((c) => c && (c.baseId === 'band' || c.baseId === 'signet') && c.requiredLevel <= 3);
  if (ring) p.actions.equip(ring.uid);
  const junk = p.view().bag.find((c) => c && c.rarity === 'common');
  if (junk) p.actions.salvage([junk.uid]);
  p.flushNow('pagehide');
  return p;
}

const profileSlots = (m: MemoryStorage, keys: string[]): Record<string, string> =>
  Object.fromEntries(keys.map((k) => [k, m.getItem(k)]).filter((e): e is [string, string] => e[1] !== null));

describe('save chain (SPEC §8.3)', () => {
  it('M1 fixtures and an Inc 1 profile share one storage: the profile never touches an M1 key', () => {
    const m = new MemoryStorage();
    for (const f of [settings, records, reports]) for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v as string);
    const before = Object.fromEntries([settings, records, reports].flatMap((f) => Object.keys(f.slots).map((k) => [k, m.getItem(k)])));
    const p = typicalProfile(m);
    for (const [k, v] of Object.entries(before)) expect(m.getItem(k), k).toBe(v);
    expect(createSettingsStore(m).load().lastTier).toBe(settings.values.lastTier);
    expect(createRecordsStore(m).load()).toEqual(records.values);
    expect(createReportsStore(m).load()).toEqual(reports.values);
    expect(p.view().hero.level).toBe(3);
  });

  it.runIf(!!env.HC_SAVES_OUT)('writes the Inc 1 profile fixture', () => {
    const m = new MemoryStorage();
    const p = typicalProfile(m);
    const heroId = p.view().heroId;
    const keys = ['hc.account.a', 'hc.account.b', `hc.hero.${heroId}.a`, `hc.hero.${heroId}.b`];
    const out = {
      key: 'inc1-profile', producedBy: 'tests/persist-chain.test.ts typicalProfile() (M2 Inc 1 build)',
      note: 'Real SaveStore slot strings of hc.account and hc.hero.<id> (version 1). Frozen: a later build must load them.',
      heroId, slots: profileSlots(m, keys),
      values: { account: createAccountStore({ storage: m }).load(), hero: createHeroStore(heroId, { storage: m }).load() },
    };
    fs.writeFileSync(env.HC_SAVES_OUT as string, `${JSON.stringify(out, null, 2)}\n`);
  });

  it.runIf(fs.existsSync(INC1))('the frozen Inc 1 profile loads, reconciles to itself and equals its values', () => {
    const f = JSON.parse(fs.readFileSync(INC1, 'utf8')) as { heroId: string; slots: Record<string, string>; values: { account: unknown; hero: unknown } };
    const m = new MemoryStorage();
    for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
    for (const s of [settings, records, reports]) for (const [k, v] of Object.entries(s.slots)) m.setItem(k, v as string);
    expect(createAccountStore({ storage: m }).load()).toEqual(f.values.account);
    expect(createHeroStore(f.heroId, { storage: m }).load()).toEqual(f.values.hero);
    const p = createProfileService({ storage: m, seed: () => 1 });
    const r = p.load();
    expect(r).toMatchObject({ source: 'stored', heroId: f.heroId, reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 }, saveHealth: 'ok' });
    const hero = f.values.hero as { level: number; bag: unknown[] };
    expect(p.view().hero.level).toBe(hero.level);
    expect(p.view().bag.filter(Boolean)).toHaveLength(hero.bag.filter(Boolean).length);
    expect(createRecordsStore(m).load()).toEqual(records.values);
  });

  // ── Inc 2 (C): the expedition checkpoint joins the chain ──

  it.runIf(fs.existsSync(INC1))('the Inc 1 profile under this build: no checkpoint, Descent I, and an expedition starts and resumes on top of it', () => {
    const f = JSON.parse(fs.readFileSync(INC1, 'utf8')) as { heroId: string; slots: Record<string, string>; values: { hero: { ledger: { run: number }; progress: { runs: number } } } };
    const m = new MemoryStorage();
    for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
    const p = createProfileService({ storage: m, seed: () => 1, dungeon: fixtureDungeon() });
    expect(p.load()).toMatchObject({ source: 'stored', run: 'none', saveHealth: 'ok' });
    const v = p.view();
    expect(v.progress).toEqual({ descentsUnlocked: 1, floorsCleared: 0, runs: f.values.hero.progress.runs, deaths: 0 });
    expect([v.expedition, v.lastExpedition]).toEqual([null, null]);
    expect(p.resumeExpedition(V)).toBeNull();
    // Nothing above wrote anything: the Inc 1 slots are byte-identical.
    for (const [k, val] of Object.entries(f.slots)) expect(m.getItem(k), k).toBe(val);
    const info = p.beginExpedition(1, V);
    expect(info.run).toBe(f.values.hero.ledger.run + 1);
    p.flushNow('pagehide');
    const q = createProfileService({ storage: m, seed: () => 1, dungeon: fixtureDungeon() });
    q.load();
    expect(q.resumeExpedition(V)).toMatchObject({ kind: 'exact', run: info.run, doc: info.doc });
  });

  it.runIf(!!env.HC_SAVES_OUT_INC2)('writes the Inc 2 profile fixture candidate (the integration commits it under tests/fixtures/saves/inc2/)', () => {
    const m = new MemoryStorage();
    const p = typicalInc2Profile(m);
    const heroId = p.view().heroId;
    const keys = ['hc.account.a', 'hc.account.b', `hc.hero.${heroId}.a`, `hc.hero.${heroId}.b`, `hc.run.${heroId}.a`, `hc.run.${heroId}.b`];
    const out = {
      key: 'inc2-profile', producedBy: 'tests/persist-chain.test.ts typicalInc2Profile() (M2 Inc 2 build)',
      note: 'Real SaveStore slot strings of hc.account, hc.hero.<id> and hc.run.<id> (version 1 each). Frozen: a later build must load them.',
      heroId, slots: profileSlots(m, keys),
      values: { account: createAccountStore({ storage: m }).load(), hero: createHeroStore(heroId, { storage: m }).load(), run: createRunStore(heroId, { storage: m }).load() },
    };
    // A fresh checkout has no tests/fixtures/saves/inc2/ (FsLike, tests/helpers/node.ts, is the lead's: cast locally).
    (fs as unknown as { mkdirSync(p: string, o: { recursive: boolean }): void }).mkdirSync(path.dirname(env.HC_SAVES_OUT_INC2 as string), { recursive: true });
    fs.writeFileSync(env.HC_SAVES_OUT_INC2 as string, `${JSON.stringify(out, null, 2)}\n`);
  });

  it.runIf(fs.existsSync(INC2))('the frozen Inc 2 profile loads, reconciles to itself, equals its values and resumes its expedition', () => {
    const f = JSON.parse(fs.readFileSync(INC2, 'utf8')) as { heroId: string; slots: Record<string, string>; values: { account: unknown; hero: unknown; run: RunDoc } };
    const m = new MemoryStorage();
    for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
    expect(createAccountStore({ storage: m }).load()).toEqual(f.values.account);
    expect(createHeroStore(f.heroId, { storage: m }).load()).toEqual(f.values.hero);
    expect(createRunStore(f.heroId, { storage: m }).load()).toEqual(f.values.run);
    const p = createProfileService({ storage: m, seed: () => 1, dungeon: fixtureDungeon() });
    expect(p.load()).toMatchObject({ source: 'stored', reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 }, saveHealth: 'ok', run: 'exact' });
    expect(p.resumeExpedition(V)).toMatchObject({ kind: 'exact', doc: f.values.run });
  });

  it('a typical Inc 2 profile (courtyard runs, an ended and a saved expedition, an Enhance) round-trips through a reload', () => {
    const m = new MemoryStorage();
    const p = typicalInc2Profile(m);
    const q = createProfileService({ storage: m, seed: () => 1, dungeon: fixtureDungeon() });
    expect(q.load()).toMatchObject({ source: 'stored', run: 'exact', reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 } });
    expect(q.view().lastExpedition).toEqual(p.view().lastExpedition);
    expect(q.view().expedition).toEqual(p.view().expedition);
    expect(q.view().progress).toEqual(p.view().progress);
    expect(q.view().equipped.weapon?.enhance).toBe(1);
    expect(q.resumeExpedition(V)!.doc).toEqual(p.expedition());
  });
});

const INC2 = path.join(REPO_ROOT, 'tests/fixtures/saves/inc2/profile.json');

/** A typical Inc 2 profile, deterministically: the Inc 1 courtyard runs, an abandoned expedition, a saved one mid floor 2. */
function typicalInc2Profile(storage: MemoryStorage) {
  typicalProfile(storage);
  const p = createProfileService({ storage, now: () => 1_765_000_000_000, clock: () => 0, seed: () => 20261209, dungeon: fixtureDungeon() });
  p.load();
  const carry = { lifeFrac: 0.8, rage: 10, potions: 2, potionFill: 0.5, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 1.5, 0] as [number, number, number], powerCooldowns: {} };
  // An expedition abandoned on floor 1 (the Chapel footer).
  p.beginExpedition(1, V);
  p.endExpedition('abandoned', { ...emptyExpeditionStats(), roomsCleared: 3, floorSec: [95] });
  // A saved one: floor 1 cleared through the stairs, then two chambers of floor 2.
  const info = p.beginExpedition(1, V);
  const ledger = cloneLedger(info.ledger);
  let doc: RunDoc = info.doc;
  p.attachWorld({ ledger: () => ledger, hero: () => ({ level: 3, xp: 92.5 }), runDoc: () => doc });
  const prog = (roomId: number, killedSpawns: number[], cleared: boolean, fromDoor: number | null) => ({
    roomId, arrival: fromDoor === null ? 'entry' as const : 'door' as const, fromDoor, cleared, killedSpawns, chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: 1,
  });
  doc = enterRoom(recordRoom(doc, prog(0, [], true, null), [], carry), 1, 'door', 0);
  p.checkpoint(doc, 'transition');
  for (let i = 0; i < 4; i++) p.pump();
  ledger.rolledKeys.push(`o:${info.run}:d1:f1:r1:s0`);
  p.lootSink().tryTakeItem(rollItem(new Rng(77), { uid: 'inc2fixture001', rarity: 'magic', itemLevel: 2, source: 'kill', areaId: 'ossuary', areaLevel: 2, heroLevel: 3, playSec: 700, baseId: 'heater', descent: 1, floor: 1 }));
  p.lootSink().addCurrency('ash', 40);
  p.completeFloor(1, 1);
  doc = nextFloor(recordRoom(doc, prog(1, [0], true, 0), [], carry), fixtureLayout(2), carry);
  p.checkpoint(doc, 'stairs');
  p.enterFloor(1, 2, 3);
  const heater = rollItem(new Rng(78), { uid: 'inc2fixture002', rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'ossuary', areaLevel: 3, heroLevel: 3, playSec: 760, baseId: 'bow', descent: 1, floor: 2 });
  doc = enterRoom(recordRoom(doc, prog(0, [], true, null), [], carry), 1, 'door', 0);
  doc = recordRoom(doc, prog(1, [0, 2], false, 0), [{ item: heater, x: 20.5, y: 9.5, roomId: 1 }], carry);
  p.checkpoint(doc, 'roomClear');
  for (let i = 0; i < 4; i++) p.pump();
  p.attachWorld(null);
  p.savePoint('menu');
  expect(p.actions.enhance(p.view().equipped.weapon!.uid)).toEqual({ ok: true });
  p.flushNow('pagehide');
  return p;
}
