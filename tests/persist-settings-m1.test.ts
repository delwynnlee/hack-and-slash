/**
 * M1 saves through the M2 write path (SPEC §8.3, §8.8; M2_PLAN §2.8 C persist-settings-m1). The lead's
 * tests/m1-save-fixtures.test.ts proves the M1 slots LOAD; this file proves the M2 build keeps them safe while
 * it WRITES: the cached write path rotates A/B from the M1 sequence numbers, every settings write stays at
 * version 1 (no bump: an M1 build would read a v2 slot as "newer" and fall back to defaults), the M1 schema keeps
 * every M1 value of an M2-written slot over several M2 saves, the M1 records / reports survive M2 writes
 * (the reports cap never drops the small M1 reports), and an M1 build's older write after an M2 write is still
 * read by the M2 build (rollback, then forward again).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/app/contracts';
import { createRecordsStore, applyRun } from '../src/persist/records';
import { createReportsStore, upsertReport } from '../src/persist/reports';
import { decodeSlot, encodeSlot } from '../src/persist/saveCodec';
import { createSettingsStore } from '../src/persist/settings';
import { MemoryStorage } from '../src/persist/storage';
import records from './fixtures/saves/m1/records.json';
import reports from './fixtures/saves/m1/reports.json';
import m1Schema from './fixtures/saves/m1/settingsSchema.m1.json';
import settings from './fixtures/saves/m1/settings.json';

function storageWith(slots: Record<string, string>): MemoryStorage {
  const mem = new MemoryStorage();
  for (const [k, v] of Object.entries(slots)) mem.setItem(k, v);
  return mem;
}

/** The frozen M1 sanitizer (what a cached or rolled-back M1 build does with a slot). */
function m1Sanitize(raw: Record<string, unknown>): Record<string, unknown> {
  const rules = m1Schema.rules as Record<string, { kind: string; min?: number; max?: number; values?: unknown[] }>;
  const defaults = m1Schema.defaults as Record<string, unknown>;
  const out: Record<string, unknown> = { version: 1 };
  for (const [key, rule] of Object.entries(rules)) {
    const v = raw[key];
    if (rule.kind === 'number') out[key] = typeof v === 'number' && Number.isFinite(v) ? Math.min(rule.max as number, Math.max(rule.min as number, v)) : defaults[key];
    else if (rule.kind === 'boolean') out[key] = typeof v === 'boolean' ? v : defaults[key];
    else out[key] = (rule.values as unknown[]).includes(v) ? v : defaults[key];
  }
  return out;
}

describe('M1 settings through the M2 write path', () => {
  it('several cached M2 saves: version 1 always, A/B rotation from the M1 sequence, every M1 value kept for the M1 schema', () => {
    const mem = storageWith(settings.slots);
    const store = createSettingsStore(mem);
    const loaded = store.load();
    const startSeq = store.lastLoad.seq;
    let s: Settings = { ...loaded };
    for (let i = 0; i < 4; i++) {
      s = { ...s, lootHideCommonBelow: i + 1, lootLabels: i % 2 ? 'large' : 'standard', lastMode: 'courtyard', autoPickup: i % 2 === 0 };
      expect(store.save(s)).toBe(true);
      expect(store.lastLoad.seq).toBe(startSeq + i + 1);
    }
    expect(store.fullReads).toBe(0);
    for (const slot of ['a', 'b'] as const) {
      const d = decodeSlot(mem.getItem(`hc.settings.${slot}`));
      expect(d?.version, slot).toBe(1);
      const m1View = m1Sanitize(d!.data as Record<string, unknown>);
      for (const [k, v] of Object.entries(settings.values)) expect(m1View[k], `${slot}.${k}`).toEqual(v);
    }
    expect(createSettingsStore(mem).load()).toEqual(s);
  });

  it('rollback and forward: an M1 build writes after the M2 build; the M2 build reads the M1 write and refills the new keys', () => {
    const mem = storageWith(settings.slots);
    const m2 = createSettingsStore(mem);
    m2.save({ ...m2.load(), lootHideCommonBelow: 4 });
    // A cached M1 build: reads the newest slot with its schema, changes a value, writes the other slot (seq + 1).
    const newest = ['a', 'b'].map((k) => decodeSlot(mem.getItem(`hc.settings.${k}`))!).sort((x, y) => y.seq - x.seq)[0];
    const m1Value = { ...m1Sanitize(newest.data as Record<string, unknown>), masterVolume: 0.9 };
    const other = decodeSlot(mem.getItem('hc.settings.a'))!.seq === newest.seq ? 'b' : 'a';
    mem.setItem(`hc.settings.${other}`, encodeSlot(newest.seq + 1, 1, JSON.stringify(m1Value)));
    // Back on M2 (the cache noticed the external write): the M1 write wins, the M2 keys come back as defaults.
    const back = createSettingsStore(mem).load();
    expect(back.masterVolume).toBe(0.9);
    expect(back.lootHideCommonBelow).toBe(DEFAULT_SETTINGS.lootHideCommonBelow);
    expect(m2.save({ ...back, lootLabels: 'large' })).toBe(true);
    expect(decodeSlot(mem.getItem(`hc.settings.${other}`))!.seq).toBe(newest.seq + 1);   // the M1 write is not overwritten
  });
});

describe('M1 records and reports through the M2 write path', () => {
  it('records: an M2 lab run updates the M1 record without losing it', () => {
    const mem = storageWith(records.slots);
    const store = createRecordsStore(mem);
    const before = store.load();
    const next = applyRun(before, { tier: 'hollow', wave: 3, victory: false, timeSec: 60, kills: 12 }).records;
    expect(store.save(next)).toBe(true);
    const after = createRecordsStore(mem).load();
    expect(after.runs).toBe(before.runs + 1);
    expect(after.totalKills).toBe(before.totalKills + 12);
    expect(after.bestWave).toEqual(before.bestWave);
    expect(decodeSlot(mem.getItem('hc.records.a'))?.version).toBe(1);
  });

  it('reports: the M1 reports survive an M2 upsert and the cap (newest first)', () => {
    const mem = storageWith(reports.slots);
    const store = createReportsStore(mem);
    const list = store.load();
    const next = upsertReport(list, { id: 'm2-run', kind: 'run', title: 'Courtyard Spoils', savedAt: 9e12, text: '### report v3' });
    expect(store.save(next)).toBe(true);
    const back = createReportsStore(mem).load();
    expect(back.entries.map((e) => e.id)).toEqual(['m2-run', ...reports.values.entries.map((e) => e.id)]);
    expect(back.entries.slice(1)).toEqual(reports.values.entries);
  });
});
