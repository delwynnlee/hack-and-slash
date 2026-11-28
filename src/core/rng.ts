/**
 * Deterministic seeded PRNG (mulberry32). Use for anything gameplay-relevant so simulations,
 * dungeon generation and loot rolls are reproducible. Never use Math.random() in src/sim.
 */
export class Rng {
  private s: number;
  constructor(seed: number | string = 0x9e3779b9) { this.s = typeof seed === 'string' ? hashString(seed) : seed >>> 0; }
  get state(): number { return this.s; }
  set state(v: number) { this.s = v >>> 0; }
  /** Uniform float in [0, 1). */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
  /** Integer in [lo, hi] inclusive. */
  int(lo: number, hi: number): number { return lo + Math.floor(this.next() * (hi - lo + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  /** Weighted pick; weights must be >= 0 and not all zero. */
  weighted<T>(items: readonly T[], weight: (t: T) => number): T {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    let r = this.next() * total;
    for (const it of items) { r -= Math.max(0, weight(it)); if (r < 0) return it; }
    return items[items.length - 1];
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }
  /** Derive an independent child stream (e.g. per-room, per-drop). */
  fork(label: string | number): Rng { return new Rng((hashString(String(label)) ^ this.s ^ 0x85ebca6b) >>> 0); }
}

export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** fmix32 finaliser of MurmurHash3 (full avalanche of a uint32). */
function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * uint32 mix of any number of numeric parts (SPEC §2.7): the seed of a keyed stream, e.g.
 * `new Rng(hash32(ledger.seed, ledger.run, hashString(ref.key), rollIndex))`.
 *
 * Order-sensitive (hash32(1, 2) ≠ hash32(2, 1)) and length-sensitive (hash32(0) ≠ hash32(0, 0)).
 * Each part is reduced to uint32 first (`>>> 0`: non-integers truncate, negatives wrap), so pass
 * integers. Pure, allocation-free, identical on every platform.
 */
export function hash32(...parts: number[]): number {
  let h = 0x9747b28c ^ Math.imul(parts.length, 0x27d4eb2f);
  for (let i = 0; i < parts.length; i++) {
    let k = parts[i] >>> 0;
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  return fmix32(h ^ parts.length);
}

/** Lane B of hashString64: murmur3-style mix of the UTF-16 code units (seed 0x9747b28c, fmix32). */
function murmurString(s: string): number {
  let h = 0x9747b28c;
  for (let i = 0; i < s.length; i++) {
    let k = s.charCodeAt(i);
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  return fmix32(h ^ s.length);
}

const base36x7 = (v: number): string => (v >>> 0).toString(36).padStart(7, '0');

/**
 * ≈ 64-bit string hash as a fixed 14-character id (SPEC §2.3): two independent 32-bit lanes over the
 * UTF-16 code units, lane A = FNV-1a (`hashString`), lane B = a murmur3-style mix (`Math.imul` by
 * 0xcc9e2d51 / 0x1b873593, seed 0x9747b28c, fmix32 finaliser), each written as 7 base-36 digits,
 * zero-padded (36^7 > 2^32, so the width is exact). Item uids:
 * `hashString64(ref.key + ':' + rollIndex)` (§2.7). Only `[0-9a-z]` characters.
 */
export function hashString64(s: string): string {
  return base36x7(hashString(s)) + base36x7(murmurString(s));
}
