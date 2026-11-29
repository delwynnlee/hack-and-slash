/**
 * Compare block and the contextual Primary action of the inventory (SPEC §7.4). Pure: the numbers come from the
 * ProfileView's CompareModel (C: Strike / Toughness deltas from `sim/items/estimate.ts`, equip refusals from A's
 * `sim/items/equip.ts`); this module only words and formats them. tests/ui-compare.test.ts covers it.
 *
 *  - Delta text: "+49%", "+6.1%", "−1.2%", "+0.0%" (one decimal below 10 %, whole numbers from 10 %).
 *  - Markers: ▲ green clear upgrade · ▲▼ amber mixed (a decision) · ▼ downgrade · none for "same".
 *  - Primary: Equip (bag item) · Ring 1 / Ring 2 (a ring: each labelled with its Strike/Toughness delta) ·
 *    Unequip (a worn item other than the weapon) · Take (a recovered item); disabled with the reason.
 *  - C7 (SPEC §9): an equip / keep / salvage after viewing a compare with mixed deltas (one axis ≥ +1 %, the
 *    other ≤ −1 %) is a decision; a clear upgrade never is.
 */
import type { CompareModel, ProfileView } from '../../meta/types';
import { itemTitle } from '../../sim/items/describe';
import type { EquipSlot, ItemInstance } from '../../sim/items/types';
import { RARITY_LABELS } from '../../content/items/names';
import { isRing, locate, SLOT_LABELS } from './grid';

export type DeltaTone = 'up' | 'down' | 'flat';

const MINUS = '−';

/** A fraction as a signed percentage: 0.49 → "+49%", 0.061 → "+6.1%", −0.012 → "−1.2%", 0 → "+0.0%". */
export function formatDelta(frac: number): string {
  const v = Number.isFinite(frac) ? frac * 100 : 0;
  const abs = Math.abs(v);
  const s = abs >= 10 ? String(Math.round(abs)) : (Math.round(abs * 10) / 10).toFixed(1);
  const zero = Number(s) === 0;
  return `${v < 0 && !zero ? MINUS : '+'}${s}%`;
}

/**
 * Colour of a delta: ≥ +3 % up, ≤ −3 % down, else flat (grey). 3 % is the ▲ threshold (SPEC §4.6): a smaller
 * change is noise in the estimate, and a red −0.6 % beside a ▲ read as a contradiction (Inc 1 fixer, critic).
 */
export const DELTA_TONE_FRAC = 0.03;
export function deltaTone(frac: number): DeltaTone {
  if (frac >= DELTA_TONE_FRAC - 1e-12) return 'up';
  if (frac <= -DELTA_TONE_FRAC + 1e-12) return 'down';
  return 'flat';
}

export const VERDICT_MARK: Readonly<Record<CompareModel['verdict'], string>> = { upgrade: '▲', mixed: '▲▼', downgrade: '▼', same: '' };

/** "Magic Kettle Hat (item level 5)" style name of an equipped item. */
export function wornName(it: ItemInstance): string {
  return `${itemTitle(it)} (${RARITY_LABELS[it.rarity]}, item level ${it.itemLevel})`;
}

export interface CompareBlock {
  /** "vs equipped Rusted Greatsword (Common, item level 5)" or "Helm slot is empty · vs starter gear". */
  against: string;
  strike: { text: string; tone: DeltaTone };
  toughness: { text: string; tone: DeltaTone };
  verdict: CompareModel['verdict'];
  mark: string;
  /** "Unequips: Bastion Shield" (two-hander over an off-hand), else null. */
  unequips: string | null;
  /** Why Equip is disabled, else null. */
  blocked: string | null;
}

export function compareBlock(c: CompareModel): CompareBlock {
  const against = c.replaces.length > 0
    ? `vs equipped ${c.replaces.map(wornName).join(' + ')}`
    // An empty slot compares against the starter baseline (SPEC §4.6), not against nothing: say so.
    : `${SLOT_LABELS[c.slot]} slot is empty · vs starter gear`;
  return {
    against,
    strike: { text: formatDelta(c.strikeDelta), tone: deltaTone(c.strikeDelta) },
    toughness: { text: formatDelta(c.toughnessDelta), tone: deltaTone(c.toughnessDelta) },
    verdict: c.verdict,
    mark: VERDICT_MARK[c.verdict],
    unequips: c.unequips ? `Unequips: ${itemTitle(c.unequips)}` : null,
    blocked: c.blocked,
  };
}

/** Short delta label of a ring button: "S +6% T −4%". */
export function ringDeltaLabel(c: CompareModel | null): string {
  if (!c) return '';
  return `S ${formatDelta(c.strikeDelta)} T ${formatDelta(c.toughnessDelta)}`;
}

export type PrimaryKind = 'equip' | 'rings' | 'unequip' | 'take' | 'none';

export interface PrimaryAction {
  kind: PrimaryKind;
  label: string;
  /** Disabled reason (shown in the status line), or null when the action is available. */
  reason: string | null;
  /** Rings: both buttons with their own compare and reason. */
  rings: { slot: 'ring1' | 'ring2'; label: string; sub: string; strike: string; toughness: string; reason: string | null }[] | null;
}

const NONE: PrimaryAction = { kind: 'none', label: 'Equip', reason: 'Select an item', rings: null };

/** The Primary button for the selected uid (null = nothing selected). */
export function primaryAction(view: ProfileView, uid: string | null): PrimaryAction {
  if (!uid) return NONE;
  const loc = locate(view, uid);
  if (!loc) return NONE;
  if (loc.where === 'worn') {
    if (loc.slot === 'weapon') return { kind: 'unequip', label: 'Unequip', reason: 'The weapon slot is never empty', rings: null };
    const free = view.bag.some((c) => c === null);
    return { kind: 'unequip', label: 'Unequip', reason: free ? null : 'Bag full', rings: null };
  }
  if (loc.where === 'recovered') {
    const free = view.bag.some((c) => c === null);
    return { kind: 'take', label: 'Take', reason: free ? null : 'Bag full', rings: null };
  }
  if (isRing(loc.item)) {
    const rings = (['ring1', 'ring2'] as const).map((slot) => {
      const c = view.compare(uid, slot);
      return {
        slot, label: slot === 'ring1' ? 'Ring 1' : 'Ring 2', sub: ringDeltaLabel(c),
        strike: c ? `S ${formatDelta(c.strikeDelta)}` : '', toughness: c ? `T ${formatDelta(c.toughnessDelta)}` : '',
        reason: c ? c.blocked : 'Unknown item',
      };
    });
    const reason = rings.every((r) => r.reason) ? rings[0].reason : null;
    return { kind: 'rings', label: 'Equip', reason, rings };
  }
  const c = view.compare(uid);
  return { kind: 'equip', label: 'Equip', reason: c ? c.blocked : 'Unknown item', rings: null };
}

/** SPEC §9 C7: mixed deltas (one axis ≥ +1 %, the other ≤ −1 %). */
export function isDecision(c: Pick<CompareModel, 'strikeDelta' | 'toughnessDelta'> | null): boolean {
  if (!c) return false;
  const hi = Math.max(c.strikeDelta, c.toughnessDelta), lo = Math.min(c.strikeDelta, c.toughnessDelta);
  return hi >= 0.01 - 1e-12 && lo <= -0.01 + 1e-12;
}

/** One decision-log line: "equipped Magic Kettle Hat (ilvl 5) over Rare Hollow Hood (ilvl 4)". */
export function decisionText(action: 'equip' | 'keep' | 'salvage', item: ItemInstance, c: CompareModel): string {
  const name = (it: ItemInstance): string => `${RARITY_LABELS[it.rarity]} ${itemTitle(it)} (ilvl ${it.itemLevel})`;
  const over = c.replaces.length > 0 ? ` over ${c.replaces.map(name).join(' + ')}` : '';
  const verb = action === 'equip' ? 'equipped' : action === 'salvage' ? 'salvaged' : 'kept';
  return `${verb} ${name(item)}${over}`;
}

/** Slot label for the status line. */
export function slotLabel(slot: EquipSlot): string { return SLOT_LABELS[slot]; }
