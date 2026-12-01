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
 *    HC_SAVES_OUT_INC2=tests/fixtures/saves/inc2/profile.json npx vitest run tests/persist-chain.test.ts — committed at
 *    the W0 delta, so its checkpoint was taken on the injected FIXTURE dungeon (contentHash 'w0', authored-fallback room
 *    ids; QA Q6). Frozen, never re-written: under the fixture dungeon it resumes 'exact'; under the REAL build (B's
 *    generator, `dungeonVersions()`) it is what any pre-release Inc 2 save is — it loads and resumes 'shifted', its
 *    ground rescued to `recovered` and nothing else touched (nothing silently lost).
 *  - `tests/fixtures/saves/inc2/profile-real.json` (QA Q6): the same typical profile taken on the REAL dungeon (room
 *    ids, doors and spawn sockets from `generateFloor`, the build's real versions), written by
 *    HC_SAVES_OUT_INC2_REAL=tests/fixtures/saves/inc2/profile-real.json npx vitest run tests/persist-chain.test.ts.
 *    The real build loaded it and resumed it 'exact', in a room and through a door of the regenerated floor, until Inc 3:
 *    B's GEN_VERSION 2 (R1) is the first deliberate bump, and its test now asserts 'shifted' with the rescue. A DELIBERATE
 *    genVersion / contentHash bump (SPEC §6.6) makes it resume 'shifted' instead: change that assertion consciously to
 *    'shifted' with the rescue checked (as the W0 fixture's test does) — never silently re-freeze the fixture. Layout
 *    drift without a version bump is guarded by tests/dungeon-gen.test.ts (golden layout hashes) and contentHash drift by
 *    tests/dungeon-dump.test.ts (committed generateFloor dumps).
 *  - Inc 3 (C): `tests/fixtures/saves/inc2/profile-floor3.json` (the lead's frozen real Inc 2 save mid floor 3, written by
 *    tests/meta-inc3-w0-stubs.test.ts) joins the chain: its stores load and equal their recorded values, load / view write
 *    nothing, and Continue resumes it 'exact' while GEN_VERSION is 1 and 'shifted' once B bumps it (R1 — that file's
 *    tests pin the shift in detail). Inc 3 changed NO save schema (HeroDoc / AccountDoc / RunDoc stay v1, no migration):
 *    every frozen profile (Inc 1, the three Inc 2 ones) takes a Vigil kill booked by this build (`recordVigilKill`) and
 *    reloads with it, nothing it held lost.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import { SHIFTED_NOTICE } from '../src/content/dungeons/ossuary/descents';
import { emptyExpeditionStats, enterRoom, nextFloor, recordRoom, roomStartOf } from '../src/meta/expedition';
import type { RunDoc } from '../src/meta/types';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore } from '../src/persist/hero';
import { createRecordsStore } from '../src/persist/records';
import { createReportsStore } from '../src/persist/reports';
import { createRunStore } from '../src/persist/run';
import { createSettingsStore } from '../src/persist/settings';
import { MemoryStorage } from '../src/persist/storage';
import { GEN_VERSION, dungeonVersions, generateFloor } from '../src/sim/dungeon/generate';
import { ossuarySpawnKey } from '../src/sim/dungeon/keys';
import type { DungeonLayout } from '../src/sim/dungeon/types';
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

  it('every committed frozen profile fixture is present (the chain tests below are skipped, not failed, without one)', () => {
    for (const f of [INC1, INC2, INC2_REAL, INC2_FLOOR3]) expect(fs.existsSync(f), path.relative(REPO_ROOT, f)).toBe(true);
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

  it.runIf(fs.existsSync(INC2))('the frozen W0-era Inc 2 profile under the REAL build: loads, resumes \'shifted\', its ground rescued, nothing lost (QA Q6)', () => {
    const f = JSON.parse(fs.readFileSync(INC2, 'utf8')) as { heroId: string; slots: Record<string, string>; values: { account: { wallet: unknown }; hero: HeroItems & { level: number }; run: RunDoc } };
    const real = dungeonVersions();
    // The fixture predates B's generator: its checkpoint names the W0 contentHash, so the real build judges it shifted.
    expect(f.values.run.contentHash).not.toBe(real.contentHash);
    const ground = f.values.run.ground.map((g) => g.item.uid);
    expect(ground.length).toBeGreaterThan(0);
    const m = new MemoryStorage();
    for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
    const p = createProfileService({ storage: m, seed: () => 1 });
    expect(p.load()).toMatchObject({ source: 'stored', heroId: f.heroId, reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 }, saveHealth: 'ok', run: 'shifted' });
    // Load and the view (Continue offered) write nothing.
    expect(p.view().expedition).not.toBeNull();
    for (const [k, val] of Object.entries(f.slots)) expect(m.getItem(k), k).toBe(val);
    const r = p.resumeExpedition(real)!;
    expect(r).toMatchObject({ kind: 'shifted', notice: SHIFTED_NOTICE, rescue: { rescued: ground.length, lost: 0 } });
    // The floor restarts at the regenerated floor's entry with the real versions; run, Descent, floor and carry kept.
    const layout = generateFloor(f.values.run.runSeed, f.values.run.descent, f.values.run.floor);
    expect(r.doc).toMatchObject({
      run: f.values.run.run, descent: f.values.run.descent, floor: f.values.run.floor, carry: f.values.run.carry, ...real,
      current: { roomId: layout.entry, arrival: 'entry', fromDoor: null }, ground: [],
    });
    expect(roomStartOf(r.doc, layout).room.id).toBe(layout.entry);
    // Nothing silently lost: every item the profile held is still held, the ground's items now in `recovered`; the
    // wallet and level unchanged. A reload sees the same (the rescue and the shifted checkpoint were written).
    const q = createProfileService({ storage: m, seed: () => 1 });
    expect(q.load()).toMatchObject({ saveHealth: 'ok', run: 'exact' });
    for (const v of [p.view(), q.view()]) {
      expect(v.recovered.map((i) => i.uid)).toEqual(ground);
      expect(heldUids(v)).toEqual([...heldUids(f.values.hero), ...ground].sort());
      expect(v.hero.level).toBe(f.values.hero.level);
      expect(v.wallet).toEqual(f.values.account.wallet);
    }
    expect(q.resumeExpedition(real)).toMatchObject({ kind: 'exact', doc: r.doc });
  });

  it.runIf(!!env.HC_SAVES_OUT_INC2_REAL)('writes the Inc 2 profile fixture taken on the REAL dungeon (tests/fixtures/saves/inc2/profile-real.json)', () => {
    const m = new MemoryStorage();
    const p = typicalInc2RealProfile(m);
    const heroId = p.view().heroId;
    const keys = ['hc.account.a', 'hc.account.b', `hc.hero.${heroId}.a`, `hc.hero.${heroId}.b`, `hc.run.${heroId}.a`, `hc.run.${heroId}.b`];
    const out = {
      key: 'inc2-profile-real', producedBy: 'tests/persist-chain.test.ts typicalInc2RealProfile() (M2 Inc 2 build, B\'s generator)',
      note: 'Real SaveStore slot strings of hc.account, hc.hero.<id> and hc.run.<id> (version 1 each); the checkpoint was taken on generateFloor with the build\'s real dungeonVersions(). Frozen: a later build must load it; it resumes exact until a deliberate genVersion / contentHash bump (then shifted).',
      heroId, versions: dungeonVersions(), slots: profileSlots(m, keys),
      values: { account: createAccountStore({ storage: m }).load(), hero: createHeroStore(heroId, { storage: m }).load(), run: createRunStore(heroId, { storage: m }).load() },
    };
    (fs as unknown as { mkdirSync(p: string, o: { recursive: boolean }): void }).mkdirSync(path.dirname(env.HC_SAVES_OUT_INC2_REAL as string), { recursive: true });
    fs.writeFileSync(env.HC_SAVES_OUT_INC2_REAL as string, `${JSON.stringify(out, null, 2)}\n`);
  });

  // Inc 3 (stream B, R1 — the conscious flip this test's header asks for): B's GEN_VERSION 2 (the 5 × 5 Vigil floor 3)
  // re-seeds every floor and moves contentHash, so this frozen real-dungeon Inc 2 profile (taken under GEN_VERSION 1)
  // now resumes 'shifted' — regenerated at its floor's entry, its ground rescued to `recovered`, nothing else touched —
  // exactly as the W0-era fixture above does. The fixture itself is NOT re-frozen.
  it.runIf(fs.existsSync(INC2_REAL))('the frozen real-dungeon Inc 2 profile loads, equals its values and resumes \'shifted\' under GEN_VERSION 2, its ground rescued (R1; QA Q6)', () => {
    const f = JSON.parse(fs.readFileSync(INC2_REAL, 'utf8')) as { heroId: string; slots: Record<string, string>; values: { account: { wallet: unknown }; hero: HeroItems & { level: number }; run: RunDoc } };
    const real = dungeonVersions();
    expect(f.values.run.genVersion).toBe(1);
    expect(real.genVersion).toBe(2);
    expect(f.values.run.contentHash).not.toBe(real.contentHash);
    const m = new MemoryStorage();
    for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
    expect(createAccountStore({ storage: m }).load()).toEqual(f.values.account);
    expect(createHeroStore(f.heroId, { storage: m }).load()).toEqual(f.values.hero);
    expect(createRunStore(f.heroId, { storage: m }).load()).toEqual(f.values.run);
    const ground = f.values.run.ground.map((g) => g.item.uid);
    expect(ground.length).toBeGreaterThan(0);
    const p = createProfileService({ storage: m, seed: () => 1 });
    expect(p.load()).toMatchObject({ source: 'stored', heroId: f.heroId, reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 }, saveHealth: 'ok', run: 'shifted' });
    // Load and the view write nothing.
    expect(p.view().expedition).not.toBeNull();
    for (const [k, val] of Object.entries(f.slots)) expect(m.getItem(k), k).toBe(val);
    const r = p.resumeExpedition(real)!;
    expect(r).toMatchObject({ kind: 'shifted', notice: SHIFTED_NOTICE, rescue: { rescued: ground.length, lost: 0 } });
    // The floor restarts at the regenerated floor's entry with this build's versions; run, Descent, floor and carry kept.
    const layout = generateFloor(f.values.run.runSeed, f.values.run.descent, f.values.run.floor);
    expect(r.doc).toMatchObject({
      run: f.values.run.run, descent: f.values.run.descent, floor: f.values.run.floor, carry: f.values.run.carry, ...real,
      current: { roomId: layout.entry, arrival: 'entry', fromDoor: null }, ground: [],
    });
    expect(roomStartOf(r.doc, layout).room.id).toBe(layout.entry);
    // Nothing silently lost: every item the profile held is still held, the ground's items now in `recovered`; wallet and
    // level unchanged; a reload resumes the shifted checkpoint 'exact'.
    const q = createProfileService({ storage: m, seed: () => 1 });
    expect(q.load()).toMatchObject({ saveHealth: 'ok', run: 'exact' });
    for (const v of [p.view(), q.view()]) {
      expect(v.recovered.map((i) => i.uid)).toEqual(ground);
      expect(heldUids(v)).toEqual([...heldUids(f.values.hero), ...ground].sort());
      expect(v.hero.level).toBe(f.values.hero.level);
      expect(v.wallet).toEqual(f.values.account.wallet);
    }
    expect(q.resumeExpedition(real)).toMatchObject({ kind: 'exact', doc: r.doc });
  });

  it('a typical Inc 2 profile taken on the REAL dungeon round-trips through a reload (resumed exact)', () => {
    const m = new MemoryStorage();
    const p = typicalInc2RealProfile(m);
    const q = createProfileService({ storage: m, seed: () => 1 });
    expect(q.load()).toMatchObject({ source: 'stored', run: 'exact', reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 } });
    expect(q.view().expedition).toEqual(p.view().expedition);
    expect(q.resumeExpedition(dungeonVersions())!.doc).toEqual(p.expedition());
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

  // ── Inc 3 (C): the frozen floor-3 save joins the chain; no schema change, so every frozen profile takes Inc 3 data ──

  it.runIf(fs.existsSync(INC2_FLOOR3))('the frozen Inc 2 floor-3 profile loads, equals its values, writes nothing on load, and resumes per GEN_VERSION (R1)', () => {
    const f = JSON.parse(fs.readFileSync(INC2_FLOOR3, 'utf8')) as { heroId: string; slots: Record<string, string>; values: { account: unknown; hero: unknown; run: RunDoc } };
    const m = new MemoryStorage();
    for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
    expect(createAccountStore({ storage: m }).load()).toEqual(f.values.account);
    expect(createHeroStore(f.heroId, { storage: m }).load()).toEqual(f.values.hero);
    expect(createRunStore(f.heroId, { storage: m }).load()).toEqual(f.values.run);
    const p = createProfileService({ storage: m, seed: () => 1 });
    expect(p.load()).toMatchObject({ source: 'stored', heroId: f.heroId, reconciled: { removed: 0, deduplicated: 0, groundDropped: 0 }, saveHealth: 'ok' });
    expect(p.view().expedition).toMatchObject({ descent: 1, floor: 3 });
    for (const [k, val] of Object.entries(f.slots)) expect(m.getItem(k), k).toBe(val);
    // R1: exact on the Inc 2 generator (GEN_VERSION 1); B's GEN_VERSION 2 makes it 'shifted' (meta-inc3-w0-stubs pins that).
    expect(p.resumeExpedition(dungeonVersions())!.kind).toBe(GEN_VERSION === 1 ? 'exact' : 'shifted');
  });

  it('every frozen profile takes a Vigil kill booked by this build and reloads with it, nothing it held lost (no migration)', () => {
    const fixtures = [INC1, INC2, INC2_REAL, INC2_FLOOR3].filter((x) => fs.existsSync(x));
    expect(fixtures.length).toBe(4);
    for (const file of fixtures) {
      const label = path.relative(REPO_ROOT, file);
      const f = JSON.parse(fs.readFileSync(file, 'utf8')) as { heroId: string; slots: Record<string, string> };
      const m = new MemoryStorage();
      for (const [k, v] of Object.entries(f.slots)) m.setItem(k, v);
      const p = createProfileService({ storage: m, seed: () => 1, dungeon: fixtureDungeon() });
      p.load();
      const before = { held: heldUids(p.view()), wallet: p.view().wallet, progress: p.view().progress! };
      expect(p.recordVigilKill(1, 77.5), label).toEqual({ descentsUnlocked: Math.max(2, before.progress.descentsUnlocked), firstOnDescent: true, firstEver: true });
      p.savePoint('menu');
      const q = createProfileService({ storage: m, seed: () => 1, dungeon: fixtureDungeon() });
      expect(q.load(), label).toMatchObject({ source: 'stored', heroId: f.heroId, saveHealth: 'ok' });
      expect(heldUids(q.view()), label).toEqual(before.held);
      expect(q.view().wallet, label).toEqual(before.wallet);
      expect(q.view().progress, label).toEqual({ ...before.progress, descentsUnlocked: Math.max(2, before.progress.descentsUnlocked), floorsCleared: before.progress.floorsCleared + 1 });
      expect(createHeroStore(f.heroId, { storage: m }).load()!.progress.vigilKills, label).toEqual([1]);
      expect(createAccountStore({ storage: m }).load()!.journal.bosses, label).toEqual({ vigil: { kills: 1, firstAtSec: expect.any(Number), bestSec: 77.5 } });
    }
  });
});

const INC2 = path.join(REPO_ROOT, 'tests/fixtures/saves/inc2/profile.json');
const INC2_REAL = path.join(REPO_ROOT, 'tests/fixtures/saves/inc2/profile-real.json');
const INC2_FLOOR3 = path.join(REPO_ROOT, 'tests/fixtures/saves/inc2/profile-floor3.json');

/** What a hero holds (worn, bag, recovered), for "nothing lost" checks over a view or a stored HeroDoc. */
interface HeroItems { equipped: Partial<Record<string, { uid: string }>>; bag: readonly ({ uid: string } | null)[]; recovered: readonly { uid: string }[] }
const heldUids = (h: HeroItems): string[] =>
  [...Object.values(h.equipped), ...h.bag, ...h.recovered].filter((i): i is { uid: string } => !!i).map((i) => i.uid).sort();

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

/**
 * The same typical Inc 2 profile taken on the REAL dungeon (QA Q6): no injected dungeon, the build's `dungeonVersions()`,
 * and every room id, door and spawn socket of the checkpoint read from B's `generateFloor` — the floor's entry (cleared
 * on the first visit, R12), the room behind one of its doors, the stairs to floor 2, two chambers there with kills in
 * the sealed room and an item left on the ground. Its kills' drop keys are in the stored ledger (destination first).
 */
function typicalInc2RealProfile(storage: MemoryStorage) {
  typicalProfile(storage);
  const p = createProfileService({ storage, now: () => 1_765_000_000_000, clock: () => 0, seed: () => 20261209 });
  p.load();
  const real = dungeonVersions();
  const carry = { lifeFrac: 0.8, rage: 10, potions: 2, potionFill: 0.5, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 1.5, 0] as [number, number, number], powerCooldowns: {} };
  p.beginExpedition(1, real);
  p.endExpedition('abandoned', { ...emptyExpeditionStats(), roomsCleared: 3, floorSec: [95] });
  const info = p.beginExpedition(1, real);
  const ledger = cloneLedger(info.ledger);
  let doc: RunDoc = info.doc;
  p.attachWorld({ ledger: () => ledger, hero: () => ({ level: 3, xp: 92.5 }), runDoc: () => doc });
  const prog = (roomId: number, killedSpawns: number[], cleared: boolean, fromDoor: number | null) => ({
    roomId, arrival: fromDoor === null ? 'entry' as const : 'door' as const, fromDoor, cleared, killedSpawns, chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: 1,
  });
  /** The entry of `layout` and the first door out of it (its id and the room behind it, which has the same door). */
  const firstStep = (layout: DungeonLayout): { entry: number; door: number; to: number; spawn: { x: number; y: number } } => {
    const entry = layout.rooms.find((r) => r.id === layout.entry)!;
    const d = entry.doors[0];
    const to = layout.rooms.find((r) => r.id === d.to)!;
    expect(to.doors.map((x) => x.id)).toContain(d.id);
    expect(to.spawns.length).toBeGreaterThan(1);
    return { entry: entry.id, door: d.id, to: to.id, spawn: to.spawns[0].pos };
  };
  const f1 = firstStep(generateFloor(info.runSeed, 1, 1));
  expect(doc.current.roomId).toBe(f1.entry);
  doc = enterRoom(recordRoom(doc, prog(f1.entry, [], true, null), [], carry), f1.to, 'door', f1.door);
  p.checkpoint(doc, 'transition');
  for (let i = 0; i < 4; i++) p.pump();
  ledger.rolledKeys.push(ossuarySpawnKey(info.run, 1, 1, f1.to, 0));
  p.lootSink().tryTakeItem(rollItem(new Rng(77), { uid: 'inc2fixture001', rarity: 'magic', itemLevel: 2, source: 'kill', areaId: 'ossuary', areaLevel: 2, heroLevel: 3, playSec: 700, baseId: 'heater', descent: 1, floor: 1 }));
  p.lootSink().addCurrency('ash', 40);
  p.completeFloor(1, 1);
  const floor2 = generateFloor(info.runSeed, 1, 2);
  doc = nextFloor(recordRoom(doc, prog(f1.to, [0], true, f1.door), [], carry), floor2, carry);
  p.checkpoint(doc, 'stairs');
  p.enterFloor(1, 2, floor2.areaLevel);
  const f2 = firstStep(floor2);
  expect(doc.current.roomId).toBe(f2.entry);
  const bow = rollItem(new Rng(78), { uid: 'inc2fixture002', rarity: 'common', itemLevel: 3, source: 'kill', areaId: 'ossuary', areaLevel: 3, heroLevel: 3, playSec: 760, baseId: 'bow', descent: 1, floor: 2 });
  doc = enterRoom(recordRoom(doc, prog(f2.entry, [], true, null), [], carry), f2.to, 'door', f2.door);
  ledger.rolledKeys.push(ossuarySpawnKey(info.run, 1, 2, f2.to, 0), ossuarySpawnKey(info.run, 1, 2, f2.to, 1));
  doc = recordRoom(doc, prog(f2.to, [0, 1], false, f2.door), [{ item: bow, x: f2.spawn.x, y: f2.spawn.y, roomId: f2.to }], carry);
  p.checkpoint(doc, 'roomClear');
  for (let i = 0; i < 4; i++) p.pump();
  p.attachWorld(null);
  p.savePoint('menu');
  expect(p.actions.enhance(p.view().equipped.weapon!.uid)).toEqual({ ok: true });
  p.flushNow('pagehide');
  return p;
}
