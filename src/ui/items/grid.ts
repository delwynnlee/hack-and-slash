/**
 * Inventory grid model (SPEC §7.4): what each of the 40 cells and the 10 doll-strip squares show, derived from
 * the immutable ProfileView. Pure (no DOM); tests/ui-inventory-layout.test.ts and tests/ui-compare.test.ts use it.
 *
 *  - Chips: All · Weapons · Armour · Jewellery filter the bag (non-matching cells dim in place, positions stay:
 *    "the replaced item takes the vacated cell"); **Worn** swaps the grid to the 10 worn items in slot order and,
 *    when `recovered` is non-empty, the recovered items from row 3.
 *  - Markers come from `ProfileView.markers(uid)` (▲ / ▲▼ / ember dot / red bar / skull / ★).
 *  - Preselection: the bag control opens the inventory with the newest unseen Magic+ item selected.
 *  - Doll strip (owner, Inc 1 iPhone session: "cannot tap on equipped item to view details"): its squares are
 *    buttons. A worn item's square selects it exactly as the Worn chip's cell does (`dollTap`); an empty one
 *    switches the bag filter to the chip that holds that slot's items and highlights the slot.
 */
import type { CellMarkers, ProfileView } from '../../meta/types';
import { BAG_SIZE } from '../../meta/types';
import { baseDef } from '../../sim/items/catalog';
import { itemTitle } from '../../sim/items/describe';
import { equipSlotsFor } from '../../sim/items/equip';
import type { BaseCategory, EquipSlot, ItemInstance, Rarity } from '../../sim/items/types';
import { DOLL_ORDER, type ChipId } from './layout';

/** Worn slots in grid order (rows 1–2 of the Worn view). */
export const WORN_ORDER: readonly EquipSlot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'];
/** Doll strip squares, row-major 2 × 5 (defined with the strip's geometry in layout.ts). */
export { DOLL_ORDER };
/** First cell of the recovered rows in the Worn view (row 3). */
export const RECOVERED_FIRST_CELL = 16;

export const SLOT_LABELS: Readonly<Record<EquipSlot, string>> = {
  weapon: 'Weapon', offhand: 'Off-hand', helm: 'Helm', chest: 'Chest', gloves: 'Gloves', boots: 'Boots', belt: 'Belt',
  amulet: 'Amulet', ring1: 'Ring 1', ring2: 'Ring 2',
};

/** Silhouette family of a category (CSS mask while the icon is not painted). */
export type Silhouette = 'blade' | 'staff' | 'bow' | 'shield' | 'focus' | 'helm' | 'chest' | 'gloves' | 'boots' | 'belt' | 'amulet' | 'ring';

export function silhouetteOf(category: BaseCategory | null, slot: EquipSlot | null = null): Silhouette {
  switch (category) {
    case 'w1': case 'w2': return 'blade';
    case 'w1caster': case 'w2caster': return 'staff';
    case 'w2ranged': return 'bow';
    case 'shield': return 'shield';
    case 'focus': return 'focus';
    case 'helm': case 'chest': case 'gloves': case 'boots': case 'belt': case 'amulet': case 'ring': return category;
    default: break;
  }
  switch (slot) {
    case 'weapon': return 'blade';
    case 'offhand': return 'shield';
    case 'ring1': case 'ring2': return 'ring';
    case null: return 'chest';
    default: return slot;
  }
}

export type ItemGroup = Exclude<ChipId, 'all' | 'worn'>;

/** Which filter chip an item belongs to. */
export function groupOf(item: Pick<ItemInstance, 'baseId'>): ItemGroup {
  const b = baseDef(item.baseId);
  switch (b?.slot) {
    case 'weapon': case 'offhand': return 'weapons';
    case 'amulet': case 'ring': return 'jewellery';
    default: return 'armour';
  }
}

export function categoryOf(item: Pick<ItemInstance, 'baseId'>): BaseCategory | null {
  return baseDef(item.baseId)?.category ?? null;
}

export type CellSource = 'bag' | 'worn' | 'recovered' | 'empty';

export interface CellModel {
  index: number;
  source: CellSource;
  item: ItemInstance | null;
  uid: string | null;
  /** Worn view: the slot of this square (also set for an empty worn slot). */
  slot: EquipSlot | null;
  rarity: Rarity | null;
  silhouette: Silhouette;
  /** Filtered out by the active chip (dimmed in place). */
  dim: boolean;
  markers: CellMarkers;
}

const NO_MARKERS: CellMarkers = { compare: null, unseen: false, levelUnmet: false, junk: false, favourite: false };

function cell(index: number, source: CellSource, item: ItemInstance | null, slot: EquipSlot | null, dim: boolean, markers: CellMarkers | null): CellModel {
  return {
    index, source, item, uid: item?.uid ?? null, slot, rarity: item?.rarity ?? null,
    silhouette: silhouetteOf(item ? categoryOf(item) : null, slot), dim, markers: markers ?? NO_MARKERS,
  };
}

/** The 40 cells for a chip (see module doc). */
export function gridCells(view: ProfileView, chip: ChipId): CellModel[] {
  const out: CellModel[] = [];
  if (chip === 'worn') {
    WORN_ORDER.forEach((slot, i) => {
      const it = view.equipped[slot] ?? null;
      const m = it ? view.markers(it.uid) : null;
      out.push(cell(i, it ? 'worn' : 'empty', it, slot, false, m ? { ...m, compare: null } : null));
    });
    while (out.length < RECOVERED_FIRST_CELL) out.push(cell(out.length, 'empty', null, null, false, null));
    for (const it of view.recovered) {
      if (out.length >= BAG_SIZE) break;
      out.push(cell(out.length, 'recovered', it, null, false, view.markers(it.uid)));
    }
    while (out.length < BAG_SIZE) out.push(cell(out.length, 'empty', null, null, false, null));
    return out;
  }
  for (let i = 0; i < BAG_SIZE; i++) {
    const it = view.bag[i] ?? null;
    const dim = !!it && chip !== 'all' && groupOf(it) !== chip;
    out.push(cell(i, it ? 'bag' : 'empty', it, null, dim, it ? view.markers(it.uid) : null));
  }
  return out;
}

export interface DollSquare {
  slot: EquipSlot;
  item: ItemInstance | null;
  silhouette: Silhouette;
  /** The slot a selected bag item goes to, or the empty slot just tapped. */
  highlight: boolean;
  /** This square's worn item is the selection (tapped here or under the Worn chip). */
  selected: boolean;
  /** Accessible name: "Weapon: Mauling Watch Halberd of the Breaker" / "Ring 2: empty". */
  label: string;
}

/** Accessible name of a doll square: "<slot>: <item name>" or "<slot>: empty". */
export function dollLabel(slot: EquipSlot, item: ItemInstance | null): string {
  return `${SLOT_LABELS[slot]}: ${item ? itemTitle(item) : 'empty'}`;
}

/**
 * The doll strip: one square per slot in DOLL_ORDER; `highlight` marks the slot a selected bag item goes to (or the
 * empty slot just tapped); `selectedUid` marks the square whose worn item is selected.
 */
export function dollSquares(view: ProfileView, highlight: EquipSlot | null, selectedUid: string | null = null): DollSquare[] {
  return DOLL_ORDER.map((slot) => {
    const it = view.equipped[slot] ?? null;
    return {
      slot, item: it, silhouette: silhouetteOf(it ? categoryOf(it) : null, slot), highlight: slot === highlight,
      selected: !!it && it.uid === selectedUid, label: dollLabel(slot, it),
    };
  });
}

/** The filter chip that holds a slot's items (the chips filter by `groupOf`, i.e. by the base's slot). */
export function chipForSlot(slot: EquipSlot): ItemGroup {
  switch (slot) {
    case 'weapon': case 'offhand': return 'weapons';
    case 'amulet': case 'ring1': case 'ring2': return 'jewellery';
    default: return 'armour';
  }
}

/** True when `item` can be worn in `slot`. */
export function fitsSlot(item: Pick<ItemInstance, 'baseId'>, slot: EquipSlot): boolean {
  return equipSlotsFor(item).includes(slot);
}

/** What a doll-square tap does to the screen state (the screen applies it, then re-renders). */
export interface DollTap {
  selected: string | null;
  chip: ChipId;
  /** The empty slot tapped (highlighted on the strip until the selection or chip changes), else null. */
  focusSlot: EquipSlot | null;
}

/**
 * A tap on the doll square of `slot`. A worn item: it becomes the selection, exactly as selecting its cell under the
 * Worn chip (tooltip, "Worn in …", Unequip), and the chip stays so the bag remains one tap away. An empty slot: the
 * filter switches to the chip that holds that slot's items and the slot is highlighted; a selected bag item that
 * fits the slot stays selected (its compare is about this slot), anything else is cleared.
 */
export function dollTap(view: ProfileView, slot: EquipSlot, chip: ChipId, selected: string | null): DollTap {
  const worn = view.equipped[slot] ?? null;
  if (worn) return { selected: worn.uid, chip, focusSlot: null };
  const loc = selected ? locate(view, selected) : null;
  const keep = !!loc && loc.where === 'bag' && fitsSlot(loc.item, slot);
  return { selected: keep ? selected : null, chip: chipForSlot(slot), focusSlot: slot };
}

const RANK: Readonly<Record<Rarity, number>> = { common: 0, magic: 1, rare: 2, legendary: 3, set: 3, mythic: 4 };
export const rarityRank = (r: Rarity): number => RANK[r];

/** Newest first: acquired.at, then playSec, then uid (stable). */
function newer(a: ItemInstance, b: ItemInstance): number {
  return (b.acquired.at - a.acquired.at) || (b.acquired.playSec - a.acquired.playSec) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
}

const COMPARE_RANK = { upgrade: 2, mixed: 1 } as const;
/** ▲ 2, ▲▼ 1, else 0; plus 3 when Equip would accept the item (`compare(uid).blocked` null). */
const preselectRank = (view: ProfileView, it: ItemInstance): number => {
  const c = view.markers(it.uid)?.compare;
  const accepted = !view.compare(it.uid)?.blocked;
  return (c ? COMPARE_RANK[c] : 0) + (accepted ? 3 : 0);
};

/**
 * The bag control's preselection (bag + Equip = 2 taps): among unseen Magic-or-better bag items, one Equip would
 * accept first (Inc 2 W0 review fix: an item Equip refuses — "Requires Lv N", a shield under the two-hander — never
 * takes the preselection from one it accepts), then a clear upgrade (▲), then a mixed one (▲▼), then any; within a
 * class the newest, then the opening urn's item (two items taken in the same step tie on time). Null when there is
 * none. (Inc 1 fixer, critic: a same-step kill drop that happened to sort first by uid could take the preselection
 * from the urn's ▲.)
 */
export function preselectUid(view: ProfileView): string | null {
  let best: ItemInstance | null = null;
  let bestRank = -1;
  for (const it of view.bag) {
    if (!it || it.flags.seen || RANK[it.rarity] < RANK.magic) continue;
    const r = preselectRank(view, it);
    if (best && r < bestRank) continue;
    if (!best || r > bestRank) { best = it; bestRank = r; continue; }
    const n = (it.acquired.at - best.acquired.at) || (it.acquired.playSec - best.acquired.playSec);
    if (n < 0) continue;
    if (n > 0) { best = it; continue; }
    const urn = +(it.acquired.source === 'urn') - +(best.acquired.source === 'urn');
    if (urn > 0 || (urn === 0 && newer(it, best) < 0)) best = it;
  }
  return best?.uid ?? null;
}

/** Unseen Magic+ bag items (the bag badge count) and the best unseen rarity (badge dot). */
export function unseenSummary(view: ProfileView): { count: number; rarity: Rarity | null } {
  let count = 0;
  let rarity: Rarity | null = null;
  for (const it of view.bag) {
    if (!it || it.flags.seen || RANK[it.rarity] < RANK.magic) continue;
    count++;
    if (!rarity || RANK[it.rarity] > RANK[rarity]) rarity = it.rarity;
  }
  return { count, rarity };
}

/** Junk-marked bag items that may be salvaged (never favourites): "Junk all (n)". */
export function junkUids(view: ProfileView): string[] {
  const out: string[] = [];
  for (const it of view.bag) if (it && it.flags.junk && !it.flags.favourite) out.push(it.uid);
  return out;
}

export function bagCount(view: ProfileView): number {
  let n = 0;
  for (const it of view.bag) if (it) n++;
  return n;
}

/** Where an item is in the view. */
export function locate(view: ProfileView, uid: string): { where: 'bag' | 'worn' | 'recovered'; item: ItemInstance; slot: EquipSlot | null } | null {
  for (const it of view.bag) if (it && it.uid === uid) return { where: 'bag', item: it, slot: null };
  for (const slot of WORN_ORDER) {
    const it = view.equipped[slot];
    if (it && it.uid === uid) return { where: 'worn', item: it, slot };
  }
  for (const it of view.recovered) if (it.uid === uid) return { where: 'recovered', item: it, slot: null };
  return null;
}

/** The slot a bag item would go to (highlighted on the doll strip): the compare's slot, else its first slot. */
export function targetSlot(view: ProfileView, item: ItemInstance): EquipSlot | null {
  const c = view.compare(item.uid);
  if (c) return c.slot;
  const slots = equipSlotsFor(item);
  return slots[0] ?? null;
}

/** True for a ring (two slots: the Ring 1 / Ring 2 pair replaces Equip). */
export function isRing(item: Pick<ItemInstance, 'baseId'>): boolean {
  return equipSlotsFor(item).length > 1;
}
