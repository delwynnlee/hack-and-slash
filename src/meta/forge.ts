/**
 * Forge operations (SPEC §7.9; Inc 2 Salvage + Enhance, Inc 4 Socket + Seal). Owner: stream C. Pure.
 *
 * Inc 2 W0 delta (lead): `enhanceCost` and `canEnhance` FINAL (the cost table is content data: ENHANCE_COSTS in
 * content/items/rules.ts, the single numeric source E's Enhance tab and A's content-docparity read too); `enhanceItem`
 * a documented STUB that refuses ({ ok: false, reason: 'Not available in this build' }) until C implements it. Salvage
 * stays `salvageItems` / `SALVAGE` in meta/inventory.ts (Inc 1).
 *
 * Write-order ruling (W0; SPEC §8.4 "destination before source"): Enhance writes the HERO first (the destination: the
 * enhanced item) and the ACCOUNT second (the source: the wallet debit). A crash between the two keeps the enhance without
 * the debit — never a loss for the player. Enhance spends the BANKED wallet only (`AccountDoc.wallet`): the op banks any
 * sealed CurrencyBatch first (meta/wallet.ts), and refuses rather than spending unbanked currency. While saveHealth is
 * 'failing' Enhance is refused like Salvage (SPEC §7.13).
 */
import { ENHANCE_COSTS, ENHANCE_MAX } from '../content/items/rules';
import type { AccountDoc, CurrencyId, HeroDoc, ItemInstance } from './types';

/** Cost to reach `nextLevel` (1..ENHANCE_MAX), or null outside that range. */
export function enhanceCost(nextLevel: number): { ash: number; embers: number } | null {
  if (!Number.isInteger(nextLevel) || nextLevel < 1 || nextLevel > ENHANCE_MAX) return null;
  const c = ENHANCE_COSTS[nextLevel - 1];
  return { ash: c.ash, embers: c.embers };
}

/** Whether `item` can be enhanced +1 with `wallet` (the banked wallet), with the refusal shown to the player. */
export function canEnhance(item: Readonly<ItemInstance>, wallet: Readonly<Record<CurrencyId, number>>): { ok: true; cost: { ash: number; embers: number } } | { ok: false; reason: string } {
  const cost = enhanceCost((item.enhance ?? 0) + 1);
  if (!cost) return { ok: false, reason: `Already +${ENHANCE_MAX}` };
  if ((wallet.ash ?? 0) < cost.ash) return { ok: false, reason: `Need ${cost.ash} Grave Ash` };
  if ((wallet.embers ?? 0) < cost.embers) return { ok: false, reason: `Need ${cost.embers} Oath Embers` };
  return { ok: true, cost };
}

export type EnhanceResult =
  | { ok: true; hero: HeroDoc; account: AccountDoc; cost: { ash: number; embers: number } }
  | { ok: false; reason: string };

/** Reason of every refusal while `enhanceItem` is the W0 stub (the same text as ui/callbackStubs.ts STUB_REASON). */
export const ENHANCE_STUB_REASON = 'Not available in this build';

/**
 * Enhance the bag or equipped item `uid` by +1 (never fails once affordable; +3 % base and implicit per level, SPEC §7.9).
 * W0 STUB: always `{ ok: false, reason: ENHANCE_STUB_REASON }` — C implements it (ProfileService.actions.enhance).
 */
export function enhanceItem(hero: Readonly<HeroDoc>, account: Readonly<AccountDoc>, uid: string): EnhanceResult {
  void hero; void account; void uid;
  return { ok: false, reason: ENHANCE_STUB_REASON };
}
