/**
 * The save chain (SPEC §8.3; M1_PLAN §1.1 #5): every earlier fixture loads in this build, side by side.
 *  - The M1 fixtures (tests/fixtures/saves/m1/: settings, records, reports) and an Inc 1 profile on ONE storage:
 *    the profile boots, plays and saves without ever touching an M1 key, and the M1 stores still load unchanged.
 *  - tests/fixtures/saves/inc1/profile.json: real `hc.account` / `hc.hero.<id>` slot strings written by this build
 *    from a typical early profile (a few courtyard runs: items, an equip, a salvage, currency, Lv 3). It loads with
 *    nothing to reconcile and equals its recorded values. Refresh (stream C / lead, only with a migration for any
 *    schema change): HC_SAVES_OUT=tests/fixtures/saves/inc1/profile.json npx vitest run tests/persist-chain.test.ts
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore } from '../src/persist/hero';
import { createRecordsStore } from '../src/persist/records';
import { createReportsStore } from '../src/persist/reports';
import { createSettingsStore } from '../src/persist/settings';
import { MemoryStorage } from '../src/persist/storage';
import { rollItem } from '../src/sim/items/roll';
import type { Rarity } from '../src/sim/items/types';
import { cloneLedger } from '../src/sim/loot/ledger';
import { env, fs, path, REPO_ROOT } from './helpers/node';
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
});
