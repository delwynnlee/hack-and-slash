/**
 * In-memory LootSink for tests (SPEC §4.2): a bag of `capacity` cells, a wallet, glyphs and a uid registry.
 * Every call is logged in `calls` (order of operations), so tests can assert "suppressed duplicate", "bag
 * full", "currency counted once".
 */
import type { CurrencyId, GlyphId, ItemInstance } from '../../src/sim/items/types';
import type { LootSink } from '../../src/sim/loot/types';

export type SinkCall =
  | { op: 'take'; uid: string; ok: boolean }
  | { op: 'currency'; id: CurrencyId; n: number }
  | { op: 'glyph'; id: GlyphId }
  | { op: 'known'; uid: string; known: boolean };

export class FakeLootSink implements LootSink {
  readonly bag: ItemInstance[] = [];
  readonly wallet: Record<CurrencyId, number> = { ash: 0, embers: 0, tears: 0 };
  readonly glyphs: Partial<Record<GlyphId, number>> = {};
  readonly calls: SinkCall[] = [];
  /** Uids known elsewhere in the profile (equipped, stash, removedUids…). */
  readonly knownElsewhere = new Set<string>();

  constructor(public capacity = 40) {}

  bagFree(): number { return Math.max(0, this.capacity - this.bag.length); }

  tryTakeItem(item: ItemInstance): boolean {
    const ok = this.bag.length < this.capacity;
    if (ok) this.bag.push(item);
    this.calls.push({ op: 'take', uid: item.uid, ok });
    return ok;
  }

  addCurrency(id: CurrencyId, n: number): void {
    this.wallet[id] += n;
    this.calls.push({ op: 'currency', id, n });
  }

  addGlyph(id: GlyphId): void {
    this.glyphs[id] = (this.glyphs[id] ?? 0) + 1;
    this.calls.push({ op: 'glyph', id });
  }

  knownUid(uid: string): boolean {
    const known = this.knownElsewhere.has(uid) || this.bag.some((i) => i.uid === uid);
    this.calls.push({ op: 'known', uid, known });
    return known;
  }

  /** Uids in the bag, in pickup order. */
  uids(): string[] { return this.bag.map((i) => i.uid); }
}
