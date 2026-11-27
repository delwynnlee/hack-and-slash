/**
 * Recent playtest reports: the last RECENT_REPORTS_MAX Markdown reports (runs and performance
 * soaks), newest first, persisted through a SaveStore so a report survives an app kill. The game
 * upserts the current run's report when it ends, pauses or goes to the background; Settings →
 * Device tests lists them for copying.
 *
 * `upsertReport` is pure; `saveReportEntry` loads, applies and saves.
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
  return { entries: entries.slice(0, RECENT_REPORTS_MAX) };
}

/** Insert or replace `entry` (by id) at the front; keep the newest RECENT_REPORTS_MAX (pure). */
export function upsertReport(list: RecentReports, entry: ReportEntry): RecentReports {
  const text = entry.text.length > REPORT_TEXT_MAX ? `${entry.text.slice(0, REPORT_TEXT_MAX)}\n… (report truncated)` : entry.text;
  const rest = list.entries.filter((e) => e.id !== entry.id);
  return { entries: [{ ...entry, text }, ...rest].slice(0, RECENT_REPORTS_MAX) };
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
