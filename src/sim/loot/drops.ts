/**
 * `rollDrops` (SPEC §4.2 step 3): the pure roll of one source — the runtime and the harness call the same
 * function. Owner after W0: stream A.
 *
 * Contract: if `ref.key` is in `ledger.rolledKeys`, nothing (and no ledger change); else append the key, then
 * per item (rollIndex 0, 1 …): anchors and pity first, then the cascade (§4.3), then rollItem (§3.4); every item
 * roll increments `ledger.rollsSinceLegendary`; then currency; glyphs (Inc 4). Drops are APPENDED to `out`.
 * Never draws world.rng; every stream is keyed (SPEC §2.7).
 *
 * W0 STUB: appends nothing and leaves the ledger unchanged.
 */
import type { Drop, DropRef, LootLedger, LootRollCtx } from './types';

export function rollDrops(ref: DropRef, ctx: LootRollCtx, ledger: LootLedger, out: Drop[]): void {
  void ref; void ctx; void ledger; void out;
}
