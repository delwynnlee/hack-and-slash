/**
 * Recent playtest reports: the last RECENT_REPORTS_MAX Markdown reports (runs and performance
 * soaks), newest first, persisted through a SaveStore so a report survives an app kill. The game
 * upserts the current run's report when it ends, pauses or goes to the background; Settings →
 * Device tests lists them for copying.
 *
 * `upsertReport` is pure; `saveReportEntry` loads, applies and saves.
 *
 * M2 cap (SPEC §8.1, §8.6; C): one slot holds at most REPORTS_SLOT_MAX_CHARS of JSON (150 K). Beyond it the
 * OLDEST entries are dropped first, but the REPORTS_KEEP_NEWEST (3) newest are always kept, so a slot is at
 * most ≈ 3 × 60 K = 180 K in the worst case (tests/persist-quota.test.ts). `deleteOldReports` backs Device tests →
 * Storage → "Delete old playtest reports". The format (version 1) is unchanged, so an M1 build reads the list.
 */
import { SaveStore } from './save';
import type { KeyValueStorage } from './storage';

export interface ReportEntry {
  /** Run id (the same run's later snapshots replace earlier ones). */
  id: string;
  kind: 'run' | 'soak';
  /** One-line title for the list. */
  title: string;
  /** Epoch ms of the latest save. */
  savedAt: number;
  /** The Markdown report. */
  text: string;
}

export interface RecentReports { entries: ReportEntry[] }

export const REPORTS_KEY = 'hc.reports';
export const REPORTS_SAVE_VERSION = 1;
export const RECENT_REPORTS_MAX = 10;
/** Longest report text kept (characters); longer ones are truncated with a marker. */
export const REPORT_TEXT_MAX = 60_000;
/** Most JSON characters one reports slot may hold before the oldest entries are dropped (SPEC §8.1). */
export const REPORTS_SLOT_MAX_CHARS = 150_000;
/** The newest entries the cap never drops. */
export const REPORTS_KEEP_NEWEST = 3;

/** Drop the oldest entries until the JSON fits REPORTS_SLOT_MAX_CHARS, never below the newest REPORTS_KEEP_NEWEST (pure). */
export function capReports(list: RecentReports, maxChars = REPORTS_SLOT_MAX_CHARS): RecentReports {
  let entries = list.entries;
  let size = JSON.stringify({ entries }).length;
  if (size <= maxChars) return list;
  entries = entries.slice();
  while (entries.length > REPORTS_KEEP_NEWEST && size > maxChars) {
    const dropped = entries.pop() as ReportEntry;
    size -= JSON.stringify(dropped).length + 1;
  }
  return { entries };
}

export const defaultReports = (): RecentReports => ({ entries: [] });

function validEntry(v: unknown): ReportEntry | null {
  if (v === null || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || typeof o.text !== 'string') return null;
  const kind = o.kind === 'soak' ? 'soak' : 'run';
  const title = typeof o.title === 'string' ? o.title : '';
  const savedAt = typeof o.savedAt === 'number' && Number.isFinite(o.savedAt) ? o.savedAt : 0;
  return { id: o.id, kind, title, savedAt, text: o.text };
}

/** Repair a parsed value: drops malformed entries and duplicates, sorts newest first, caps the list. */
export function validateReports(raw: unknown): RecentReports | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const list = (raw as { entries?: unknown }).entries;
  if (!Array.isArray(list)) return defaultReports();
  const seen = new Set<string>();
  const entries: ReportEntry[] = [];
  for (const item of list) {
    const e = validEntry(item);
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    entries.push(e);
  }
  entries.sort((a, b) => b.savedAt - a.savedAt);
  return capReports({ entries: entries.slice(0, RECENT_REPORTS_MAX) });
}

/** Insert or replace `entry` (by id) at the front; keep the newest RECENT_REPORTS_MAX (pure). */
export function upsertReport(list: RecentReports, entry: ReportEntry): RecentReports {
  const text = entry.text.length > REPORT_TEXT_MAX ? `${entry.text.slice(0, REPORT_TEXT_MAX)}\n… (report truncated)` : entry.text;
  const rest = list.entries.filter((e) => e.id !== entry.id);
  return capReports({ entries: [{ ...entry, text }, ...rest].slice(0, RECENT_REPORTS_MAX) });
}

export function createReportsStore(storage?: KeyValueStorage): SaveStore<RecentReports> {
  return new SaveStore<RecentReports>({
    key: REPORTS_KEY,
    version: REPORTS_SAVE_VERSION,
    defaults: defaultReports,
    validate: validateReports,
    legacyKey: null,
    storage,
  });
}

let shared: SaveStore<RecentReports> | null = null;
function storeFor(storage?: KeyValueStorage): SaveStore<RecentReports> {
  if (storage) return createReportsStore(storage);
  if (!shared) shared = createReportsStore();
  return shared;
}

export function loadReports(storage?: KeyValueStorage): RecentReports {
  return storeFor(storage).load();
}

/** Load, upsert `entry`, save. Returns the new list (kept in memory if storage refused the write). */
export function saveReportEntry(entry: ReportEntry, storage?: KeyValueStorage): RecentReports {
  const store = storeFor(storage);
  const next = upsertReport(store.load(), entry);
  store.save(next);
  return next;
}

/** Keep only the newest `keepNewest` reports (Device tests → Storage). Returns how many were removed. */
export function deleteOldReports(keepNewest: number, storage?: KeyValueStorage): number {
  const store = storeFor(storage);
  const list = store.load();
  const keep = Math.max(0, Math.floor(keepNewest));
  const removed = Math.max(0, list.entries.length - keep);
  if (removed > 0) store.save({ entries: list.entries.slice(0, keep) });
  return removed;
}
