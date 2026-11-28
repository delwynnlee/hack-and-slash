/**
 * KeyValueStorage with fault injection (SPEC §8.4 persist-crash, §7.13 save-failure UX). An in-memory store
 * that can refuse writes: after the k-th successful write, for keys matching a pattern, when a
 * character quota is exceeded (UTF-16 code units of keys + values, like WebKit's ≈ 2.5 M budget), or always
 * (private mode). Reads can be made to throw. Every operation is logged in `log`.
 */
import type { KeyValueStorage } from '../../src/persist/storage';

export interface FaultPlan {
  /** Refuse every write after this many successful writes (0 = refuse all). Default: never. */
  failAfterWrites?: number;
  /** Refuse writes to keys matching this pattern. */
  failKeys?: RegExp;
  /** Refuse a write that would push the stored characters above this total. */
  quotaChars?: number;
  /** getItem throws (a blocked or broken storage). */
  throwOnRead?: boolean;
}

export type StorageOp = { op: 'get' | 'set' | 'remove'; key: string; ok: boolean; chars?: number };

/** The error a refused write throws (like Safari's QuotaExceededError). */
export class QuotaError extends Error {
  constructor(key: string) {
    super(`QuotaExceededError: ${key}`);
    this.name = 'QuotaExceededError';
  }
}

export class FaultyStorage implements KeyValueStorage {
  readonly log: StorageOp[] = [];
  /** Successful writes so far. */
  writes = 0;
  /** The active plan (tests may change it between operations). */
  plan: FaultPlan;
  private readonly map = new Map<string, string>();

  constructor(plan: FaultPlan = {}, initial: Readonly<Record<string, string>> = {}) {
    this.plan = { ...plan };
    for (const [k, v] of Object.entries(initial)) this.map.set(k, v);
  }

  getItem(key: string): string | null {
    if (this.plan.throwOnRead) {
      this.log.push({ op: 'get', key, ok: false });
      throw new Error('SecurityError: storage blocked');
    }
    this.log.push({ op: 'get', key, ok: true });
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    const p = this.plan;
    const prev = this.map.get(key) ?? null;
    const after = this.totalChars() - (prev === null ? 0 : key.length + prev.length) + key.length + value.length;
    const refuse = (p.failAfterWrites !== undefined && this.writes >= p.failAfterWrites)
      || (p.failKeys !== undefined && p.failKeys.test(key))
      || (p.quotaChars !== undefined && after > p.quotaChars);
    this.log.push({ op: 'set', key, ok: !refuse, chars: value.length });
    if (refuse) throw new QuotaError(key);
    this.writes++;
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.log.push({ op: 'remove', key, ok: true });
    this.map.delete(key);
  }

  /** UTF-16 code units of every stored key + value. */
  totalChars(): number {
    let n = 0;
    for (const [k, v] of this.entries()) n += k.length + v.length;
    return n;
  }

  /** Stored entries (key → value). */
  entries(): [string, string][] {
    return [...this.map.entries()];
  }

  /** Successful writes per key (in order). */
  writtenKeys(): string[] {
    return this.log.filter((o) => o.op === 'set' && o.ok).map((o) => o.key);
  }
}
