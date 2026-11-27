/**
 * SaveStore<T> — versioned, corruption-resistant persistence of one JSON document.
 *
 * Layout: two slot keys, `<key>.a` and `<key>.b`. Each write goes to the slot that does NOT hold the
 * record currently in use, stamped with a monotonically increasing sequence number and an FNV-1a
 * checksum (see saveCodec.ts). A torn or corrupted write therefore never destroys the last good save.
 *
 * Loading: both slots are decoded; candidates are tried newest-first (highest version, then highest
 * sequence number). A candidate must pass its
 * checksum, be migrated up to the current version (`migrations[n]` converts version n → n + 1; a
 * missing step or a version newer than this build rejects it) and pass `validate`, which may also
 * repair fields (clamp, fill defaults) and returns null to reject. If neither slot yields a value,
 * a legacy un-enveloped JSON document at `legacyKey` (default: the bare key) is read as version 0.
 * Failing all of that, `defaults()` is returned. Load never writes.
 *
 * Storage failures never throw: with no usable storage the store keeps the latest value in memory for
 * the session (and `save` reports false).
 *
 * Rollback safety: a slot written by a NEWER build (version > this.version) is never overwritten.
 * save() writes to the other slot instead; when both slots hold newer records the store is read-only
 * for this build (save keeps the value in memory and reports false). `lastLoad.newerSlots` says so.
 */
import { decodeExport, decodeSlot, encodeExport, encodeSlot, type ExportDecodeError } from './saveCodec';
import { defaultStorage, safeGet, safeRemove, safeSet, type KeyValueStorage } from './storage';

export type SlotId = 'a' | 'b';

export interface SaveStoreOptions<T> {
  /** Storage key prefix, e.g. 'hc.records'. */
  key: string;
  /** Current schema version (>= 1). Legacy un-enveloped data counts as version 0. */
  version: number;
  /** Value used when nothing valid is stored. Must return a fresh object each call. */
  defaults: () => T;
  /** Accept (and optionally repair) migrated data; return null to reject it. */
  validate: (data: unknown) => T | null;
  /** migrations[n] converts data of version n into version n + 1. */
  migrations?: Record<number, (old: any) => any>;
  storage?: KeyValueStorage;
  /** Key of a pre-slot (version 0) document; null disables the legacy lookup. Default: `key`. */
  legacyKey?: string | null;
}

export type LoadSource = 'newest' | 'fallback' | 'legacy' | 'defaults';

export interface LoadReport {
  /**
   * 'newest' = a slot, with no unusable data in the other slot; 'fallback' = a slot, while the other slot
   * held unusable data (corrupt, unmigratable or invalid); 'legacy' = the version-0 key; 'defaults'.
   */
  source: LoadSource;
  slot: SlotId | null;
  seq: number;
  /** Stored version the value was migrated from, or null when it was already current. */
  migratedFrom: number | null;
  /** Slots that held data but could not be used (bad checksum, JSON, migration or validation). */
  rejectedSlots: number;
  /** Of those, slots written by a newer build (never overwritten by this one). */
  newerSlots?: number;
}

export type ImportError = ExportDecodeError | 'key' | 'version' | 'invalid';
export type ImportResult<T> = { ok: true; value: T; saved: boolean } | { ok: false; error: ImportError };

interface ReadState<T> {
  value: T;
  report: LoadReport;
  /** Highest sequence number found in any decodable slot. */
  maxSeq: number;
  /** Slots holding a record written by a newer build (protected from overwriting). */
  newer: SlotId[];
}

const SLOTS: readonly SlotId[] = ['a', 'b'];

export class SaveStore<T> {
  readonly key: string;
  readonly version: number;
  /** Report of the most recent load() (or the implicit read done by save()). */
  lastLoad: LoadReport = { source: 'defaults', slot: null, seq: 0, migratedFrom: null, rejectedSlots: 0 };

  private readonly storage: KeyValueStorage;
  private readonly defaults: () => T;
  private readonly validate: (data: unknown) => T | null;
  private readonly migrations: Record<number, (old: any) => any>;
  private readonly legacyKey: string | null;
  /** Latest value the game handed to save() that storage refused; served by load() for the session. */
  private unsynced: string | null = null;

  constructor(opts: SaveStoreOptions<T>) {
    if (!Number.isInteger(opts.version) || opts.version < 1) throw new Error(`SaveStore(${opts.key}): version must be an integer >= 1`);
    this.key = opts.key;
    this.version = opts.version;
    this.defaults = opts.defaults;
    this.validate = opts.validate;
    this.migrations = opts.migrations ?? {};
    this.storage = opts.storage ?? defaultStorage();
    this.legacyKey = opts.legacyKey === undefined ? opts.key : opts.legacyKey;
  }

  slotKey(slot: SlotId): string { return `${this.key}.${slot}`; }

  /** Newest valid value (see the module comment for the fallback order). */
  load(): T {
    if (this.unsynced !== null) {
      const pending = this.accept(JSON.parse(this.unsynced), this.version);
      if (pending) return pending;
    }
    const state = this.read();
    this.lastLoad = state.report;
    return state.value;
  }

  /**
   * Persist `value`. Returns false if storage refused the write, or if both slots hold records of a
   * newer build (read-only for this build); the value is still kept in memory for the session.
   */
  save(value: T): boolean {
    const json = JSON.stringify(value);
    const state = this.read();
    let target: SlotId = state.report.slot === 'a' ? 'b' : 'a';
    // Never destroy a newer build's save (rollback / stale cached build): use the other slot.
    if (state.newer.includes(target)) target = target === 'a' ? 'b' : 'a';
    if (state.newer.includes(target)) {
      this.unsynced = json;
      this.lastLoad = state.report;
      return false;
    }
    const seq = state.maxSeq + 1;
    const ok = safeSet(this.storage, this.slotKey(target), encodeSlot(seq, this.version, json));
    this.unsynced = ok ? null : json;
    if (ok) {
      const newerSlots = state.newer.length;
      this.lastLoad = { source: 'newest', slot: target, seq, migratedFrom: null, rejectedSlots: newerSlots, ...(newerSlots ? { newerSlots } : {}) };
    }
    return ok;
  }

  /** Portable, checksummed backup string of `value` (default: the current stored value). */
  exportString(value: T = this.load()): string {
    return encodeExport(this.key, this.version, JSON.stringify(value));
  }

  /** Validate (and migrate) a backup string; on success the value is saved and returned. */
  importString(text: string): ImportResult<T> {
    const decoded = decodeExport(text);
    if (!decoded.ok) return decoded;
    if (decoded.key !== this.key) return { ok: false, error: 'key' };
    if (decoded.version > this.version) return { ok: false, error: 'version' };
    const value = this.accept(decoded.data, decoded.version);
    if (!value) return { ok: false, error: 'invalid' };
    return { ok: true, value, saved: this.save(value) };
  }

  /** Remove both slots and the legacy key. */
  clear(): void {
    for (const s of SLOTS) safeRemove(this.storage, this.slotKey(s));
    if (this.legacyKey) safeRemove(this.storage, this.legacyKey);
    this.unsynced = null;
    this.lastLoad = { source: 'defaults', slot: null, seq: 0, migratedFrom: null, rejectedSlots: 0 };
  }

  /** Migrate `data` from `fromVersion` to the current version and validate it; null when unusable. */
  private accept(data: unknown, fromVersion: number): T | null {
    if (fromVersion > this.version) return null;
    let d: unknown = data;
    try {
      for (let v = fromVersion; v < this.version; v++) {
        const step = this.migrations[v];
        if (!step) return null;
        d = step(d);
      }
      return this.validate(d);
    } catch {
      return null;
    }
  }

  private read(): ReadState<T> {
    const candidates: { slot: SlotId; seq: number; version: number; data: unknown }[] = [];
    let present = 0;
    let maxSeq = 0;
    const newer: SlotId[] = [];
    for (const slot of SLOTS) {
      const raw = safeGet(this.storage, this.slotKey(slot));
      if (raw === null) continue;
      present++;
      const decoded = decodeSlot(raw);
      if (!decoded) continue;
      maxSeq = Math.max(maxSeq, decoded.seq);
      if (decoded.version > this.version) newer.push(slot);
      candidates.push({ slot, ...decoded });
    }
    const newerSlots = newer.length ? { newerSlots: newer.length } : {};
    // Newest version first, then newest write. Versions only rise in normal play, so this equals
    // newest-seq-first; after a rollback (an older build wrote after a newer one) the newer build
    // still prefers its own record over the older build's later, smaller one.
    candidates.sort((x, y) => y.version - x.version || y.seq - x.seq);

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const value = this.accept(c.data, c.version);
      if (!value) continue;
      const rejectedSlots = present - candidates.length + i;
      return {
        value,
        maxSeq,
        newer,
        report: {
          source: rejectedSlots > 0 ? 'fallback' : 'newest',
          slot: c.slot,
          seq: c.seq,
          migratedFrom: c.version === this.version ? null : c.version,
          rejectedSlots,
          ...newerSlots,
        },
      };
    }

    const legacy = this.readLegacy();
    if (legacy) {
      return { value: legacy, maxSeq, newer, report: { source: 'legacy', slot: null, seq: 0, migratedFrom: 0, rejectedSlots: present, ...newerSlots } };
    }
    return { value: this.defaults(), maxSeq, newer, report: { source: 'defaults', slot: null, seq: 0, migratedFrom: null, rejectedSlots: present, ...newerSlots } };
  }

  private readLegacy(): T | null {
    if (!this.legacyKey) return null;
    const raw = safeGet(this.storage, this.legacyKey);
    if (raw === null) return null;
    try {
      return this.accept(JSON.parse(raw), 0);
    } catch {
      return null;
    }
  }
}

export { requestPersistentStorage } from './persistentStorage';
