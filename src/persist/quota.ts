/**
 * Quota guard (SPEC §8.1, §8.6; C). localStorage is the only backend in M2 (≈ 2.5 M UTF-16 characters on
 * WebKit); every store has a worst-case budget per slot and the whole profile must stay ≤ QUOTA_BUDGET_CHARS
 * across both slots of every key (tests/persist-quota.test.ts gates each increment).
 *
 *  - `storageUsage(storage)`: characters per `hc.*` key (key + value, both slots listed separately) for Device
 *    tests → Storage and the report v3 Saves section; needs a storage that can enumerate keys
 *    (`length` / `key(i)`, like localStorage), else it measures the known keys only.
 *  - `docChars(key, json)`: what one slot record of a document costs.
 *  - `overBudget(kind, chars)`: true when one slot of a document exceeds its SPEC §8.1 worst case — the
 *    profile logs it in the report (the write still happens: a lost save is worse than a large one).
 */
import { ACCOUNT_DOC_MAX_CHARS, HERO_DOC_MAX_CHARS, RUN_DOC_MAX_CHARS } from '../meta/types';
import { encodeSlot } from './saveCodec';
import { safeGet, type KeyValueStorage } from './storage';

/** WebKit's localStorage budget is ≈ 2.5 M characters; M2 keeps every profile and report under this. */
export const QUOTA_BUDGET_CHARS = 2_000_000;

/** Worst-case characters of ONE slot per document kind (SPEC §8.1). */
export const DOC_BUDGET_CHARS = {
  settings: 1_000,
  records: 1_000,
  /** 150 K cap, but the 3 newest reports are always kept (≤ 180 K). */
  reports: 180_000,
  account: ACCOUNT_DOC_MAX_CHARS,
  hero: HERO_DOC_MAX_CHARS,
  run: RUN_DOC_MAX_CHARS,
  stash: 220_000,
} as const;
export type DocKind = keyof typeof DOC_BUDGET_CHARS;

/** Characters one slot record of `json` takes under `key` (the key itself included, as WebKit counts it). */
export function docChars(slotKey: string, json: string, seq = 999_999, version = 1): number {
  return slotKey.length + encodeSlot(seq, version, json).length;
}

/** One slot of a document is above its worst case. */
export function overBudget(kind: DocKind, chars: number): boolean {
  return chars > DOC_BUDGET_CHARS[kind];
}

/** A storage that can list its keys (localStorage, MemoryStorage-like test doubles). */
interface Enumerable { readonly length: number; key(i: number): string | null }
const isEnumerable = (s: unknown): s is Enumerable =>
  !!s && typeof (s as Enumerable).key === 'function' && typeof (s as Enumerable).length === 'number';

export interface StorageKeyUsage { key: string; chars: number }

/**
 * Characters per `hc.*` key (sorted, largest first) and their total. `knownKeys` are measured even when the
 * storage cannot enumerate (e.g. the in-memory fallback).
 */
export function storageUsage(storage: KeyValueStorage, knownKeys: readonly string[] = []): { keys: StorageKeyUsage[]; totalChars: number } {
  const names = new Set<string>(knownKeys);
  if (isEnumerable(storage)) {
    try {
      for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith('hc.')) names.add(k); }
    } catch { /* a blocked storage lists nothing */ }
  }
  const keys: StorageKeyUsage[] = [];
  let total = 0;
  for (const k of names) {
    const v = safeGet(storage, k);
    if (v === null) continue;
    const chars = k.length + v.length;
    keys.push({ key: k, chars });
    total += chars;
  }
  keys.sort((a, b) => b.chars - a.chars || (a.key < b.key ? -1 : 1));
  return { keys, totalChars: total };
}

/** Both slot keys of a store key. */
export function slotKeys(key: string): [string, string] {
  return [`${key}.a`, `${key}.b`];
}
