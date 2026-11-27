/**
 * Key-value storage access that never throws.
 *
 * Browsers can refuse localStorage in several ways: the property getter throws (sandboxed frames,
 * blocked cookies), `setItem` throws (quota exceeded, legacy Safari private mode), or the API is
 * missing entirely (workers, Node). Every persistence module goes through this file so those failures
 * degrade to an in-memory store for the session instead of crashing the game.
 */

/** The subset of the Web Storage API persistence needs (localStorage satisfies it). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** In-memory storage: the fallback when localStorage is unavailable, and a convenient test double. */
export class MemoryStorage implements KeyValueStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.has(key) ? (this.map.get(key) as string) : null; }
  setItem(key: string, value: string): void { this.map.set(key, String(value)); }
  removeItem(key: string): void { this.map.delete(key); }
  clear(): void { this.map.clear(); }
  get size(): number { return this.map.size; }
}

const PROBE_KEY = '__hc_probe__';
let resolved: KeyValueStorage | null = null;

/** Returns `candidate` if a write/read/remove round trip succeeds, otherwise null. */
export function probeStorage(candidate: KeyValueStorage | null | undefined): KeyValueStorage | null {
  if (!candidate) return null;
  try {
    candidate.setItem(PROBE_KEY, '1');
    const ok = candidate.getItem(PROBE_KEY) === '1';
    candidate.removeItem(PROBE_KEY);
    return ok ? candidate : null;
  } catch {
    return null;
  }
}

function readLocalStorage(): KeyValueStorage | null {
  try {
    return (globalThis as { localStorage?: KeyValueStorage }).localStorage ?? null;
  } catch {
    return null;
  }
}

/** localStorage when it works, otherwise one shared in-memory store (resolved once per page). */
export function defaultStorage(): KeyValueStorage {
  if (!resolved) resolved = probeStorage(readLocalStorage()) ?? new MemoryStorage();
  return resolved;
}

/** True when persistence survives a reload (false = the in-memory fallback is in use). */
export function isStorageDurable(): boolean {
  return !(defaultStorage() instanceof MemoryStorage);
}

export function safeGet(storage: KeyValueStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** Returns false when the write was refused (quota, permissions). */
export function safeSet(storage: KeyValueStorage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeRemove(storage: KeyValueStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* Nothing to recover: the key stays, which is harmless. */
  }
}
