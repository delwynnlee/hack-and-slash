/**
 * The world's LootSink over the profile (SPEC §4.2 step 6; C).
 *
 *  - `tryTakeItem`: adds the item to the first free bag cell (stamps `acquired.at`), records the C2 firsts
 *    (playSec and mode of the first Magic / Rare / interesting Rare / Legendary), marks the hero dirty; the item
 *    is saved at the next safe point in the same HeroDoc write as the ledger (SPEC §8.4). A uid the profile
 *    already knows is swallowed (returns true, nothing added, counted as a suppressed duplicate; expected 0:
 *    the runtime filters with `knownUid` before dropping). A full bag returns false (the item stays).
 *  - `addCurrency` / `addGlyph`: into the hero's open unbanked batch (meta/wallet.ts), banked by the next
 *    account write after the hero write that holds it (exactly once).
 *  - `knownUid`: bag, equipped, recovered, stash (Inc 4) or `AccountDoc.removedUids`.
 */
import type { CurrencyId, GlyphId, ItemInstance } from '../../sim/items/types';
import type { LootSink } from '../../sim/loot/types';

/** What the sink needs from the profile service. */
export interface LootSinkHost {
  bagFree(): number;
  /** Add to the bag; false when full. */
  take(item: ItemInstance): boolean;
  currency(id: CurrencyId, n: number): void;
  glyph(id: GlyphId): void;
  known(uid: string): boolean;
  /** Count a swallowed duplicate. */
  suppressed(uid: string): void;
}

export function createLootSink(host: LootSinkHost): LootSink {
  return {
    bagFree: () => host.bagFree(),
    tryTakeItem: (item) => {
      if (host.known(item.uid)) { host.suppressed(item.uid); return true; }
      return host.take(item);
    },
    addCurrency: (id, n) => { if (Number.isFinite(n) && n > 0) host.currency(id, Math.floor(n)); },
    addGlyph: (id) => host.glyph(id),
    knownUid: (uid) => host.known(uid),
  };
}
