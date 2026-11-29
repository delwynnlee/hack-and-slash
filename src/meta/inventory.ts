/**
 * Pure inventory operations (SPEC §7.4, §4.9; C). Every rule about hands, rings, level and the weapon slot
 * comes from A's `sim/items/equip.ts` (the single source, M2_PLAN §1.3): these ops call `planEquip`,
 * `applyEquip`, `planUnequip` and `canSalvage` and only move items between the doll, the bag and `recovered`.
 *
 * Every op is pure: it returns `{ ok: true, hero[, account] }` with NEW documents (items are immutable; a flag
 * change makes a new item object) or `{ ok: false, reason }` and never mutates its inputs, so ProfileService can
 * keep the old documents for a rollback when the destination write fails (SPEC §7.13).
 *
 *  - equip: a bag or recovered item; a ring goes to the slot asked for, else the weaker ring (sim/items/
 *    interesting.ts `weakerRingSlot`); the replaced item takes the vacated bag cell (from `recovered`: the first
 *    free cell); a two-hander evicts the off-hand into a free cell, and is REFUSED ("Bag full") without one; an
 *    item above the hero's level is refused ("Requires Lv N"). The equipped item is marked seen.
 *  - unequip: to the first free cell; never the weapon ("The weapon slot is never empty").
 *  - salvage: bag items only, never favourites or equipped items; yields SALVAGE (ITEM_DESIGN §5, SPEC §4.9) from
 *    the account Forge stream (`AccountDoc.forgeRng`); socketed glyphs return to the account; the uids join the
 *    `removedUids` ring (64). All or nothing: one refused uid refuses the call.
 *  - markJunk / favourite (mutually exclusive), markSeen (unknown uids ignored), sort, takeRecovered.
 */
import { Rng } from '../core/rng';
import { EQUIP_SLOTS, applyEquip, canSalvage, equipSlotsFor, planEquip, planUnequip, refusalText } from '../sim/items/equip';
import { weakerRingSlot } from '../sim/items/interesting';
import type { CurrencyId, EquipSlot, GlyphId, ItemInstance, Rarity } from '../sim/items/types';
import { bagFree, locateItem } from './profile';
import type { AccountDoc, HeroDoc } from './types';
import { REMOVED_UIDS_MAX } from './types';
import { addGlyphs, addToWallet } from './wallet';

export type InvResult = { ok: true; hero: HeroDoc } | { ok: false; reason: string };
export type SalvageResult =
  | { ok: true; hero: HeroDoc; account: AccountDoc; gained: Record<CurrencyId, number>; glyphs: Partial<Record<GlyphId, number>> }
  | { ok: false; reason: string };

/** What the ops need besides the docs. */
export interface InvContext {
  /** Area level for the ring default slot's estimate (the courtyard area of the hero's level outside a run). */
  areaLevel: number;
}

/** Salvage yields per rarity (ITEM_DESIGN §5, SPEC §4.9): [ashMin, ashMax], embers, ember chance of 2, tears. */
export const SALVAGE: Readonly<Record<Rarity, { ash: [number, number]; embers: number; embersTwoChance: number; tears: number }>> = {
  common: { ash: [2, 4], embers: 0, embersTwoChance: 0, tears: 0 },
  magic: { ash: [5, 8], embers: 0, embersTwoChance: 0, tears: 0 },
  rare: { ash: [8, 12], embers: 1, embersTwoChance: 0.5, tears: 0 },
  legendary: { ash: [25, 25], embers: 4, embersTwoChance: 0, tears: 1 },
  /** Not in M2 (the M1 rarity id); salvaged like a Legendary. */
  set: { ash: [25, 25], embers: 4, embersTwoChance: 0, tears: 1 },
  mythic: { ash: [40, 40], embers: 0, embersTwoChance: 0, tears: 5 },
};

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** The item with `flags` changed (a new object; the same object when nothing changes). */
function withFlags(item: ItemInstance, f: Partial<ItemInstance['flags']>): ItemInstance {
  const next = { ...item.flags, ...f };
  if (next.favourite === item.flags.favourite && next.junk === item.flags.junk && next.seen === item.flags.seen) return item;
  return { ...item, flags: next };
}

/** Put `items` into the first free cells of `bag` (mutates the given copy); false when they do not fit. */
function placeInBag(bag: (ItemInstance | null)[], items: readonly ItemInstance[]): boolean {
  for (const it of items) {
    const i = bag.indexOf(null);
    if (i < 0) return false;
    bag[i] = it;
  }
  return true;
}

/** Equip a bag / recovered item (see module doc). */
export function equipItem(hero: Readonly<HeroDoc>, uid: string, slot: EquipSlot | undefined, ctx: InvContext): InvResult {
  const loc = locateItem(hero, uid);
  if (!loc) return fail('Unknown item');
  if (loc.where === 'equipped') return fail('Already equipped');
  // Worn items cannot be junk (markJunk refuses them): equipping clears the mark, so an unequipped item never
  // goes back to the bag still in "Junk all" (Inc 1 fixer).
  const item = withFlags(loc.item, { seen: true, junk: false });
  let target = slot;
  if (target === undefined && equipSlotsFor(item).length > 1) target = weakerRingSlot(hero.level, hero.equipped, ctx.areaLevel);
  const fromBag = loc.where === 'bag';
  const plan = planEquip(hero.equipped, item, { heroLevel: hero.level, bagFree: bagFree(hero), fromBag, ...(target ? { slot: target } : {}) });
  if (!plan.ok) return fail(refusalText(plan));
  const equipped = applyEquip(hero.equipped, plan);
  const bag = hero.bag.slice();
  let recovered = hero.recovered;
  const toBag: ItemInstance[] = [];
  if (fromBag) bag[loc.index] = plan.replaced;
  else {
    recovered = hero.recovered.filter((_, i) => i !== loc.index);
    if (plan.replaced) toBag.push(plan.replaced);
  }
  for (const e of plan.evicted) toBag.push(e.item);
  if (!placeInBag(bag, toBag)) return fail('Bag full');
  return { ok: true, hero: { ...hero, equipped, bag, recovered } };
}

/** Unequip a worn item to the bag (never the weapon). */
export function unequipSlot(hero: Readonly<HeroDoc>, slot: EquipSlot): InvResult {
  const plan = planUnequip(hero.equipped, slot, bagFree(hero));
  if (!plan.ok) return fail(refusalText(plan));
  const equipped = { ...hero.equipped };
  delete equipped[slot];
  const bag = hero.bag.slice();
  if (!placeInBag(bag, [plan.item])) return fail('Bag full');
  return { ok: true, hero: { ...hero, equipped, bag } };
}

/** Roll the salvage yield of one item on the Forge stream. */
function salvageYield(rng: Rng, item: ItemInstance): Record<CurrencyId, number> {
  const y = SALVAGE[item.rarity] ?? SALVAGE.common;
  const ash = rng.int(y.ash[0], y.ash[1]);
  let embers = y.embers;
  if (y.embersTwoChance > 0 && rng.next() < y.embersTwoChance) embers = 2;
  return { ash, embers, tears: y.tears };
}

/** Salvage bag items (see module doc). */
export function salvageItems(hero: Readonly<HeroDoc>, account: Readonly<AccountDoc>, uids: readonly string[]): SalvageResult {
  if (uids.length === 0) return fail('Nothing to salvage');
  const unique = [...new Set(uids)];
  const cells: number[] = [];
  for (const uid of unique) {
    const loc = locateItem(hero, uid);
    if (!loc) return fail('Unknown item');
    if (loc.where !== 'bag') return fail(loc.where === 'equipped' ? (loc.slot === 'weapon' ? 'The weapon slot is never empty' : 'Unequip it first') : 'Take it first');
    const ok = canSalvage(loc.item, hero.equipped);
    if (!ok.ok) return fail(refusalText(ok));
    cells.push(loc.index);
  }
  const rng = new Rng(account.forgeRng);
  let gained: Record<CurrencyId, number> = { ash: 0, embers: 0, tears: 0 };
  let glyphs: Partial<Record<GlyphId, number>> = {};
  const bag = hero.bag.slice();
  for (const i of cells) {
    const item = bag[i] as ItemInstance;
    gained = addToWallet(gained, salvageYield(rng, item));
    for (const g of item.sockets.glyphs) if (g) glyphs = addGlyphs(glyphs, { [g]: 1 });
    bag[i] = null;
  }
  const removedUids = [...account.removedUids.filter((u) => !unique.includes(u)), ...unique].slice(-REMOVED_UIDS_MAX);
  const nextAccount: AccountDoc = {
    ...account,
    wallet: addToWallet(account.wallet, gained),
    glyphs: addGlyphs(account.glyphs, glyphs),
    removedUids,
    forgeRng: rng.state,
  };
  return { ok: true, hero: { ...hero, bag }, account: nextAccount, gained, glyphs };
}

/** Replace one item (by location) with a changed copy. */
function replaceItem(hero: Readonly<HeroDoc>, uid: string, f: (it: ItemInstance) => ItemInstance): HeroDoc | null {
  const loc = locateItem(hero, uid);
  if (!loc) return null;
  const next = f(loc.item);
  if (next === loc.item) return hero as HeroDoc;
  if (loc.where === 'equipped') return { ...hero, equipped: { ...hero.equipped, [loc.slot]: next } };
  if (loc.where === 'bag') { const bag = hero.bag.slice(); bag[loc.index] = next; return { ...hero, bag }; }
  const recovered = hero.recovered.slice();
  recovered[loc.index] = next;
  return { ...hero, recovered };
}

/** Mark / unmark junk (bag and recovered items; junk clears the favourite mark). */
export function markJunk(hero: Readonly<HeroDoc>, uid: string, on: boolean): InvResult {
  const loc = locateItem(hero, uid);
  if (!loc) return fail('Unknown item');
  if (on && loc.where === 'equipped') return fail('Unequip it first');
  const next = replaceItem(hero, uid, (it) => withFlags(it, on ? { junk: true, favourite: false } : { junk: false }));
  return next ? { ok: true, hero: next } : fail('Unknown item');
}

/** Mark / unmark a favourite (any item; a favourite is never junk and never salvaged). */
export function markFavourite(hero: Readonly<HeroDoc>, uid: string, on: boolean): InvResult {
  const next = replaceItem(hero, uid, (it) => withFlags(it, on ? { favourite: true, junk: false } : { favourite: false }));
  return next ? { ok: true, hero: next } : fail('Unknown item');
}

/** Mark items seen (unknown uids ignored; always ok). */
export function markSeen(hero: Readonly<HeroDoc>, uids: readonly string[]): InvResult {
  let h = hero as HeroDoc;
  for (const uid of uids) h = replaceItem(h, uid, (it) => withFlags(it, { seen: true })) ?? h;
  return { ok: true, hero: h };
}

const RARITY_RANK: Readonly<Record<Rarity, number>> = { mythic: 0, legendary: 1, set: 1, rare: 2, magic: 3, common: 4 };
const slotRank = (it: ItemInstance): number => {
  const s = equipSlotsFor(it)[0];
  const i = s ? EQUIP_SLOTS.indexOf(s) : -1;
  return i < 0 ? EQUIP_SLOTS.length : i;
};

/** Sort the bag: favourites first, junk last; then rarity, doll slot, item level (high first), uid. */
export function sortBag(hero: Readonly<HeroDoc>): InvResult {
  const items = hero.bag.filter((c): c is ItemInstance => c !== null);
  items.sort((a, b) =>
    (Number(b.flags.favourite) - Number(a.flags.favourite))
    || (Number(a.flags.junk) - Number(b.flags.junk))
    || (RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity])
    || (slotRank(a) - slotRank(b))
    || (b.itemLevel - a.itemLevel)
    || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  const bag: (ItemInstance | null)[] = new Array<ItemInstance | null>(hero.bag.length).fill(null);
  items.forEach((it, i) => { bag[i] = it; });
  return { ok: true, hero: { ...hero, bag } };
}

/** Move a recovered item into the first free bag cell. */
export function takeRecovered(hero: Readonly<HeroDoc>, uid: string): InvResult {
  const i = hero.recovered.findIndex((r) => r.uid === uid);
  if (i < 0) return fail('Unknown item');
  const bag = hero.bag.slice();
  if (!placeInBag(bag, [hero.recovered[i]])) return fail('Bag full');
  return { ok: true, hero: { ...hero, bag, recovered: hero.recovered.filter((_, k) => k !== i) } };
}
