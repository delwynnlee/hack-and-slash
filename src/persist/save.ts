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
 *
 * Write path (M2, SPEC §8.8): after the first load or save the store CACHES its slot state (the slot in use,
 * the newest sequence number, the newer-build slots and a short signature — length and header — of what each
 * slot holds), so a save encodes and writes exactly one document and decodes nothing. Before writing, the two
 * slot signatures are compared with storage (a string compare, no checksum, no JSON parse); any difference (an
 * external edit: another tab, a test, a newer build) falls back to the full read above. The cache is dropped
 * after a failed write and by `invalidate()` (the app calls it on visibilitychange → visible).
 *
 * Two instances on one storage (two Safari tabs; Inc 1 fixer): with `refuseExternalWrites` (the M2 hero and account
 * stores) the store remembers the highest sequence number it has seen (load) or written (save). When the full read
 * of a save finds a HIGHER one, another instance wrote since: the store refuses this write and every later one
 * (`conflict` = true; nothing is kept in memory for load(), which reads the other instance's data) instead of
 * overwriting the other instance's newer document with its stale copy. A later `load()` clears it. Without the
 * option (settings, records, reports: M1 behaviour) the last writer wins, as before. `hasExternalWrite()` asks the
 * same question without writing (Inc 2 QA Q5: the profile checks every store before writing any).
 *
 * Removal (Inc 2, the expedition checkpoint): `remove()` deletes the document with the same two protections — refused
 * on another instance's newer write, never deleting a newer build's slot. `clear()` stays the unconditional wipe.
 */
import { decodeExport, decodeSlot, encodeExport, encodeSlot, slotHeaderSeq, type ExportDecodeError } from './saveCodec';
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
  /** Refuse to overwrite a newer write of another instance (see module doc). Default false. */
  refuseExternalWrites?: boolean;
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

/** Characters of a slot record kept as its signature (covers the `HC|seq|version|checksum|` header). */
const SIG_CHARS = 48;

/** What a slot held when the store last looked: null = absent, else its length and first characters. */
type SlotSig = { len: number; head: string } | null;

const sigOf = (raw: string | null): SlotSig => (raw === null ? null : { len: raw.length, head: raw.slice(0, SIG_CHARS) });
const sigMatches = (sig: SlotSig, raw: string | null): boolean =>
  sig === null ? raw === null : raw !== null && raw.length === sig.len && raw.startsWith(sig.head);

/** The cached slot state of a store (SPEC §8.8). */
interface SlotCache {
  /** Slot holding the value in use (null = none: defaults or legacy). */
  current: SlotId | null;
  maxSeq: number;
  newer: SlotId[];
  sigs: Record<SlotId, SlotSig>;
}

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
  /** Cached slot state (SPEC §8.8); null = read both slots on the next save. */
  private cache: SlotCache | null = null;
  /** Saves that went through the full read (diagnostics and tests). */
  fullReads = 0;
  /** Characters of the last successful write (slot key + record, as WebKit counts it): no re-encode needed. */
  lastWriteChars = 0;
  /** Another instance wrote a newer record since this one loaded or saved: writes are refused (module doc). */
  conflict = false;
  private readonly refuseExternal: boolean;
  /** Highest sequence number this instance loaded or wrote (null = none yet). */
  private knownSeq: number | null = null;

  constructor(opts: SaveStoreOptions<T>) {
    if (!Number.isInteger(opts.version) || opts.version < 1) throw new Error(`SaveStore(${opts.key}): version must be an integer >= 1`);
    this.key = opts.key;
    this.version = opts.version;
    this.defaults = opts.defaults;
    this.validate = opts.validate;
    this.migrations = opts.migrations ?? {};
    this.storage = opts.storage ?? defaultStorage();
    this.legacyKey = opts.legacyKey === undefined ? opts.key : opts.legacyKey;
    this.refuseExternal = opts.refuseExternalWrites === true;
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
    this.knownSeq = state.maxSeq;
    this.conflict = false;
    return state.value;
  }

  /**
   * Persist `value`. Returns false if storage refused the write, or if both slots hold records of a
   * newer build (read-only for this build); the value is still kept in memory for the session.
   */
  save(value: T): boolean {
    if (this.conflict) return false;
    const json = JSON.stringify(value);
    let c = this.cache;
    if (c && !this.cacheValid(c)) c = null;
    let readReport: LoadReport | null = null;
    if (!c) {
      const known = this.knownSeq;
      const state = this.read();
      readReport = state.report;
      this.fullReads++;
      c = this.cache as SlotCache;
      if (this.refuseExternal && known !== null && state.maxSeq > known) {
        // Another instance wrote a newer record: never overwrite it with this instance's stale copy.
        this.conflict = true;
        this.lastLoad = readReport;
        return false;
      }
      if (known === null) this.knownSeq = state.maxSeq;
    }
    let target: SlotId = c.current === 'a' ? 'b' : 'a';
    // Never destroy a newer build's save (rollback / stale cached build): use the other slot.
    if (c.newer.includes(target)) target = target === 'a' ? 'b' : 'a';
    if (c.newer.includes(target)) {
      const newerSlots = c.newer.length;
      this.lastLoad = readReport ?? { source: 'defaults', slot: null, seq: 0, migratedFrom: null, rejectedSlots: newerSlots, newerSlots };
      return this.refuse(json);
    }
    // Never below a sequence number this instance has seen or written: after remove() + invalidate() the slots are
    // empty (a full read finds maxSeq 0), yet another instance may still hold the removed record's seq (remove()'s
    // "the sequence carries on"; QA fix-round verify C).
    const seq = Math.max(c.maxSeq, this.knownSeq ?? 0) + 1;
    const record = encodeSlot(seq, this.version, json);
    const ok = safeSet(this.storage, this.slotKey(target), record);
    if (!ok) {
      this.cache = null;
      return this.refuse(json);
    }
    this.unsynced = null;
    this.knownSeq = seq;
    this.lastWriteChars = this.slotKey(target).length + record.length;
    c.current = target;
    c.maxSeq = seq;
    c.sigs[target] = sigOf(record);
    const newerSlots = c.newer.length;
    this.lastLoad = { source: 'newest', slot: target, seq, migratedFrom: null, rejectedSlots: newerSlots, ...(newerSlots ? { newerSlots } : {}) };
    return true;
  }

  /**
   * Non-writing check (Inc 2 QA Q5): with `refuseExternalWrites`, has another instance written a record above every
   * sequence number this one loaded or wrote? (Always true while `conflict` is set; always false without the option or
   * before the first load / save.) Cheap: while the cached slot state matches storage, the two string compares a save
   * makes; otherwise the two slot headers' sequence numbers (no checksum, no JSON parse), and only a header above the
   * known one is confirmed by the full read (which refreshes the cached slot state, as a save's full read would). A
   * confirmed newer record sets `conflict`: this store then refuses every write until the next load(), as a refused
   * save would. Never writes storage. ProfileService calls it for all three stores before a safe point's first write, so
   * an instance stale on ONE store never writes the others (it turns read only first).
   */
  hasExternalWrite(): boolean {
    if (this.conflict) return true;
    const known = this.knownSeq;
    if (!this.refuseExternal || known === null) return false;
    if (this.cache && this.cacheValid(this.cache)) return false;
    let headerMax = 0;
    for (const s of SLOTS) headerMax = Math.max(headerMax, slotHeaderSeq(safeGet(this.storage, this.slotKey(s))));
    if (headerMax <= known) return false;
    const state = this.read();
    this.fullReads++;
    if (state.maxSeq <= known) return false;
    this.conflict = true;
    this.lastLoad = state.report;
    return true;
  }

  /** Forget the cached slot state: the next save reads both slots (visibilitychange → visible, SPEC §8.8). */
  invalidate(): void {
    this.cache = null;
  }

  /** Keep a refused value in memory for the session (load() serves it) and report false. */
  private refuse(json: string): boolean {
    this.unsynced = json;
    return false;
  }

  /** True when both slots still hold what the cache says (cheap string compares; no decode). */
  private cacheValid(c: SlotCache): boolean {
    for (const s of SLOTS) if (!sigMatches(c.sigs[s], safeGet(this.storage, this.slotKey(s)))) return false;
    return true;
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

  /**
   * Remove this build's record of the document (Inc 2: an ended or discarded expedition checkpoint) with the protections
   * of `save()`: the full read first; with `refuseExternalWrites`, a record another instance wrote since this one loaded
   * or saved refuses the removal (`conflict` = true, nothing removed, false — as a refused save); a slot written by a
   * NEWER build is never removed (it stays, `lastLoad.newerSlots` reports it). The legacy key is removed. The sequence
   * number carries on (the next save writes above every record seen), so another instance that loaded the removed
   * record still finds a higher sequence number in what this one writes next. Returns false only on a conflict.
   */
  remove(): boolean {
    if (this.conflict) return false;
    const known = this.knownSeq;
    const state = this.read();
    this.fullReads++;
    if (this.refuseExternal && known !== null && state.maxSeq > known) {
      this.conflict = true;
      this.lastLoad = state.report;
      return false;
    }
    const sigs: Record<SlotId, SlotSig> = { a: null, b: null };
    for (const s of SLOTS) {
      if (!state.newer.includes(s)) safeRemove(this.storage, this.slotKey(s));
      sigs[s] = sigOf(safeGet(this.storage, this.slotKey(s)));
    }
    if (this.legacyKey) safeRemove(this.storage, this.legacyKey);
    this.unsynced = null;
    const seq = Math.max(state.maxSeq, known ?? 0);
    this.knownSeq = seq;
    this.cache = { current: null, maxSeq: seq, newer: state.newer.slice(), sigs };
    const newerSlots = state.newer.length;
    this.lastLoad = { source: 'defaults', slot: null, seq: 0, migratedFrom: null, rejectedSlots: newerSlots, ...(newerSlots ? { newerSlots } : {}) };
    return true;
  }

  /** Remove both slots and the legacy key, unconditionally (tests, debug tools; the app's removals use `remove()`). */
  clear(): void {
    for (const s of SLOTS) safeRemove(this.storage, this.slotKey(s));
    if (this.legacyKey) safeRemove(this.storage, this.legacyKey);
    this.unsynced = null;
    this.cache = null;
    this.knownSeq = null;
    this.conflict = false;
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
    const sigs: Record<SlotId, SlotSig> = { a: null, b: null };
    for (const slot of SLOTS) {
      const raw = safeGet(this.storage, this.slotKey(slot));
      sigs[slot] = sigOf(raw);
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
      this.cache = { current: c.slot, maxSeq, newer: newer.slice(), sigs };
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

    this.cache = { current: null, maxSeq, newer: newer.slice(), sigs };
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
