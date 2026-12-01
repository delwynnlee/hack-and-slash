import { describe, expect, it } from 'vitest';
import { checksumHex, fnv1a32 } from '../src/persist/checksum';
import { applyRun, createRecordsStore, defaultRecords, loadRecords, recordRun, validateRecords } from '../src/persist/records';
import { requestPersistentStorage, SaveStore } from '../src/persist/save';
import { decodeSlot, encodeSlot } from '../src/persist/saveCodec';
import { MemoryStorage, probeStorage, type KeyValueStorage } from '../src/persist/storage';

/** localStorage stand-in that can be told to fail. */
class FakeLocalStorage implements KeyValueStorage {
  readonly map = new Map<string, string>();
  failWrites = false;
  failReads = false;
  writes = 0;
  getItem(key: string): string | null {
    if (this.failReads) throw new Error('SecurityError');
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.writes++;
    this.map.set(key, value);
  }
  removeItem(key: string): void { this.map.delete(key); }
}

interface Doc { name: string; score: number }

const validateDoc = (d: unknown): Doc | null => {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (typeof o.name !== 'string' || typeof o.score !== 'number' || !Number.isFinite(o.score)) return null;
  return { name: o.name, score: Math.max(0, o.score) };
};

function makeStore(storage: KeyValueStorage, version = 1, migrations: Record<number, (old: any) => any> = {}): SaveStore<Doc> {
  return new SaveStore<Doc>({ key: 'test.doc', version, defaults: () => ({ name: 'none', score: 0 }), validate: validateDoc, migrations, storage });
}

describe('FNV-1a checksum', () => {
  it('matches the reference vectors', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
    expect(checksumHex('a')).toBe('e40c292c');
  });
});

describe('slot codec', () => {
  it('round-trips and rejects tampering', () => {
    const raw = encodeSlot(7, 2, '{"a":"x|y"}');
    expect(decodeSlot(raw)).toEqual({ seq: 7, version: 2, data: { a: 'x|y' } });
    expect(decodeSlot(raw.replace('x|y', 'x|z'))).toBeNull();
    expect(decodeSlot('HC|1|1|deadbeef')).toBeNull();
    expect(decodeSlot('garbage')).toBeNull();
    expect(decodeSlot(null)).toBeNull();
  });
});

describe('SaveStore', () => {
  it('round-trips through storage', () => {
    const ls = new FakeLocalStorage();
    makeStore(ls).save({ name: 'Revenant', score: 42 });
    const fresh = makeStore(ls);
    expect(fresh.load()).toEqual({ name: 'Revenant', score: 42 });
    expect(fresh.lastLoad.source).toBe('newest');
  });

  it('alternates A/B slots with increasing sequence numbers', () => {
    const ls = new FakeLocalStorage();
    const store = makeStore(ls);
    store.save({ name: 'one', score: 1 });
    expect(store.lastLoad).toMatchObject({ slot: 'a', seq: 1 });
    store.save({ name: 'two', score: 2 });
    expect(store.lastLoad).toMatchObject({ slot: 'b', seq: 2 });
    store.save({ name: 'three', score: 3 });
    expect(store.lastLoad).toMatchObject({ slot: 'a', seq: 3 });
    expect(decodeSlot(ls.map.get('test.doc.a') ?? null)?.data).toEqual({ name: 'three', score: 3 });
    expect(decodeSlot(ls.map.get('test.doc.b') ?? null)?.data).toEqual({ name: 'two', score: 2 });
  });

  it('falls back to the older slot when the newest is corrupted', () => {
    const ls = new FakeLocalStorage();
    const store = makeStore(ls);
    store.save({ name: 'old', score: 1 });
    store.save({ name: 'new', score: 2 });
    ls.map.set('test.doc.b', (ls.map.get('test.doc.b') as string).slice(0, -3));
    const fresh = makeStore(ls);
    expect(fresh.load()).toEqual({ name: 'old', score: 1 });
    expect(fresh.lastLoad).toMatchObject({ source: 'fallback', slot: 'a', rejectedSlots: 1 });
  });

  it('falls back when the newest slot passes its checksum but fails validation', () => {
    const ls = new FakeLocalStorage();
    makeStore(ls).save({ name: 'good', score: 5 });
    ls.map.set('test.doc.b', encodeSlot(9, 1, '{"name":42}'));
    const fresh = makeStore(ls);
    expect(fresh.load()).toEqual({ name: 'good', score: 5 });
    expect(fresh.lastLoad.source).toBe('fallback');
  });

  it('overwrites the corrupt slot (never the good one) on the next save', () => {
    const ls = new FakeLocalStorage();
    const store = makeStore(ls);
    store.save({ name: 'good', score: 1 });
    ls.map.set('test.doc.b', 'HC|5|1|00000000|{broken');
    store.save({ name: 'newer', score: 2 });
    expect(decodeSlot(ls.map.get('test.doc.a') ?? null)?.data).toEqual({ name: 'good', score: 1 });
    expect(decodeSlot(ls.map.get('test.doc.b') ?? null)?.data).toEqual({ name: 'newer', score: 2 });
    expect(makeStore(ls).load()).toEqual({ name: 'newer', score: 2 });
  });

  it('returns defaults when both slots are corrupt', () => {
    const ls = new FakeLocalStorage();
    ls.map.set('test.doc.a', 'HC|1|1|12345678|{"name":"x","score":1}');
    ls.map.set('test.doc.b', '{not even close');
    const store = makeStore(ls);
    expect(store.load()).toEqual({ name: 'none', score: 0 });
    expect(store.lastLoad).toMatchObject({ source: 'defaults', rejectedSlots: 2 });
  });

  it('migrates a legacy (version 0) document stored under the bare key', () => {
    const ls = new FakeLocalStorage();
    ls.map.set('test.doc', JSON.stringify({ title: 'Legacy', points: '17' }));
    const store = makeStore(ls, 2, {
      0: (old) => ({ name: old.title, points: Number(old.points) }),
      1: (old) => ({ name: old.name, score: old.points }),
    });
    expect(store.load()).toEqual({ name: 'Legacy', score: 17 });
    expect(store.lastLoad).toMatchObject({ source: 'legacy', migratedFrom: 0 });
    store.save(store.load());
    expect(makeStore(ls, 2).load()).toEqual({ name: 'Legacy', score: 17 });
  });

  it('migrates enveloped data from an older version and rejects unknown versions', () => {
    const ls = new FakeLocalStorage();
    ls.map.set('test.doc.a', encodeSlot(3, 1, JSON.stringify({ name: 'v1', points: 9 })));
    const v2 = makeStore(ls, 2, { 1: (old) => ({ name: old.name, score: old.points }) });
    expect(v2.load()).toEqual({ name: 'v1', score: 9 });
    expect(v2.lastLoad.migratedFrom).toBe(1);

    // No migration path from version 1 → treated as unusable.
    expect(makeStore(ls, 2).load()).toEqual({ name: 'none', score: 0 });
    // Saved by a newer build → ignored rather than misread.
    ls.map.set('test.doc.a', encodeSlot(4, 5, JSON.stringify({ name: 'future', score: 1 })));
    expect(makeStore(ls, 2).load()).toEqual({ name: 'none', score: 0 });
  });

  it('keeps working in memory when storage throws', () => {
    const ls = new FakeLocalStorage();
    const store = makeStore(ls);
    store.save({ name: 'persisted', score: 1 });
    ls.failWrites = true;
    expect(store.save({ name: 'memory only', score: 2 })).toBe(false);
    expect(store.load()).toEqual({ name: 'memory only', score: 2 });
    ls.failReads = true;
    expect(store.load()).toEqual({ name: 'memory only', score: 2 });
    expect(makeStore(ls).load()).toEqual({ name: 'none', score: 0 });
  });

  it('exports and imports a validated backup string', () => {
    const src = makeStore(new FakeLocalStorage());
    src.save({ name: 'Ünïcode Ω run', score: 1234 });
    const backup = src.exportString();
    expect(backup.startsWith('HCX1.')).toBe(true);

    const dst = makeStore(new FakeLocalStorage());
    const res = dst.importString(`  ${backup.slice(0, 20)}\n${backup.slice(20)} `);
    expect(res).toEqual({ ok: true, value: { name: 'Ünïcode Ω run', score: 1234 }, saved: true });
    expect(dst.load()).toEqual({ name: 'Ünïcode Ω run', score: 1234 });
  });

  it('rejects malformed, tampered, foreign and future backups', () => {
    const store = makeStore(new FakeLocalStorage());
    const backup = store.exportString({ name: 'x', score: 1 });
    expect(store.importString('hello')).toEqual({ ok: false, error: 'format' });
    expect(store.importString('HCX1.%%%')).toEqual({ ok: false, error: 'format' });
    const body = atob(backup.slice(5)).replace('"score":1', '"score":9');
    expect(store.importString('HCX1.' + btoa(body))).toEqual({ ok: false, error: 'checksum' });
    const other = new SaveStore<Doc>({ key: 'other.key', version: 1, defaults: () => ({ name: '', score: 0 }), validate: validateDoc, storage: new MemoryStorage() });
    expect(store.importString(other.exportString({ name: 'x', score: 1 }))).toEqual({ ok: false, error: 'key' });
    const future = makeStore(new MemoryStorage(), 3, { 1: (o) => o, 2: (o) => o });
    expect(store.importString(future.exportString({ name: 'x', score: 1 }))).toEqual({ ok: false, error: 'version' });
    const invalid = new SaveStore<unknown>({ key: 'test.doc', version: 1, defaults: () => null, validate: (d) => d, storage: new MemoryStorage() });
    expect(store.importString(invalid.exportString({ nope: true }))).toEqual({ ok: false, error: 'invalid' });
  });

  it('migrates older backups on import', () => {
    const v1 = new SaveStore<unknown>({ key: 'test.doc', version: 1, defaults: () => null, validate: (d) => d, storage: new MemoryStorage() });
    const backup = v1.exportString({ name: 'old', points: 3 });
    const v2 = makeStore(new MemoryStorage(), 2, { 1: (old) => ({ name: old.name, score: old.points }) });
    expect(v2.importString(backup)).toMatchObject({ ok: true, value: { name: 'old', score: 3 } });
  });

  it('clear() removes both slots and the legacy key', () => {
    const ls = new FakeLocalStorage();
    const store = makeStore(ls);
    store.save({ name: 'a', score: 1 });
    store.save({ name: 'b', score: 2 });
    ls.map.set('test.doc', '{}');
    store.clear();
    expect(ls.map.size).toBe(0);
    expect(store.load()).toEqual({ name: 'none', score: 0 });
  });
});

describe('SaveStore rollback safety (a newer build\'s save is never destroyed)', () => {
  it('an older build writes to the other slot when slot a holds a newer record', () => {
    const ls = new FakeLocalStorage();
    const future = encodeSlot(7, 2, JSON.stringify({ name: 'future', score: 5000 }));
    ls.map.set('test.doc.a', future);
    const v1 = makeStore(ls, 1);
    expect(v1.load()).toEqual({ name: 'none', score: 0 });
    expect(v1.lastLoad).toMatchObject({ source: 'defaults', rejectedSlots: 1, newerSlots: 1 });
    expect(v1.save({ name: 'old build', score: 1 })).toBe(true);
    expect(ls.map.get('test.doc.a')).toBe(future);
    expect(decodeSlot(ls.map.get('test.doc.b')!)).toMatchObject({ seq: 8, version: 1 });
    // Saving again keeps rotating away from the newer slot.
    expect(v1.save({ name: 'old build', score: 2 })).toBe(true);
    expect(ls.map.get('test.doc.a')).toBe(future);
    expect(v1.load()).toEqual({ name: 'old build', score: 2 });
    // Back on the newer build: it prefers its own (higher-version) record over the rollback's later
    // write, and its next save replaces the rollback slot, not its own.
    const v2 = makeStore(ls, 2, { 1: (old) => old });
    expect(v2.load()).toEqual({ name: 'future', score: 5000 });
    expect(v2.lastLoad).toMatchObject({ slot: 'a', source: 'newest' });
    v2.save({ name: 'future', score: 5001 });
    expect(decodeSlot(ls.map.get('test.doc.b')!)).toMatchObject({ version: 2, data: { score: 5001 } });
  });

  it('an older build keeps the slot it loaded from when the other slot is newer', () => {
    const ls = new FakeLocalStorage();
    const future = encodeSlot(9, 3, JSON.stringify({ name: 'future', score: 1 }));
    ls.map.set('test.doc.a', future);
    ls.map.set('test.doc.b', encodeSlot(4, 1, JSON.stringify({ name: 'mine', score: 3 })));
    const v1 = makeStore(ls, 1);
    expect(v1.load()).toEqual({ name: 'mine', score: 3 });
    expect(v1.save({ name: 'mine', score: 4 })).toBe(true);
    expect(ls.map.get('test.doc.a')).toBe(future);
    expect(v1.load()).toEqual({ name: 'mine', score: 4 });
  });

  it('with both slots newer the store is read-only: save reports false and keeps the value in memory', () => {
    const ls = new FakeLocalStorage();
    const a = encodeSlot(5, 2, JSON.stringify({ name: 'fa', score: 1 }));
    const b = encodeSlot(6, 2, JSON.stringify({ name: 'fb', score: 2 }));
    ls.map.set('test.doc.a', a);
    ls.map.set('test.doc.b', b);
    const v1 = makeStore(ls, 1);
    expect(v1.save({ name: 'session', score: 9 })).toBe(false);
    expect(ls.map.get('test.doc.a')).toBe(a);
    expect(ls.map.get('test.doc.b')).toBe(b);
    expect(v1.lastLoad.newerSlots).toBe(2);
    expect(v1.load()).toEqual({ name: 'session', score: 9 });
  });

  it('remove() (Inc 2, the run checkpoint) never deletes a newer build\'s slot, and the next save continues the sequence', () => {
    const ls = new FakeLocalStorage();
    const future = encodeSlot(9, 2, JSON.stringify({ name: 'future', score: 1 }));
    ls.map.set('test.doc.a', future);
    ls.map.set('test.doc.b', encodeSlot(4, 1, JSON.stringify({ name: 'mine', score: 3 })));
    ls.map.set('test.doc', '{"name":"legacy","score":1}');
    const v1 = makeStore(ls, 1);
    expect(v1.load()).toEqual({ name: 'mine', score: 3 });
    expect(v1.remove()).toBe(true);
    expect(ls.map.get('test.doc.a')).toBe(future);
    expect(ls.map.has('test.doc.b')).toBe(false);
    expect(ls.map.has('test.doc')).toBe(false);
    expect(v1.lastLoad).toMatchObject({ source: 'defaults', newerSlots: 1 });
    expect(v1.load()).toEqual({ name: 'none', score: 0 });
    // A later save writes the free slot, above every sequence number seen (the newer slot's 9).
    expect(v1.save({ name: 'again', score: 1 })).toBe(true);
    expect(ls.map.get('test.doc.a')).toBe(future);
    expect(decodeSlot(ls.map.get('test.doc.b')!)).toMatchObject({ seq: 10, version: 1 });
  });

  it('remove() with refuseExternalWrites: refused (conflict, nothing removed) when another instance wrote since; the sequence carries on', () => {
    const ls = new FakeLocalStorage();
    const mk = (): SaveStore<Doc> => new SaveStore<Doc>({
      key: 'test.doc', version: 1, defaults: () => ({ name: 'none', score: 0 }), validate: validateDoc, storage: ls, refuseExternalWrites: true,
    });
    mk().save({ name: 'start', score: 1 });
    const tab1 = mk();
    const tab2 = mk();
    tab1.load(); tab2.load();
    // Tab 2 removes the record and writes a new one ONCE: its sequence number continues above the removed one.
    expect(tab2.remove()).toBe(true);
    expect(tab2.save({ name: 'tab2 live', score: 2 })).toBe(true);
    expect(decodeSlot(ls.map.get(`test.doc.${tab2.lastLoad.slot}`)!)?.seq).toBe(2);
    // Tab 1 (stale) may neither remove nor overwrite it.
    const before = [...ls.map.entries()];
    expect(tab1.remove()).toBe(false);
    expect(tab1.conflict).toBe(true);
    expect([...ls.map.entries()]).toEqual(before);
    expect(tab1.save({ name: 'tab1', score: 3 })).toBe(false);
    expect(mk().load()).toEqual({ name: 'tab2 live', score: 2 });
    // Its own removal still works for the instance that is current.
    expect(tab2.remove()).toBe(true);
    expect(mk().load()).toEqual({ name: 'none', score: 0 });
  });

  it('remove() then invalidate() (onVisible): the next save still writes above every seq seen, so a stale instance conflicts', () => {
    const ls = new FakeLocalStorage();
    const mk = (): SaveStore<Doc> => new SaveStore<Doc>({
      key: 'test.doc', version: 1, defaults: () => ({ name: 'none', score: 0 }), validate: validateDoc, storage: ls, refuseExternalWrites: true,
    });
    const a = mk();
    a.load();
    for (let i = 1; i <= 5; i++) expect(a.save({ name: `a${i}`, score: i })).toBe(true);
    const b = mk();
    expect(b.load()).toEqual({ name: 'a5', score: 5 });
    expect(a.remove()).toBe(true);
    a.invalidate();
    expect(a.save({ name: 'a new', score: 6 })).toBe(true);
    expect(decodeSlot(ls.map.get(`test.doc.${a.lastLoad.slot}`)!)?.seq).toBe(6);
    // B loaded seq 5: A's new record is above it, so B sees the external write and may not overwrite it.
    expect(b.hasExternalWrite()).toBe(true);
    expect(b.save({ name: 'b stale', score: 0 })).toBe(false);
    expect(mk().load()).toEqual({ name: 'a new', score: 6 });
  });

  it('lab records: a rollback never wipes a newer build\'s lifetime record', () => {
    const ls = new FakeLocalStorage();
    const newer = encodeSlot(7, 2, JSON.stringify({ ...defaultRecords(), totalKills: 5000, runs: 120 }));
    ls.map.set('hc.records.a', newer);
    const store = createRecordsStore(ls);
    store.save(applyRun(store.load(), { tier: 'hollow', wave: 2, victory: false, timeSec: 40, kills: 6 }).records);
    expect(ls.map.get('hc.records.a')).toBe(newer);
  });
});

describe('storage helpers', () => {
  it('probeStorage rejects throwing or missing storage', () => {
    const broken = new FakeLocalStorage();
    broken.failWrites = true;
    expect(probeStorage(broken)).toBeNull();
    expect(probeStorage(undefined)).toBeNull();
    const ok = new FakeLocalStorage();
    expect(probeStorage(ok)).toBe(ok);
    expect(ok.map.size).toBe(0);
  });

  it('requestPersistentStorage uses navigator.storage when available', async () => {
    expect(await requestPersistentStorage({})).toBe(false);
    expect(await requestPersistentStorage({ storage: { persisted: async () => true, persist: async () => false } })).toBe(true);
    expect(await requestPersistentStorage({ storage: { persisted: async () => false, persist: async () => true } })).toBe(true);
    expect(await requestPersistentStorage({ storage: { persist: async () => { throw new Error('denied'); } } })).toBe(false);
  });
});

describe('lab records', () => {
  it('validates and repairs stored records', () => {
    expect(validateRecords(null)).toBeNull();
    expect(validateRecords([])).toBeNull();
    const repaired = validateRecords({ bestWave: { hollow: 4.7, risen: -2, ascendant: 'x' }, fastestVictorySec: { hollow: 0, risen: 512.5 }, totalKills: NaN, runs: 3 });
    expect(repaired).toEqual({
      bestWave: { hollow: 4, risen: 0, ascendant: 0 },
      fastestVictorySec: { hollow: null, risen: 512.5, ascendant: null },
      totalKills: 0,
      runs: 3,
    });
  });

  it('applyRun detects new best waves and faster victories without mutating input', () => {
    const base = defaultRecords();
    const first = applyRun(base, { tier: 'risen', wave: 6, victory: false, timeSec: 300, kills: 40 });
    expect(base.bestWave.risen).toBe(0);
    expect(first).toMatchObject({ newRecord: true, newBestWave: true, newFastestVictory: false });
    expect(first.records).toMatchObject({ totalKills: 40, runs: 1 });

    const same = applyRun(first.records, { tier: 'risen', wave: 6, victory: false, timeSec: 200, kills: 10 });
    expect(same.newRecord).toBe(false);

    const win = applyRun(same.records, { tier: 'risen', wave: 10, victory: true, timeSec: 640, kills: 90 });
    expect(win).toMatchObject({ newRecord: true, newBestWave: true, newFastestVictory: true });
    const slower = applyRun(win.records, { tier: 'risen', wave: 10, victory: true, timeSec: 700, kills: 90 });
    expect(slower.newRecord).toBe(false);
    const faster = applyRun(slower.records, { tier: 'risen', wave: 10, victory: true, timeSec: 600, kills: 90 });
    expect(faster).toMatchObject({ newRecord: true, newBestWave: false, newFastestVictory: true });
    expect(faster.records.fastestVictorySec.risen).toBe(600);
    expect(faster.records.runs).toBe(5);
  });

  it('recordRun persists through the A/B store', () => {
    const ls = new FakeLocalStorage();
    recordRun({ tier: 'hollow', wave: 3, victory: false, timeSec: 120, kills: 11 }, ls);
    const update = recordRun({ tier: 'hollow', wave: 2, victory: false, timeSec: 80, kills: 5 }, ls);
    expect(update.newRecord).toBe(false);
    expect(loadRecords(ls)).toMatchObject({ bestWave: { hollow: 3 }, totalKills: 16, runs: 2 });
    expect(ls.map.has('hc.records.a') && ls.map.has('hc.records.b')).toBe(true);
    expect(createRecordsStore(ls).load().runs).toBe(2);
  });
});
