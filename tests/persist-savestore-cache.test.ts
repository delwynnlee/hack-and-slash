/**
 * SaveStore write-path cache (SPEC §8.8; M2_PLAN §2.8 C persist-savestore-cache): after the first load or save
 * a save writes one encoded document and decodes nothing (two cheap signature reads, one write); an external
 * edit between saves (another tab, a newer build) is detected and the full read takes over, so no newer record
 * is ever overwritten; a failed write and `invalidate()` drop the cache. tests/save.test.ts covers the rest.
 * Inc 2 QA Q5: `hasExternalWrite()`, the non-writing two-instance check the profile runs on every store before a write.
 */
import { describe, expect, it } from 'vitest';
import { SaveStore } from '../src/persist/save';
import { decodeSlot, encodeSlot } from '../src/persist/saveCodec';
import { FaultyStorage } from './helpers/faultyStorage';

interface Doc { n: number }
const store = (storage: FaultyStorage, version = 1): SaveStore<Doc> => new SaveStore<Doc>({
  key: 't.doc', version, defaults: () => ({ n: 0 }), legacyKey: null, storage,
  validate: (d) => (d && typeof (d as Doc).n === 'number' ? { n: (d as Doc).n } : null),
  migrations: { 1: (d: unknown) => d },
});
const slot = (s: FaultyStorage, k: 'a' | 'b') => decodeSlot(s.entries().find(([key]) => key === `t.doc.${k}`)?.[1] ?? null);

describe('SaveStore write-path cache', () => {
  it('a cached save reads two signatures, writes once and never re-decodes', () => {
    const s = new FaultyStorage();
    const st = store(s);
    st.load();
    expect(st.fullReads).toBe(0);
    for (let i = 1; i <= 5; i++) expect(st.save({ n: i })).toBe(true);
    expect(st.fullReads).toBe(0);
    const tail = s.log.slice(-3);
    expect(tail.map((o) => o.op)).toEqual(['get', 'get', 'set']);
    expect(slot(s, 'a')).toMatchObject({ seq: 5, data: { n: 5 } });
    expect(slot(s, 'b')).toMatchObject({ seq: 4, data: { n: 4 } });
    expect(store(s).load()).toEqual({ n: 5 });
  });

  it('the first save without a load does one full read, then caches', () => {
    const s = new FaultyStorage();
    const st = store(s);
    st.save({ n: 1 });
    st.save({ n: 2 });
    expect(st.fullReads).toBe(1);
  });

  it('an external edit between saves is detected: the newer record survives and the sequence continues above it', () => {
    const s = new FaultyStorage();
    const st = store(s);
    st.save({ n: 1 });            // a, seq 1
    st.save({ n: 2 });            // b, seq 2
    // Another tab writes slot a with seq 7.
    s.setItem('t.doc.a', encodeSlot(7, 1, JSON.stringify({ n: 70 })));
    expect(st.save({ n: 3 })).toBe(true);
    expect(st.fullReads).toBe(2);
    expect(slot(s, 'a')).toMatchObject({ seq: 7, data: { n: 70 } });
    expect(slot(s, 'b')).toMatchObject({ seq: 8, data: { n: 3 } });
    expect(store(s).load()).toEqual({ n: 3 });
  });

  it('a newer build\'s record appearing after the cache was built is never overwritten', () => {
    const s = new FaultyStorage();
    const st = store(s);
    st.save({ n: 1 });            // a
    st.save({ n: 2 });            // b
    const future = encodeSlot(3, 2, JSON.stringify({ n: 999 }));
    s.setItem('t.doc.a', future); // a newer build wrote its record into a
    expect(st.save({ n: 3 })).toBe(true);
    expect(s.entries().find(([k]) => k === 't.doc.a')?.[1]).toBe(future);
    expect(slot(s, 'b')).toMatchObject({ seq: 4, version: 1, data: { n: 3 } });
    // …and with both slots newer the store turns read-only (save false, value kept in memory).
    s.setItem('t.doc.b', encodeSlot(4, 2, JSON.stringify({ n: 998 })));
    expect(st.save({ n: 4 })).toBe(false);
    expect(st.lastLoad.newerSlots).toBe(2);
    expect(st.load()).toEqual({ n: 4 });
  });

  it('a failed write drops the cache; invalidate() forces a re-read', () => {
    const s = new FaultyStorage();
    const st = store(s);
    st.save({ n: 1 });
    s.plan = { failAfterWrites: 0 };
    expect(st.save({ n: 2 })).toBe(false);
    s.plan = {};
    const before = st.fullReads;
    expect(st.save({ n: 3 })).toBe(true);
    expect(st.fullReads).toBe(before + 1);
    st.invalidate();
    st.save({ n: 4 });
    expect(st.fullReads).toBe(before + 2);
    expect(store(s).load()).toEqual({ n: 4 });
  });

  it('a removed slot (clear() by another owner) is noticed', () => {
    const s = new FaultyStorage();
    const st = store(s);
    st.save({ n: 1 });
    st.save({ n: 2 });
    s.removeItem('t.doc.b');
    st.save({ n: 3 });
    expect(store(s).load()).toEqual({ n: 3 });
    expect(slot(s, 'a')).toMatchObject({ data: { n: 1 } });
  });
});

describe('SaveStore.hasExternalWrite (Inc 2 QA Q5: the non-writing two-instance check)', () => {
  const guarded = (s: FaultyStorage): SaveStore<Doc> => new SaveStore<Doc>({
    key: 't.doc', version: 1, defaults: () => ({ n: 0 }), legacyKey: null, storage: s, refuseExternalWrites: true,
    validate: (d) => (d && typeof (d as Doc).n === 'number' ? { n: (d as Doc).n } : null),
  });
  const sets = (s: FaultyStorage, from: number): number => s.log.slice(from).filter((o) => o.op !== 'get').length;

  it('false for this instance\'s own writes: two signature reads while cached, header reads after invalidate(), no decode', () => {
    const s = new FaultyStorage();
    const st = guarded(s);
    st.load();
    st.save({ n: 1 });
    st.save({ n: 2 });
    const from = s.log.length;
    expect(st.hasExternalWrite()).toBe(false);
    expect(s.log.slice(from).map((o) => o.op)).toEqual(['get', 'get']);
    st.invalidate();
    const reads = st.fullReads;
    expect(st.hasExternalWrite()).toBe(false);
    expect(st.fullReads).toBe(reads);
    expect(st.conflict).toBe(false);
    expect(sets(s, from)).toBe(0);
    expect(st.save({ n: 3 })).toBe(true);
  });

  it('true when another instance wrote since this one loaded: conflict set, nothing written, the next save refused', () => {
    const s = new FaultyStorage();
    guarded(s).save({ n: 1 });
    const mine = guarded(s);
    const other = guarded(s);
    mine.load();
    other.load();
    expect(other.save({ n: 2 })).toBe(true);
    const from = s.log.length;
    const before = s.entries();
    expect(mine.hasExternalWrite()).toBe(true);
    expect(mine.conflict).toBe(true);
    expect(mine.hasExternalWrite()).toBe(true);
    expect(sets(s, from)).toBe(0);
    expect(s.entries()).toEqual(before);
    expect(mine.save({ n: 3 })).toBe(false);
    expect(guarded(s).load()).toEqual({ n: 2 });
    // The other (live) instance is never affected, and a load() clears the conflict.
    expect(other.hasExternalWrite()).toBe(false);
    mine.load();
    expect(mine.hasExternalWrite()).toBe(false);
  });

  it('a corrupt record with a high header sequence is confirmed by the full read and ignored; no option or no load = false', () => {
    const s = new FaultyStorage();
    const st = guarded(s);
    st.load();
    st.save({ n: 1 });
    const bad = encodeSlot(99, 1, JSON.stringify({ n: 9 })).replace('"n":9', '"n":8');   // checksum no longer matches
    s.setItem('t.doc.b', bad);
    const reads = st.fullReads;
    expect(st.hasExternalWrite()).toBe(false);
    expect(st.fullReads).toBe(reads + 1);
    expect(st.conflict).toBe(false);
    // Without refuseExternalWrites (settings, records, reports) and before any load or save: never a conflict.
    s.setItem('t.doc.b', encodeSlot(100, 1, JSON.stringify({ n: 100 })));
    const plain = store(s);
    plain.load();
    s.setItem('t.doc.a', encodeSlot(101, 1, JSON.stringify({ n: 101 })));
    expect(plain.hasExternalWrite()).toBe(false);
    expect(guarded(s).hasExternalWrite()).toBe(false);
    expect(st.hasExternalWrite()).toBe(true);
  });
});
