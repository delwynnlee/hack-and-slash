/**
 * Forge operations (SPEC §7.9; Inc 2 Salvage + Enhance, Inc 4 Socket + Seal). Owner: stream C. Pure.
 *
 * `enhanceCost` / `canEnhance` (FINAL at the Inc 2 W0 delta) read the cost table from content data (ENHANCE_COSTS in
 * content/items/rules.ts, the single numeric source E's Enhance tab and A's content-docparity read too): 10 × n² Grave
 * Ash plus n − 5 Oath Embers from +6. `enhanceItem` raises a bag or worn item by +1 — it never fails once affordable; the
 * +3 % base and implicit per level is A's `itemStatLines` (ENHANCE_STEP), so the tooltip, the compare and the hero's
 * modifiers all follow `item.enhance`. Salvage stays `salvageItems` / `SALVAGE` in meta/inventory.ts (Inc 1; the account
 * Forge stream `AccountDoc.forgeRng`); `salvageQuote` previews it exactly without advancing the stream.
 *
 * Write-order ruling (R17; SPEC §8.4 "destination before source"): Enhance writes the HERO first (the destination: the
 * enhanced item) and the ACCOUNT second (the source: the wallet debit). A crash between the two keeps the enhance without
 * the debit — never a loss for the player. Enhance spends the BANKED wallet only (`AccountDoc.wallet`): the service banks
 * every sealed CurrencyBatch into the account it passes here (meta/wallet.ts) and never spends unbanked currency. While
 * saveHealth is not 'ok', Enhance is refused like Salvage (SPEC §7.13).
 */
import { ENHANCE_COSTS, ENHANCE_MAX } from '../content/items/rules';
import { baseDef } from '../sim/items/catalog';
import { canSalvage, refusalText } from '../sim/items/equip';
import { salvageItems } from './inventory';
import { locateItem } from './profile';
import type { AccountDoc, CurrencyId, EnhanceQuote, HeroDoc, ItemInstance, SalvageQuote, SaveHealth } from './types';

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

/** Kept for callers of the W0 stub (ui/callbackStubs.ts STUB_REASON has the same text); enhanceItem no longer returns it. */
export const ENHANCE_STUB_REASON = 'Not available in this build';
/** Why Enhance is disabled while saves fail (SPEC §7.13; the Salvage wording). */
export const ENHANCE_DISABLED_TEXT = 'Saving is failing — Enhance is disabled until it works again';
/** Why Salvage is disabled while saves fail (the same text as app/profile ProfileService SALVAGE_DISABLED_TEXT). */
export const SALVAGE_DISABLED_QUOTE = 'Saving is failing — salvage is disabled until it works again';

/** Why `item` cannot be enhanced at all (whatever the wallet), or null. */
function enhanceRefusal(where: 'equipped' | 'bag' | 'recovered', item: Readonly<ItemInstance>): string | null {
  if (where === 'recovered') return 'Take it first';
  if (item.veiled) return 'Reveal it first';
  if (!baseDef(item.baseId)) return 'Unknown item';
  return null;
}

/**
 * Enhance the bag or worn item `uid` by +1 with the BANKED wallet of `account` (see module doc): the item keeps its uid
 * and slot, `enhance + 1`; the wallet pays `enhanceCost(enhance + 1)`. Refused: unknown uid, a recovered item ("Take it
 * first"), a veiled one, an unrecognised base, +10, or not affordable.
 */
export function enhanceItem(hero: Readonly<HeroDoc>, account: Readonly<AccountDoc>, uid: string): EnhanceResult {
  const loc = locateItem(hero, uid);
  if (!loc) return { ok: false, reason: 'Unknown item' };
  const refusal = enhanceRefusal(loc.where, loc.item);
  if (refusal) return { ok: false, reason: refusal };
  const can = canEnhance(loc.item, account.wallet);
  if (!can.ok) return can;
  const next: ItemInstance = { ...loc.item, enhance: (loc.item.enhance ?? 0) + 1 };
  let h: HeroDoc;
  if (loc.where === 'equipped') h = { ...hero, equipped: { ...hero.equipped, [loc.slot]: next } };
  else { const bag = hero.bag.slice(); bag[loc.index] = next; h = { ...hero, bag }; }
  const wallet = { ...account.wallet, ash: account.wallet.ash - can.cost.ash, embers: account.wallet.embers - can.cost.embers };
  return { ok: true, hero: h, account: { ...account, wallet }, cost: can.cost };
}

/**
 * The Enhance tab's quote for `uid` (ProfileView.enhanceQuote): null for an unknown or recovered uid. `wallet` is the
 * spendable (banked) wallet; `health` other than 'ok' blocks it like Salvage.
 */
export function enhanceQuoteOf(hero: Readonly<HeroDoc>, wallet: Readonly<Record<CurrencyId, number>>, uid: string, health: SaveHealth): EnhanceQuote | null {
  const loc = locateItem(hero, uid);
  if (!loc || loc.where === 'recovered') return null;
  const from = loc.item.enhance ?? 0;
  const to = from + 1;
  const cost = enhanceCost(to);
  if (!cost) return { uid, from, to: from, cost: { ash: 0, embers: 0 }, affordable: false, blocked: `Already +${ENHANCE_MAX}`, after: null };
  const can = canEnhance(loc.item, wallet);
  const refusal = enhanceRefusal(loc.where, loc.item);
  const blocked = health !== 'ok' ? ENHANCE_DISABLED_TEXT : refusal ?? (can.ok ? null : can.reason);
  return { uid, from, to, cost, affordable: can.ok, blocked, after: { ...loc.item, enhance: to } };
}

/**
 * The Salvage tab's exact preview of a selection (ProfileView.salvageQuote): the uids `salvageItems` accepts (bag
 * items, no favourites), each refused one with its reason, and the gain — the same draws on the account Forge stream
 * the real salvage of `uids` (in this order) makes, without advancing the stored stream.
 */
export function salvageQuoteOf(hero: Readonly<HeroDoc>, account: Readonly<AccountDoc>, uids: readonly string[], health: SaveHealth): SalvageQuote {
  const accepted: string[] = [];
  const refused: { uid: string; reason: string }[] = [];
  for (const uid of new Set(uids)) {
    const loc = locateItem(hero, uid);
    if (!loc) { refused.push({ uid, reason: 'Not in the bag' }); continue; }
    if (loc.where === 'recovered') { refused.push({ uid, reason: 'Take it first' }); continue; }
    if (loc.where === 'equipped') { refused.push({ uid, reason: loc.slot === 'weapon' ? 'The weapon slot is never empty' : 'Unequip it first' }); continue; }
    if (loc.item.flags.favourite) { refused.push({ uid, reason: 'Favourite' }); continue; }
    const ok = canSalvage(loc.item, hero.equipped);
    if (!ok.ok) { refused.push({ uid, reason: refusalText(ok) }); continue; }
    accepted.push(uid);
  }
  let gain: Partial<Record<CurrencyId, number>> = {};
  let glyphs: SalvageQuote['glyphs'] = {};
  if (accepted.length > 0) {
    const r = salvageItems(hero, account, accepted);
    if (r.ok) {
      gain = Object.fromEntries(Object.entries(r.gained).filter(([, n]) => n > 0));
      glyphs = r.glyphs;
    }
  }
  const blocked = health !== 'ok' ? SALVAGE_DISABLED_QUOTE : accepted.length === 0 ? 'Nothing to salvage' : null;
  return { uids: accepted, refused, gain, glyphs, blocked };
}

/** A Forge action is available (Rest highlights the Forge, SPEC §1.2, §7.2): a salvageable bag item or an affordable Enhance. */
export function forgeActionAvailable(hero: Readonly<HeroDoc>, wallet: Readonly<Record<CurrencyId, number>>): boolean {
  for (const it of hero.bag) if (it && canSalvage(it, hero.equipped).ok) return true;
  const worn = Object.values(hero.equipped).filter((i): i is ItemInstance => !!i);
  for (const it of [...worn, ...hero.bag]) {
    if (!it || it.veiled || !baseDef(it.baseId)) continue;
    if (canEnhance(it, wallet).ok) return true;
  }
  return false;
}
