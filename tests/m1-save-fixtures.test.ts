/**
 * The frozen M1 save fixtures (tests/fixtures/saves/m1/) load in this build (SPEC §8.3, AGENTS.md "Never break
 * existing saves"): every M1 value is preserved, the M2 Settings keys are filled from DEFAULT_SETTINGS at schema
 * version 1, and an M1 build (the frozen M1 schema) reading an M2-written settings slot keeps every M1 value.
 * Stream C extends this in tests/persist-settings-m1.test.ts and tests/persist-chain.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/app/contracts';
import { decodeSlot } from '../src/persist/saveCodec';
import { createRecordsStore } from '../src/persist/records';
import { createReportsStore } from '../src/persist/reports';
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

const M2_KEYS = ['lootLabels', 'lootGather', 'autoPickup', 'lootHideCommonBelow', 'lootHideMagicBelow', 'lastMode', 'lastDescent'] as const;

/** sanitizeSettings of the M1 build, from the frozen M1 rules (what a rolled-back / cached M1 build does). */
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

describe('M1 save fixtures', () => {
  it('are genuine SaveStore v1 slot strings (checksums pass)', () => {
    for (const f of [settings, records, reports]) {
      expect(Object.keys(f.slots).sort()).toEqual([`${f.key}.a`, `${f.key}.b`]);
      for (const raw of Object.values(f.slots)) {
        const d = decodeSlot(raw as string);
        expect(d, `${f.key}: slot decodes`).not.toBeNull();
        expect(d!.version).toBe(1);
      }
    }
  });

  it('settings: every M1 value survives, M2 keys come from the defaults, still version 1', () => {
    const store = createSettingsStore(storageWith(settings.slots));
    const s = store.load();
    expect(store.lastLoad.source).toBe('newest');
    expect(store.lastLoad.slot).toBe('b');
    expect(s.version).toBe(1);
    for (const [k, v] of Object.entries(settings.values)) expect(s[k as keyof Settings], k).toEqual(v);
    for (const k of M2_KEYS) expect(s[k], k).toEqual(DEFAULT_SETTINGS[k]);
  });

  it('settings: an M2 save writes version 1, and the M1 schema reading it keeps every M1 value (rollback)', () => {
    const mem = storageWith(settings.slots);
    const store = createSettingsStore(mem);
    const m2: Settings = { ...store.load(), lootHideCommonBelow: 5, lootLabels: 'large', lastMode: 'courtyard' };
    expect(store.save(m2)).toBe(true);
    const written = decodeSlot(mem.getItem('hc.settings.a'));
    expect(written?.version).toBe(1);
    expect(written?.seq).toBe(3);
    const m1View = m1Sanitize(written!.data as Record<string, unknown>);
    for (const [k, v] of Object.entries(settings.values)) expect(m1View[k], k).toEqual(v);
    for (const k of M2_KEYS) expect(m1View[k], `${k} is dropped by the M1 schema`).toBeUndefined();
  });

  it('records: load unchanged', () => {
    const store = createRecordsStore(storageWith(records.slots));
    expect(store.load()).toEqual(records.values);
    expect(store.lastLoad.slot).toBe('b');
  });

  it('reports: load unchanged (both reports, newest first)', () => {
    const store = createReportsStore(storageWith(reports.slots));
    const r = store.load();
    expect(r).toEqual(reports.values);
    expect(r.entries.map((e) => e.kind)).toEqual(['soak', 'run']);
    expect(r.entries[1].text).toContain('> Generated in-game (report v2).');
  });
});
