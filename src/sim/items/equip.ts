/**
 * Equip rules — the SINGLE source (SPEC §3.2 hand rules, M2_PLAN §1.3 "one source per rule"). Owner: stream A.
 * C's `meta/inventory` ops call these and never re-implement a hand, ring, level or weapon rule. Pure: every
 * function returns a plan or a refusal and never mutates its inputs.
 *
 * Rules:
 *  - Every item is equippable by the Revenant (class lean never restricts use); only `requiredLevel ≤ heroLevel`.
 *  - A two-hander (w2, w2ranged, w2caster) blocks the off-hand: equipping one moves the off-hand item to the bag;
 *    with no bag cell for it the equip is refused ('bagFull'). An off-hand cannot be equipped while a two-hander
 *    is worn ('twoHanded').
 *  - The off-hand takes a shield or a focus only (no dual wielding); a weapon goes to 'weapon' only.
 *  - Rings go to ring1 or ring2 (the caller names the slot; default: the first empty ring slot, else ring1).
 *  - The weapon slot is never empty: the weapon can be swapped but not unequipped ('weapon'), and an equipped item
 *    cannot be salvaged ('equipped'); favourites cannot be salvaged ('favourite').
 *  - Bag accounting: an item equipped FROM the bag frees its cell, the replaced item takes it (SPEC §7.4 "the
 *    replaced item takes the vacated cell"), each further displaced item needs a free cell.
 */
import { EQUIP_SLOTS_OF } from '../../content/loot/rules';
import { OFFHAND_CATEGORIES } from '../../content/items/rules';
import type { LoadoutSummary } from '../loot/types';
import { baseDef, isTwoHanded } from './catalog';
import type { BaseCategory, EquipSlot, ItemInstance } from './types';

/** Worn items by slot (a missing key = an empty slot). */
export type EquippedMap = Readonly<Partial<Record<EquipSlot, ItemInstance>>>;

/** Every equip slot in doll order (weapon first). */
export const EQUIP_SLOTS: readonly EquipSlot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'];

export type EquipRefusalReason = 'level' | 'slot' | 'veiled' | 'twoHanded' | 'bagFull' | 'weapon' | 'equipped' | 'favourite' | 'unknownBase' | 'empty';
export interface EquipRefusal { ok: false; reason: EquipRefusalReason; /** 'level': the required level. */ required?: number }

export interface EquipPlan {
  ok: true;
  slot: EquipSlot;
  item: ItemInstance;
  /** The item that was in `slot` (goes to the vacated bag cell when equipping from the bag). */
  replaced: ItemInstance | null;
  /** Other items moved to the bag (the off-hand when a two-hander is equipped). */
  evicted: { slot: EquipSlot; item: ItemInstance }[];
  /** Free bag cells the plan consumes (≤ bagFree). */
  bagCellsNeeded: number;
}

export interface EquipOpts {
  heroLevel: number;
  /** Free bag cells now. */
  bagFree: number;
  /** The item comes from the bag (its cell is freed). */
  fromBag: boolean;
  /** Target slot (rings: ring1 / ring2). Default: `defaultSlotFor`. */
  slot?: EquipSlot;
}

const refuse = (reason: EquipRefusalReason, required?: number): EquipRefusal =>
  (required === undefined ? { ok: false, reason } : { ok: false, reason, required });

/** The slots an item can be equipped into (rings: both ring slots). Unknown base → none. */
export function equipSlotsFor(item: Pick<ItemInstance, 'baseId'>): readonly EquipSlot[] {
  const b = baseDef(item.baseId);
  return b ? EQUIP_SLOTS_OF[b.slot] : [];
}

/** True for a two-handed item (it blocks the off-hand). */
export function isTwoHandedItem(item: Pick<ItemInstance, 'baseId'>): boolean {
  const b = baseDef(item.baseId);
  return !!b && isTwoHanded(b);
}

/** Default slot: the only slot, or for rings the first empty ring slot (else ring1). */
export function defaultSlotFor(equipped: EquippedMap, item: Pick<ItemInstance, 'baseId'>): EquipSlot | null {
  const slots = equipSlotsFor(item);
  if (slots.length === 0) return null;
  if (slots.length === 1) return slots[0];
  for (const s of slots) if (!equipped[s]) return s;
  return slots[0];
}

/** Can `item` be equipped, and what moves? (SPEC §3.2, §7.4.) */
export function planEquip(equipped: EquippedMap, item: ItemInstance, opts: EquipOpts): EquipPlan | EquipRefusal {
  const b = baseDef(item.baseId);
  if (!b) return refuse('unknownBase');
  if (item.veiled) return refuse('veiled');
  const slot = opts.slot ?? defaultSlotFor(equipped, item);
  if (!slot || !EQUIP_SLOTS_OF[b.slot].includes(slot)) return refuse('slot');
  if (item.requiredLevel > opts.heroLevel) return refuse('level', item.requiredLevel);
  if (slot === 'offhand') {
    const w = equipped.weapon;
    if (w && isTwoHandedItem(w)) return refuse('twoHanded');
  }
  const replaced = equipped[slot] && equipped[slot] !== item ? equipped[slot] ?? null : null;
  const evicted: { slot: EquipSlot; item: ItemInstance }[] = [];
  if (slot === 'weapon' && isTwoHanded(b) && equipped.offhand) evicted.push({ slot: 'offhand', item: equipped.offhand });
  const need = (replaced ? 1 : 0) + evicted.length - (opts.fromBag ? 1 : 0);
  if (need > opts.bagFree) return refuse('bagFull');
  return { ok: true, slot, item, replaced, evicted, bagCellsNeeded: Math.max(0, need) };
}

/** The equipped map after a plan (new object; inputs unchanged). */
export function applyEquip(equipped: EquippedMap, plan: EquipPlan): Partial<Record<EquipSlot, ItemInstance>> {
  const next: Partial<Record<EquipSlot, ItemInstance>> = { ...equipped };
  for (const e of plan.evicted) delete next[e.slot];
  // The same item worn in the other ring slot moves (never worn twice).
  for (const s of EQUIP_SLOTS) if (s !== plan.slot && next[s] === plan.item) delete next[s];
  next[plan.slot] = plan.item;
  return next;
}

/** Can the item in `slot` go to the bag? The weapon never can (the slot is never empty). */
export function planUnequip(equipped: EquippedMap, slot: EquipSlot, bagFree: number): { ok: true; item: ItemInstance } | EquipRefusal {
  const item = equipped[slot];
  if (!item) return refuse('empty');
  if (slot === 'weapon') return refuse('weapon');
  if (bagFree < 1) return refuse('bagFull');
  return { ok: true, item };
}

/** Can an item be salvaged? Not a favourite, not while equipped (the weapon is always equipped). */
export function canSalvage(item: ItemInstance, equipped: EquippedMap): { ok: true } | EquipRefusal {
  if (item.flags.favourite) return refuse('favourite');
  for (const s of EQUIP_SLOTS) if (equipped[s] === item || equipped[s]?.uid === item.uid) return refuse(s === 'weapon' ? 'weapon' : 'equipped');
  return { ok: true };
}

/**
 * The worn items a compare must be made against when `item` goes into `slot` (SPEC §7.4: two-handers compare
 * against weapon + off-hand together and show "Unequips: <off-hand>"). Empty slots contribute nothing.
 */
export function displacedBy(equipped: EquippedMap, item: Pick<ItemInstance, 'baseId'>, slot: EquipSlot): ItemInstance[] {
  const out: ItemInstance[] = [];
  const cur = equipped[slot];
  if (cur) out.push(cur);
  if (slot === 'weapon' && isTwoHandedItem(item) && equipped.offhand) out.push(equipped.offhand);
  if (slot === 'offhand' && equipped.weapon && isTwoHandedItem(equipped.weapon)) { /* refused: nothing displaced */ }
  return out;
}

/** Short player-facing reason (E may restyle it): "Requires Lv 7", "Bag full", … */
export function refusalText(r: EquipRefusal): string {
  switch (r.reason) {
    case 'level': return `Requires Lv ${r.required ?? '?'}`;
    case 'slot': return 'Does not fit that slot';
    case 'veiled': return 'Reveal it first';
    case 'twoHanded': return 'A two-handed weapon is equipped';
    case 'bagFull': return 'Bag full';
    case 'weapon': return 'The weapon slot is never empty';
    case 'equipped': return 'Unequip it first';
    case 'favourite': return 'Favourites cannot be salvaged';
    case 'unknownBase': return 'Unknown item';
    case 'empty': return 'Nothing equipped';
  }
}

/**
 * What the loot anchors need of a loadout (SPEC §4.6 "usable with the current loadout") and what the opening
 * urn's first-runs floor needs (SPEC §1.3: the slots that are empty or hold a Common).
 */
export function loadoutSummary(equipped: EquippedMap): LoadoutSummary {
  const w = equipped.weapon;
  const off = equipped.offhand ? baseDef(equipped.offhand.baseId) : undefined;
  const offhand: BaseCategory | null = off && OFFHAND_CATEGORIES.includes(off.category) ? off.category : null;
  return {
    weaponHands: w && !isTwoHandedItem(w) && baseDef(w.baseId)?.weapon ? 1 : 2,
    offhand,
    slotsEmpty: EQUIP_SLOTS.filter((s) => !equipped[s]),
    slotsCommon: EQUIP_SLOTS.filter((s) => equipped[s]?.rarity === 'common'),
  };
}
