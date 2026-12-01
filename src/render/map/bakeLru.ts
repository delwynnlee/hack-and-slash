/**
 * Chamber bake LRU (SPEC §6.10 "Chamber texture budget", §10; pure bookkeeping, tests/render-chamber-budget.test.ts).
 * Owner: stream D.
 *
 * Resident chamber floor RenderTextures stay ≤ CHAMBER_RT_BUDGET_MB. An LRU of LRU_MAX = 2 baked floors covers
 * backtracking (A → B → A swaps back to A's bake in 0 ms) only while both fit the budget; otherwise it drops to 1 for
 * that pair: `reserve(bytes)` destroys the least recently used bakes BEFORE the new one is created (never two big bakes
 * at once). A drop forced by the budget (fewer than LRU_MAX resident, yet the new bake does not fit) counts in `drops`
 * (report v3 "LRU drops") only when both bakes are chamber bakes: the title / Chapel backdrop's courtyard arena (≈ 27 MB at
 * res 1.5) shares the LRU, and evicting it for a 2 × 1 chamber (or a chamber for it) is no chamber pair over budget (QA
 * Q16; entries with `countsDrop: false`, `reserve(bytes, false)`). A plain capacity eviction (a third distinct bake) never
 * counts. `clear()` destroys every entry:
 * a WebGL context loss wipes RenderTexture contents, so the LRU never survives one.
 */

/** Resident chamber floor RenderTexture budget (MB, SPEC §6.10 / §10). */
export const CHAMBER_RT_BUDGET_MB = 48;
/** Baked floors kept resident at most (SPEC §6.10). */
export const LRU_MAX = 2;
export const MB = 1024 * 1024;

export interface LruEntry {
  key: string;
  bytes: number;
  /** A budget-forced eviction of this entry counts in `drops` (default true; false for a non-chamber bake: the arena). */
  countsDrop?: boolean;
}

export class BakeLru<E extends LruEntry> {
  /** Least recently used first. */
  private readonly list: E[] = [];
  /** Budget-forced drops of a chamber pair (LRU 2 → 1; both the evicted and the incoming bake count drops). */
  drops = 0;
  /** Every eviction (capacity or budget; diagnostics). */
  evictions = 0;

  constructor(private readonly destroyEntry: (e: E) => void, readonly max = LRU_MAX, readonly budgetBytes = CHAMBER_RT_BUDGET_MB * MB) {}

  get size(): number { return this.list.length; }
  get bytes(): number { let b = 0; for (const e of this.list) b += e.bytes; return b; }
  /** Resident entries, least recently used first (read-only view). */
  get entries(): readonly E[] { return this.list; }

  /** The resident bake of `key` (made most recently used), or null. */
  get(key: string): E | null {
    const i = this.list.findIndex((e) => e.key === key);
    if (i < 0) return null;
    const [e] = this.list.splice(i, 1);
    this.list.push(e);
    return e;
  }

  /**
   * Make room for a new bake of `bytes`: destroy least recently used bakes until it fits count and budget. `countsDrop`:
   * the new bake is a chamber bake (a budget eviction of a chamber entry for it counts in `drops`).
   */
  reserve(bytes: number, countsDrop = true): void {
    while (this.list.length > 0 && (this.list.length >= this.max || this.bytes + bytes > this.budgetBytes)) {
      const e = this.list.shift() as E;
      if (this.list.length + 1 < this.max && countsDrop && e.countsDrop !== false) this.drops++;
      this.evictions++;
      this.destroyEntry(e);
    }
  }

  /** Register a new bake as the most recently used (call `reserve` first). */
  add(e: E): void { this.list.push(e); }

  /** Destroy every resident bake (context loss, teardown). */
  clear(): void {
    while (this.list.length) this.destroyEntry(this.list.shift() as E);
  }
}
