/**
 * Recent playtest reports (src/persist/reports.ts): upsert by run id, newest first, at most ten,
 * survives a reload (A/B slots + checksum like every save), repairs malformed data, truncates huge texts.
 */
import { describe, expect, it } from 'vitest';
import {
  createReportsStore, defaultReports, loadReports, RECENT_REPORTS_MAX, REPORT_TEXT_MAX, REPORTS_KEY, saveReportEntry, upsertReport, validateReports,
  type ReportEntry,
} from '../src/persist/reports';
import { MemoryStorage } from '../src/persist/storage';

const entry = (id: string, savedAt: number, over: Partial<ReportEntry> = {}): ReportEntry => ({ id, kind: 'run', title: `Run ${id}`, savedAt, text: `### report ${id}`, ...over });

describe('recent playtest reports', () => {
  it('upserts by id at the front and keeps the newest ten', () => {
    let list = defaultReports();
    for (let i = 0; i < 14; i++) list = upsertReport(list, entry(`r${i}`, i));
    expect(list.entries).toHaveLength(RECENT_REPORTS_MAX);
    expect(list.entries[0].id).toBe('r13');
    expect(list.entries.at(-1)?.id).toBe('r4');
    list = upsertReport(list, entry('r8', 100, { text: 'updated' }));
    expect(list.entries).toHaveLength(RECENT_REPORTS_MAX);
    expect(list.entries[0]).toMatchObject({ id: 'r8', text: 'updated' });
    expect(list.entries.filter((e) => e.id === 'r8')).toHaveLength(1);
  });

  it('survives a reload (app kill) through the save store', () => {
    const storage = new MemoryStorage();
    saveReportEntry(entry('a', 1), storage);
    saveReportEntry(entry('b', 2, { kind: 'soak', title: 'Soak 30:00 · medium · stable' }), storage);
    saveReportEntry(entry('a', 3, { text: 'final' }), storage);
    // A fresh store on the same storage = the next launch.
    const loaded = loadReports(storage);
    expect(loaded.entries.map((e) => e.id)).toEqual(['a', 'b']);
    expect(loaded.entries[0].text).toBe('final');
    expect(loaded.entries[1].kind).toBe('soak');
    expect(storage.getItem(`${REPORTS_KEY}.a`) ?? storage.getItem(`${REPORTS_KEY}.b`)).toBeTruthy();
  });

  it('falls back to the other slot when the newest write is corrupt', () => {
    const storage = new MemoryStorage();
    const store = createReportsStore(storage);
    store.save(upsertReport(defaultReports(), entry('old', 1)));
    store.save(upsertReport(store.load(), entry('new', 2)));
    const slot = store.lastLoad.slot as 'a' | 'b';
    storage.setItem(`${REPORTS_KEY}.${slot}`, 'garbage');
    expect(loadReports(storage).entries.map((e) => e.id)).toEqual(['old']);
  });

  it('repairs malformed data: drops bad entries and duplicates, sorts, caps', () => {
    const raw = {
      entries: [
        entry('x', 5), { id: '', text: 'no id' }, { id: 'y' }, null, 'str', entry('x', 9), entry('z', 7, { kind: 'weird' as never }),
        ...Array.from({ length: 12 }, (_, i) => entry(`n${i}`, i)),
      ],
    };
    const v = validateReports(raw)!;
    expect(v.entries).toHaveLength(RECENT_REPORTS_MAX);
    expect(v.entries[0].id).toBe('n11');
    expect(v.entries.map((e) => e.id)).toContain('z');
    expect(v.entries.find((e) => e.id === 'z')?.kind).toBe('run');
    expect(new Set(v.entries.map((e) => e.id)).size).toBe(v.entries.length);
    expect(validateReports(null)).toBeNull();
    expect(validateReports([])).toBeNull();
    expect(validateReports({})).toEqual(defaultReports());
  });

  it('truncates a runaway report text', () => {
    const list = upsertReport(defaultReports(), entry('big', 1, { text: 'x'.repeat(REPORT_TEXT_MAX + 500) }));
    expect(list.entries[0].text.length).toBeLessThan(REPORT_TEXT_MAX + 40);
    expect(list.entries[0].text.endsWith('(report truncated)')).toBe(true);
  });

  it('keeps working in memory when storage refuses writes', () => {
    const storage = new MemoryStorage();
    storage.setItem = () => { throw new Error('quota'); };
    const next = saveReportEntry(entry('m', 1), storage);
    expect(next.entries[0].id).toBe('m');
  });
});
