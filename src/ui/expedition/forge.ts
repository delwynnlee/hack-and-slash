/**
 * Forge model (SPEC §7.9; Inc 2 Salvage + Enhance; pure, no DOM; tests/ui-forge.test.ts). What the ForgeScreen's grid,
 * far-side detail and action bar show, from the ProfileView (its optional Inc 2 `enhanceQuote` / `salvageQuote`, each
 * with the default documented in src/meta/types.ts when absent) and A's content (`ENHANCE_COSTS`, the cost ladder: ui
 * may not import C's meta/forge.ts, R16 / hand-off §2 E). Exact numbers come from the quotes; the ladder is a reading aid.
 *
 *  - Salvage tab: bag items only; multi-select by tapping; favourites are never selectable ("Favourite"); "Select junk"
 *    and "All Commons" fill the selection; the armed button reads "Salvage 7 → +31 Ash · +1 Ember" from the exact quote.
 *  - Enhance tab: one item, from the bag or worn (Bag / Worn view); the far side shows before → after (weapon damage,
 *    armour, block, implicits: +3 % per level), the exact cost and the wallet, and the ladder +1…+10.
 *  - Save health (SPEC §7.13): while saving is failing Salvage and Enhance are disabled with that reason; a read-only
 *    profile locks both, as the inventory does, naming its cause (`ProfileView.readOnlyCause`: another tab wrote the
 *    save → reload; else a newer build owns it); the wallet carries the matching seal.
 *  - C7 Forge decisions (SPEC §9 (d), report v3): salvaging a Rare+ item (`salvageDecisions`, one per item) and an
 *    Enhance while another item was also affordable to enhance (`enhanceAlternative`). Socketing is Inc 4.
 */
import { RARITY_LABELS } from '../../content/items/names';
import { ENHANCE_COSTS, ENHANCE_MAX, ENHANCE_STEP } from '../../content/items/rules';
import type { EnhanceQuote, ProfileView, Rarity, SalvageQuote } from '../../meta/types';
import { BAG_SIZE } from '../../meta/types';
import { describeItem, fmtNum, itemTitle, type ItemDescription } from '../../sim/items/describe';
import type { CurrencyId, ItemInstance } from '../../sim/items/types';
import { formatInt } from '../format';
import { gridCells, WORN_ORDER, type CellModel } from '../items/grid';
import { typeset } from '../items/tooltip';
import type { DecisionLog } from '../types';
import { saveHealthText } from './chapel';

export type ForgeTab = 'salvage' | 'enhance';
export type ForgeView = 'bag' | 'worn';

export const FORGE_TABS: readonly ForgeTab[] = ['salvage', 'enhance'];

/** Currency words: singular / plural. */
const CURRENCY_WORD: Readonly<Record<CurrencyId, [string, string]>> = {
  ash: ['Ash', 'Ash'], embers: ['Ember', 'Embers'], tears: ['Tear', 'Tears'],
};
const CURRENCY_ORDER: readonly CurrencyId[] = ['ash', 'embers', 'tears'];

/** "+31 Ash · +1 Ember" (zero amounts left out; nothing → ""). */
export function gainText(gain: Readonly<Partial<Record<CurrencyId, number>>>): string {
  return CURRENCY_ORDER.filter((c) => (gain[c] ?? 0) > 0).map((c) => {
    const n = gain[c] ?? 0;
    return `+${formatInt(n)} ${CURRENCY_WORD[c][n === 1 ? 0 : 1]}`;
  }).join(' · ');
}

/** "250 Grave Ash" / "1,000 Grave Ash + 5 Oath Embers". */
export function costText(cost: { ash: number; embers: number }): string {
  const parts = [`${formatInt(cost.ash)} Grave Ash`];
  if (cost.embers > 0) parts.push(`${formatInt(cost.embers)} Oath ${cost.embers === 1 ? 'Ember' : 'Embers'}`);
  return parts.join(' + ');
}

/** Every Forge action is locked on a read-only profile (a newer build owns the save; the inventory locks likewise). */
export const FORGE_READ_ONLY = 'Read only — a newer version of the game owns this save';
/** The lock when another tab wrote the save since this one loaded it (app/profile READ_ONLY_OTHER_TAB_TEXT's words). */
export const FORGE_READ_ONLY_OTHER_TAB = 'Read only — this save was changed in another tab. Reload to continue.';
/** Why the Forge is locked on a read-only view, by its cause (absent = a newer build, the r2.3 wording). */
export const forgeReadOnlyNote = (v: ProfileView): string => (v.readOnlyCause === 'otherInstance' ? FORGE_READ_ONLY_OTHER_TAB : FORGE_READ_ONLY);
export const SALVAGE_FAILING = 'Saving is failing — salvage is disabled until it works again';
export const ENHANCE_FAILING = 'Saving is failing — Enhance is disabled until it works again';

/** The wallet's seal (SPEC §7.13): "Not saved" while failing, "Read only", "Debug, not saved"; null when saving works. */
export function forgeSeal(v: ProfileView | null): string | null {
  const sh = saveHealthText(v);
  return sh.seal ? sh.text : null;
}

/** The wallet line on the far side ("Grave Ash 260 · Oath Embers 3"; Tears only once found). */
export function walletText(v: ProfileView): string {
  const out = [`Grave Ash ${formatInt(v.wallet.ash)}`, `Oath Embers ${formatInt(v.wallet.embers)}`];
  if (v.wallet.tears > 0) out.push(`Martyr's Tears ${formatInt(v.wallet.tears)}`);
  return out.join(' · ');
}

// ───────────────────────────── grid ─────────────────────────────

export interface ForgeCell extends CellModel {
  /** Can be selected on this tab (an empty cell, a favourite on Salvage: false). */
  selectable: boolean;
  /** Why not ("Favourite"), else null. */
  reason: string | null;
}

/**
 * The 40 cells of a tab and view: Salvage shows the bag (favourites not selectable); Enhance shows the bag or, in the
 * Worn view, the 10 worn slots (recovered items are not enhanced: Take them first).
 */
export function forgeCells(v: ProfileView, tab: ForgeTab, view: ForgeView): ForgeCell[] {
  const worn = tab === 'enhance' && view === 'worn';
  const cells = gridCells(v, worn ? 'worn' : 'all');
  return cells.map((c) => {
    if (!c.item) return { ...c, selectable: false, reason: null };
    if (c.source === 'recovered') return { ...c, dim: true, selectable: false, reason: 'Take it from the inventory first' };
    if (tab === 'salvage' && c.item.flags.favourite) return { ...c, dim: true, selectable: false, reason: 'Favourite' };
    if (tab === 'enhance' && (c.item.enhance ?? 0) >= ENHANCE_MAX) return { ...c, selectable: true, reason: `Already +${ENHANCE_MAX}` };
    return { ...c, selectable: true, reason: null };
  });
}

const bagItems = (v: ProfileView): ItemInstance[] => v.bag.filter((c): c is ItemInstance => c !== null);

/** "Select junk": every junk-marked bag item that is not a favourite. */
export function junkSelection(v: ProfileView): string[] {
  return bagItems(v).filter((i) => i.flags.junk && !i.flags.favourite).map((i) => i.uid);
}

/** "All Commons": every Common bag item that is not a favourite. */
export function commonSelection(v: ProfileView): string[] {
  return bagItems(v).filter((i) => i.rarity === 'common' && !i.flags.favourite).map((i) => i.uid);
}

/** Toggle `uid` in a salvage selection (only selectable bag items; order kept). */
export function toggleSelection(sel: readonly string[], uid: string, cells: readonly ForgeCell[]): string[] {
  if (sel.includes(uid)) return sel.filter((u) => u !== uid);
  const c = cells.find((x) => x.uid === uid);
  return c && c.selectable ? [...sel, uid] : [...sel];
}

/** Drop uids that left the bag (after a salvage, a sort, an equip elsewhere). */
export function pruneSelection(sel: readonly string[], v: ProfileView): string[] {
  const inBag = new Set(bagItems(v).map((i) => i.uid));
  return sel.filter((u) => inBag.has(u));
}

// ───────────────────────────── Salvage ─────────────────────────────

export interface SalvageBar {
  /** "Salvage 7 → +31 Ash · +1 Ember" / "Salvage 7" (no quote) / "Salvage". */
  label: string;
  disabled: boolean;
  /** The disabled reason or a refusal note, else null. */
  note: string | null;
  /** The exact quote (null when the view has none). */
  quote: SalvageQuote | null;
}

/** The salvage action for a selection (SPEC §7.9: the exact preview from ProfileView.salvageQuote; armed in the screen). */
export function salvageBar(v: ProfileView | null, sel: readonly string[]): SalvageBar {
  if (!v) return { label: 'Salvage', disabled: true, note: 'No hero yet', quote: null };
  if (sel.length === 0) return { label: 'Salvage', disabled: true, note: 'Tap items to select them, or use Select junk', quote: null };
  // The UI's own guards (whatever the quote says): read-only locks every action, failing disables salvage (§7.13).
  if (v.saveHealth === 'readOnly') return { label: `Salvage ${sel.length}`, disabled: true, note: forgeReadOnlyNote(v), quote: null };
  if (v.saveHealth === 'failing') return { label: `Salvage ${sel.length}`, disabled: true, note: SALVAGE_FAILING, quote: null };
  const q = v.salvageQuote?.(sel) ?? null;
  if (!q) return { label: `Salvage ${sel.length}`, disabled: false, note: null, quote: null };
  if (q.blocked) return { label: `Salvage ${q.uids.length}`, disabled: true, note: q.blocked, quote: q };
  const gain = gainText(q.gain);
  const refused = q.refused.length > 0 ? `${q.refused.length} kept: ${q.refused[0].reason}` : null;
  return { label: `Salvage ${q.uids.length}${gain ? ` → ${gain}` : ''}`, disabled: q.uids.length === 0, note: refused, quote: q };
}

/** The far side's salvage preview: what goes, by rarity, and what it yields. */
export function salvageSummary(v: ProfileView, sel: readonly string[]): { head: string; lines: string[] } {
  if (sel.length === 0) {
    return { head: 'Salvage', lines: ['Break unwanted items down into Grave Ash and Oath Embers.', 'Favourites and worn items are never salvaged.'] };
  }
  const items = sel.map((u) => bagItems(v).find((i) => i.uid === u)).filter((i): i is ItemInstance => !!i);
  const by = new Map<string, number>();
  for (const it of items) by.set(it.rarity, (by.get(it.rarity) ?? 0) + 1);
  const order = ['common', 'magic', 'rare', 'legendary', 'set', 'mythic'];
  const words: Record<string, string> = { common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary', set: 'Set', mythic: 'Mythic' };
  const counts = order.filter((r) => by.has(r)).map((r) => `${by.get(r)} ${words[r]}`).join(' · ');
  const q = v.salvageQuote?.(sel) ?? null;
  const lines = [`${items.length === 1 ? '1 item' : `${items.length} items`}: ${counts}`];
  if (q && !q.blocked) lines.push(`Yields ${gainText(q.gain) || 'nothing'}`);
  for (const it of items.slice(0, 6)) lines.push(itemTitle(it));
  if (items.length > 6) lines.push(`and ${items.length - 6} more`);
  return { head: `Salvage ${items.length}`, lines };
}

// ───────────────────────────── Enhance ─────────────────────────────

export interface EnhanceRow { label: string; before: string; after: string; changed: boolean }

export interface LadderStep { to: number; cost: string; state: 'done' | 'next' | 'later' }

export interface EnhanceDetail {
  title: string;
  /** "+2 → +3" / "+10 (complete)". */
  step: string;
  rows: EnhanceRow[];
  /** "Cost 40 Grave Ash" or null (no quote / at +10). */
  cost: string | null;
  ladder: LadderStep[];
  /** Button: "Enhance +3 · 90 Ash" / "Enhance". */
  button: string;
  disabled: boolean;
  /** Why disabled, else null. */
  note: string | null;
  quote: EnhanceQuote | null;
}

const damageText = (d: ItemDescription): string | null => (d.weapon ? typeset(`${fmtNum(d.weapon.min)}-${fmtNum(d.weapon.max)}`) : null);

/** Before → after rows: base damage / armour / block and every implicit (SPEC §7.9: +3 % base and implicits per level). */
export function enhanceRows(before: ItemInstance, after: ItemInstance): EnhanceRow[] {
  const a = describeItem(before), b = describeItem(after);
  const rows: EnhanceRow[] = [];
  const push = (label: string, x: string | null, y: string | null): void => {
    if (x === null || y === null) return;
    rows.push({ label, before: x, after: y, changed: x !== y });
  };
  push('Weapon damage', damageText(a), damageText(b));
  push('Armour', a.armour !== null ? fmtNum(a.armour) : null, b.armour !== null ? fmtNum(b.armour) : null);
  if (a.block && b.block) push('Block', `${fmtNum(a.block.chance * 100)}%`, `${fmtNum(b.block.chance * 100)}%`);
  a.implicits.forEach((l, i) => push('Implicit', typeset(l.text), typeset(b.implicits[i]?.text ?? l.text)));
  return rows;
}

/** "250 Ash" / "1 000 Ash + 5 Embers" (button and ladder). */
export const shortCost = (c: { ash: number; embers: number }): string => `${formatInt(c.ash)} Ash${c.embers > 0 ? ` + ${c.embers} ${c.embers === 1 ? 'Ember' : 'Embers'}` : ''}`;

/** The cost ladder +1…+10 from ENHANCE_COSTS, `level` = the item's current Enhance. */
export function enhanceLadder(level: number): LadderStep[] {
  return ENHANCE_COSTS.map((c, k) => {
    const to = k + 1;
    return { to, cost: shortCost(c), state: to <= level ? 'done' : to === level + 1 ? 'next' : 'later' };
  });
}

/** The Enhance tab's far side and action for the selected item (null item → the tab's intro). */
export function enhanceDetail(v: ProfileView | null, item: ItemInstance | null): EnhanceDetail {
  const ladder = enhanceLadder(item?.enhance ?? 0);
  const intro = (note: string): EnhanceDetail => ({ title: 'Enhance', step: '', rows: [], cost: null, ladder, button: 'Enhance', disabled: true, note, quote: null });
  if (!v) return intro('No hero yet');
  if (!item) return intro(`Pick an item: each level adds ${Math.round(ENHANCE_STEP * 100)} % to its base and implicits. It never fails.`);
  const level = item.enhance ?? 0;
  const title = itemTitle(item);
  if (level >= ENHANCE_MAX) {
    return { title, step: `+${ENHANCE_MAX} (complete)`, rows: [], cost: null, ladder, button: 'Enhance', disabled: true, note: `Already +${ENHANCE_MAX}`, quote: null };
  }
  const to = level + 1;
  const after: ItemInstance = { ...item, enhance: to };
  const rows = enhanceRows(item, after);
  if (v.saveHealth === 'readOnly') {
    return { title, step: `+${level} → +${to}`, rows, cost: `Cost ${costText(ENHANCE_COSTS[to - 1])}`, ladder, button: 'Enhance', disabled: true, note: forgeReadOnlyNote(v), quote: null };
  }
  if (!v.enhanceQuote) {
    return { title, step: `+${level} → +${to}`, rows, cost: `Cost ${costText(ENHANCE_COSTS[to - 1])}`, ladder, button: 'Enhance', disabled: true, note: 'Enhance is not available in this build', quote: null };
  }
  const q = v.enhanceQuote(item.uid);
  if (!q) return { title, step: `+${level} → +${to}`, rows, cost: null, ladder, button: 'Enhance', disabled: true, note: 'This item cannot be enhanced here', quote: null };
  // Failing is the UI's own guard: the button is disabled with the save reason even when the quote does not block.
  const blocked = v.saveHealth === 'failing' ? q.blocked ?? ENHANCE_FAILING : q.blocked;
  return {
    title, step: `+${q.from} → +${q.to}`, rows: q.after ? enhanceRows(item, q.after) : rows, cost: `Cost ${costText(q.cost)}`, ladder,
    button: `Enhance +${q.to} · ${shortCost(q.cost)}`, disabled: blocked !== null || !q.affordable, note: blocked ?? (q.affordable ? null : `Need ${costText(q.cost)}`), quote: q,
  };
}

/** Worn slots in the Worn view's order (the first item is the default Enhance selection there). */
export function wornUids(v: ProfileView): string[] {
  return WORN_ORDER.map((s) => v.equipped[s]?.uid ?? null).filter((u): u is string => u !== null);
}

/**
 * A Forge decision (SPEC §9 (d): a Forge spend with an alternative): an Enhance while ANOTHER item also had an affordable
 * quote. Returns the best alternative's uid (the worn weapon first, then worn items, then the bag), else null.
 */
export function enhanceAlternative(v: ProfileView, uid: string): string | null {
  if (!v.enhanceQuote) return null;
  const order = [...wornUids(v), ...bagItems(v).map((i) => i.uid)].slice(0, BAG_SIZE + 10);
  for (const u of order) {
    if (u === uid) continue;
    const q = v.enhanceQuote(u);
    if (q && q.affordable && !q.blocked) return u;
  }
  return null;
}

const RARE_PLUS: ReadonlySet<Rarity> = new Set<Rarity>(['rare', 'legendary', 'set', 'mythic']);

/**
 * The C7 Forge decisions of a salvage (SPEC §9 (d): "salvaging a Rare+ item"; the alternative is keeping it): one per
 * salvaged bag item of rarity Rare, Set, Legendary or Mythic, read from the view BEFORE the salvage (the items are gone
 * after it). Commons and Magics are never a decision; favourites are never salvaged. `uids` = the uids the quote accepted.
 */
export function salvageDecisions(v: ProfileView, uids: readonly string[], at: number): DecisionLog[] {
  const bag = bagItems(v);
  const out: DecisionLog[] = [];
  for (const uid of uids) {
    const it = bag.find((i) => i.uid === uid);
    if (!it || it.flags.favourite || !RARE_PLUS.has(it.rarity)) continue;
    out.push({
      at, kind: 'forge', action: 'salvage', uid, otherUid: null, slot: null, strikeDelta: 0, toughnessDelta: 0,
      text: `salvaged ${RARITY_LABELS[it.rarity]} ${itemTitle(it)} (ilvl ${it.itemLevel}) at the Forge`,
    });
  }
  return out;
}
