/**
 * Quota gate (SPEC §8.6; M2_PLAN §1.1 #4, §2.8 C persist-quota): every store at its worst case in BOTH slots —
 * settings, records, reports at the cap with the 3-newest override, the owner's account and hero, and the
 * `hc.dev.` debug profile — fits in ≤ 2.0 M UTF-16 characters (WebKit ≈ 2.5 M). The real stores write into a
 * FaultyStorage that counts characters like WebKit (keys + values). Inc 4 adds the tester profiles, the run and
 * the stash here. Also: the reports cap itself, and storageUsage.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore } from '../src/persist/hero';
import { QUOTA_BUDGET_CHARS, storageUsage } from '../src/persist/quota';
import { defaultRecords, createRecordsStore } from '../src/persist/records';
import {
  REPORTS_KEEP_NEWEST, REPORTS_SLOT_MAX_CHARS, REPORT_TEXT_MAX, capReports, createReportsStore, deleteOldReports, upsertReport, defaultReports, type ReportEntry,
} from '../src/persist/reports';
import { createSettingsStore } from '../src/persist/settings';
import { MemoryStorage } from '../src/persist/storage';
import { FaultyStorage } from './helpers/faultyStorage';
import { worstAccount, worstHero } from './fixtures/saves/inc1/worstCase';

const bigReport = (i: number): ReportEntry => ({ id: `run-${i}`, kind: 'run', title: `Courtyard Spoils run ${i}`, savedAt: 1_800_000_000_000 + i, text: `#`.repeat(REPORT_TEXT_MAX) });

describe('reports cap (SPEC §8.1)', () => {
  it('drops the oldest beyond 150 K per slot but always keeps the 3 newest', () => {
    let list = defaultReports();
    for (let i = 0; i < 10; i++) list = upsertReport(list, bigReport(i));
    expect(list.entries.map((e) => e.id)).toEqual(['run-9', 'run-8', 'run-7']);
    expect(JSON.stringify(list).length).toBeGreaterThan(REPORTS_SLOT_MAX_CHARS);   // the 3-newest override
    expect(JSON.stringify(list).length).toBeLessThanOrEqual(180_000 + 500);
    const small = Array.from({ length: 10 }, (_, i) => ({ ...bigReport(i), text: 'x'.repeat(10_000) }));
    const capped = capReports({ entries: small.reverse() });
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(REPORTS_SLOT_MAX_CHARS);
    expect(capped.entries[0].id).toBe('run-9');
    expect(capped.entries.length).toBeGreaterThan(REPORTS_KEEP_NEWEST);
  });

  it('deleteOldReports keeps the newest n', () => {
    const storage = new MemoryStorage();
    const store = createReportsStore(storage);
    let list = defaultReports();
    for (let i = 0; i < 6; i++) list = upsertReport(list, { ...bigReport(i), text: 'short' });
    store.save(list);
    expect(deleteOldReports(2, storage)).toBe(4);
    expect(createReportsStore(storage).load().entries.map((e) => e.id)).toEqual(['run-5', 'run-4']);
    expect(deleteOldReports(5, storage)).toBe(0);
  });
});

describe('quota gate (SPEC §8.6)', () => {
  it(`every Inc 1 store at its worst case in both slots ≤ ${QUOTA_BUDGET_CHARS} chars`, () => {
    const storage = new FaultyStorage();
    const twice = (save: () => boolean): void => { expect(save()).toBe(true); expect(save()).toBe(true); };
    const settings = createSettingsStore(storage);
    twice(() => settings.save({ ...DEFAULT_SETTINGS }));
    const records = createRecordsStore(storage);
    twice(() => records.save({ ...defaultRecords(), totalKills: 9_999_999, runs: 99_999, bestWave: { hollow: 10, risen: 10, ascendant: 10 }, fastestVictorySec: { hollow: 999.9, risen: 999.9, ascendant: 999.9 } }));
    const reports = createReportsStore(storage);
    let list = defaultReports();
    for (let i = 0; i < 12; i++) list = upsertReport(list, bigReport(i));
    twice(() => reports.save(list));
    const hero = worstHero();
    for (const prefix of ['hc.', 'hc.dev.'] as const) {
      const hs = createHeroStore(hero.heroId, { storage, prefix });
      twice(() => hs.save(hero));
      const as = createAccountStore({ storage, prefix });
      twice(() => as.save(worstAccount()));
    }
    const total = storage.totalChars();
    expect(total).toBeLessThanOrEqual(QUOTA_BUDGET_CHARS);
    // The measured total is far below the gate in Inc 1 (owner + dev profile + reports).
    expect(total).toBeLessThan(1_000_000);
    const usage = storageUsage(storage, storage.entries().map(([k]) => k));
    expect(usage.totalChars).toBe(total);
    expect(usage.keys[0].key.startsWith('hc.reports.')).toBe(true);
  });

  it('storageUsage lists hc.* keys of an enumerable storage, largest first', () => {
    const ls = new Map<string, string>([['hc.a', 'xx'], ['hc.bbb', 'y'.repeat(50)], ['other', 'z'.repeat(99)]]);
    const enumerable = {
      get length() { return ls.size; }, key: (i: number) => [...ls.keys()][i] ?? null,
      getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => { ls.set(k, v); }, removeItem: (k: string) => { ls.delete(k); },
    };
    const u = storageUsage(enumerable);
    expect(u.keys.map((k) => k.key)).toEqual(['hc.bbb', 'hc.a']);
    expect(u.totalChars).toBe('hc.bbb'.length + 50 + 'hc.a'.length + 2);
  });
});
