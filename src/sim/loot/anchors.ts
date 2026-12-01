/**
 * Played-time anchors (SPEC §4.6 [M2 decision; owner Q2]) and hard pity (SPEC §4.5). Owner: stream A. Pure.
 *
 *  - First interesting Rare: the first Ossuary elite / chest / secret roll on floor ≥ 2 with
 *    playSec ≥ rareAnchorAtSec, `anchorFired.rare` false and `anchors.interestingRare` false becomes a Rare BUILT
 *    to pass C's `isInterestingRare`: pick the slot with the largest estimated gain of a reference Rare, then up
 *    to 8 constructions (stream hash32(seed, run, hashString(key), rollIndex, 0xA2C1 + k)); none passing → the
 *    attempt with the largest gain, reported as an "anchor fallback". It bypasses the Rare area gate.
 *  - First Legendary ('playedTime' mode): the first Ossuary elite / chest / secret / Vigil roll with
 *    playSec ≥ legendaryAnchorAtSec, `anchorFired.legendary` false and no Legendary yet becomes Penitent's Coil
 *    0.40 / Gravewalker's Treads 0.35 / The Last Bastion 0.25 (Bastion only with a one-hander). 'firstKill' mode:
 *    the first Vigil kill on Descent I gives one instead. Anchors ignore the played-time and area gates, never the
 *    Ossuary rule, and only offer named items in the active pool.
 *  - Hard pity: at n ≥ 300 rolls since the last Legendary, the next elite / chest / secret / Vigil roll that is
 *    Legendary-eligible by area (Ossuary, area ≥ 4, a named Legendary in the pool) is upgraded (pityForced++).
 * Courtyard Spoils never fires an anchor or the hard pity (areaId 'courtyard').
 */
import { Rng, hash32, hashString } from '../../core/rng';
import { ACTIVE_POOL, inPool } from '../../content/items/pools';
import { REQ_LEVEL_SLACK, SLOT_DROP_WEIGHTS } from '../../content/items/rules';
import {
  ANCHOR_BUILD_SALT, EQUIP_SLOTS_OF, INTERESTING_MIN_GAIN, LEGENDARY_ANCHOR_ITEMS, LEGENDARY_ANCHOR_MODE, LEGENDARY_ANCHOR_SOURCES,
  LEGENDARY_MIN_AREA, PITY_HARD_AT, PITY_HARD_SOURCES, RARE_ANCHOR_ATTEMPTS, RARE_ANCHOR_MIN_FLOOR, RARE_ANCHOR_SOURCES,
  RARE_ANCHOR_USEFUL, STARTER_BASELINE, USEFUL_FAMILIES,
} from '../../content/loot/rules';
import type { LegendaryAnchorMode } from '../../content/loot/rules';
import { familyWeight, highestUnlockedTier, roundStep } from '../items/affixes';
import { allBases, namedDef } from '../items/catalog';
import { eligibleFamilies } from '../items/eligibility';
import type { EquippedMap } from '../items/equip';
import { estimate } from '../items/estimate';
import { isInterestingRare } from '../items/interesting';
import { baseWeight, baselineItem, rollBase, rollItem } from '../items/roll';
import type { RollRequest } from '../items/roll';
import type { BaseDef, BaseSlot, EquipSlot, ItemInstance, LootPoolId, NamedItemDef } from '../items/types';
import { namedPool } from './cascade';
import type { DropRef, LootLedger, LootRollCtx } from './types';

const BASE_SLOTS: readonly BaseSlot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring'];

const isOssuary = (ctx: Pick<LootRollCtx, 'areaId'>): boolean => ctx.areaId === 'ossuary';

/** Is the first-Legendary anchor due on this roll? */
export function legendaryAnchorDue(ref: DropRef, ctx: LootRollCtx, ledger: LootLedger, mode: LegendaryAnchorMode = LEGENDARY_ANCHOR_MODE): boolean {
  if (!isOssuary(ctx) || ledger.anchorFired.legendary || ledger.legendaries > 0) return false;
  if (mode === 'firstKill') return ref.kind === 'boss' && (ref.descent ?? ctx.descent) === 1;
  return LEGENDARY_ANCHOR_SOURCES.includes(ref.kind) && ctx.playSec >= ledger.legendaryAnchorAtSec;
}

/** The anchor Legendary (weighted), or null when none is usable or in the pool. */
export function pickAnchorLegendary(rng: Rng, ctx: LootRollCtx, pool: LootPoolId = ACTIVE_POOL): NamedItemDef | null {
  const cands = LEGENDARY_ANCHOR_ITEMS.filter((a) => {
    const n = namedDef(a.namedId);
    return !!n && inPool(n.pool, pool) && (!a.needsOneHander || ctx.loadout.weaponHands === 1);
  });
  if (cands.length === 0) return null;
  return namedDef(rng.weighted(cands, (a) => a.weight).namedId) ?? null;
}

/** Is the hard pity due on this roll? */
export function hardPityDue(ref: DropRef, ctx: LootRollCtx, ledger: LootLedger, pool: LootPoolId = ACTIVE_POOL): boolean {
  return ledger.rollsSinceLegendary >= PITY_HARD_AT && PITY_HARD_SOURCES.includes(ref.kind) && isOssuary(ctx)
    && ctx.areaLevel >= LEGENDARY_MIN_AREA && namedPool('legendary', ctx.areaLevel, { pool }).length > 0;
}

/** Is the first-interesting-Rare anchor due on this roll? */
export function rareAnchorDue(ref: DropRef, ctx: LootRollCtx, ledger: LootLedger): boolean {
  return isOssuary(ctx) && ctx.floor >= RARE_ANCHOR_MIN_FLOOR && RARE_ANCHOR_SOURCES.includes(ref.kind)
    && ctx.playSec >= ledger.rareAnchorAtSec && !ledger.anchorFired.rare && !ledger.anchors.interestingRare;
}

/** The equipped map an estimate compares against: empty slots hold their starter baseline (SPEC §4.6). */
function withBaseline(equipped: EquippedMap, slot: EquipSlot): Partial<Record<EquipSlot, ItemInstance>> {
  const out: Partial<Record<EquipSlot, ItemInstance>> = { ...equipped };
  if (!out[slot]) out[slot] = baselineItem(STARTER_BASELINE[slot]);
  return out;
}

/** Relative gain (best of Strike and Toughness) of putting `item` in `slot`. */
export function anchorGain(level: number, equipped: EquippedMap, slot: EquipSlot, item: ItemInstance, areaLevel: number): number {
  const before = estimate(level, withBaseline(equipped, slot), areaLevel);
  const after = estimate(level, { ...equipped, [slot]: item }, areaLevel);
  const rel = (a: number, b: number): number => (b > 0 ? (a - b) / b : a > b ? 1 : 0);
  return Math.max(rel(after.strike, before.strike), rel(after.toughness, before.toughness));
}

/** The slot of a base slot to compare against (rings: the weaker one is the empty one, else ring1). */
const equipSlotFor = (s: BaseSlot, equipped: EquippedMap): EquipSlot => {
  if (s !== 'ring') return EQUIP_SLOTS_OF[s][0];
  return !equipped.ring1 ? 'ring1' : !equipped.ring2 ? 'ring2' : 'ring1';
};

/** Reference Rare of a slot: its top-weight base, its first 2 useful families at the unlock tier's mean. */
function referenceRare(b: BaseDef, ilvl: number, pool: LootPoolId, req: Omit<RollRequest, 'rarity' | 'itemLevel'>): ItemInstance {
  const item = rollItem(new Rng(1), { ...req, rarity: 'common', itemLevel: ilvl, baseId: b.id, pool, sockets: 0 });
  item.rarity = 'rare';
  const fams = eligibleFamilies(b, { itemLevel: ilvl, pool }).filter((f) => USEFUL_FAMILIES.includes(f.id)).slice(0, RARE_ANCHOR_USEFUL);
  item.affixes = [];
  for (const f of fams) {
    const t = highestUnlockedTier(f, ilvl);
    if (t) item.affixes.push({ family: f.id, tier: t.tier, value: roundStep((t.min + t.max) / 2, f.step) });
  }
  return item;
}

export interface AnchorRareResult { item: ItemInstance; fallback: boolean; slot: EquipSlot }

/**
 * Build the interesting-Rare anchor item (SPEC §4.6 steps 1–2). Inc 3 A-lead: the item level is capped at hero level +
 * REQ_LEVEL_SLACK, so the anchor's required level never exceeds the hero's (`isInterestingRare` requires it; under the
 * highest-Descent policy a floor-2 source of a fresh Descent could otherwise roll an item the hero cannot wear — every
 * attempt failing, an "anchor fallback"). Below the cap the source's own item level is kept.
 */
export function buildAnchorRare(ref: DropRef, ctx: LootRollCtx, ledger: LootLedger, rollIndex: number, reqIn: Omit<RollRequest, 'rarity'>, pool: LootPoolId = ACTIVE_POOL): AnchorRareResult {
  const req: Omit<RollRequest, 'rarity'> = { ...reqIn, itemLevel: Math.max(1, Math.min(reqIn.itemLevel, ctx.heroLevel + REQ_LEVEL_SLACK)) };
  const equipped: EquippedMap = ctx.equipped ?? {};
  const usable = BASE_SLOTS.filter((s) => !(s === 'offhand' && ctx.loadout.weaponHands === 2) && SLOT_DROP_WEIGHTS[s] > 0);
  // 1. Slot: the largest estimated gain of a reference Rare (ties by slot order).
  let bestSlot: BaseSlot | null = null, bestGain = -Infinity;
  for (const s of usable) {
    const bases = allBases().filter((b) => b.slot === s && inPool(b.pool, pool));
    if (bases.length === 0) continue;
    let top = bases[0];
    for (const b of bases) if (baseWeight(b, ctx.classId) > baseWeight(top, ctx.classId)) top = b;
    const g = anchorGain(ctx.heroLevel, equipped, equipSlotFor(s, equipped), referenceRare(top, req.itemLevel, pool, req), ctx.areaLevel);
    if (g > bestGain) { bestGain = g; bestSlot = s; }
  }
  const slot: BaseSlot = bestSlot ?? 'weapon';
  const eqSlot = equipSlotFor(slot, equipped);
  // Inc 3 A-lead: the bases of the slot whose reference Rare reaches the interesting gain (a one-handed dagger cannot beat a
  // worn two-hander, however it rolls); none → every base of the slot (the M2 r2 rule).
  const slotBases = allBases().filter((b) => b.slot === slot && inPool(b.pool, pool));
  let refBest: { base: BaseDef; item: ItemInstance; gain: number } | null = null;
  const able: BaseDef[] = [];
  for (const b of slotBases) {
    const ref0 = referenceRare(b, req.itemLevel, pool, req);
    const g = anchorGain(ctx.heroLevel, equipped, eqSlot, ref0, ctx.areaLevel);
    if (g >= INTERESTING_MIN_GAIN) able.push(b);
    if (!refBest || g > refBest.gain) refBest = { base: b, item: ref0, gain: g };
  }
  const bases = able.length > 0 ? able : slotBases;
  // 2. Up to 8 constructions on the anchor stream.
  let best: ItemInstance | null = null, bestItemGain = -Infinity;
  for (let k = 0; k < RARE_ANCHOR_ATTEMPTS; k++) {
    const rng = new Rng(hash32(ledger.seed, ledger.run, hashString(ref.key), rollIndex, ANCHOR_BUILD_SALT + k));
    // The last attempt (Inc 3 A-lead) builds on the best reference: its base and its two useful families, rolled values.
    const last = k === RARE_ANCHOR_ATTEMPTS - 1 && refBest !== null;
    const base = last ? refBest!.base : bases.length > 0 ? rng.weighted(bases, (b) => baseWeight(b, ctx.classId)) : rollBase(rng, pool, [slot], ctx.classId);
    const useful = eligibleFamilies(base, { itemLevel: req.itemLevel, pool }).filter((f) => USEFUL_FAMILIES.includes(f.id));
    const picks: string[] = last ? refBest!.item.affixes.map((a) => a.family) : [];
    for (let n = 0; !last && n < RARE_ANCHOR_USEFUL && useful.length > 0; n++) {
      const f = rng.weighted(useful, (x) => familyWeight(x, base.slotCode));
      picks.push(f.id);
      useful.splice(useful.indexOf(f), 1);
    }
    const item = rollItem(rng, { ...req, rarity: 'rare', baseId: base.id, affixFamilies: picks, pool });
    if (isInterestingRare(item, { level: ctx.heroLevel, equipped, areaLevel: ctx.areaLevel })) return { item, fallback: false, slot: eqSlot };
    const g = anchorGain(ctx.heroLevel, equipped, eqSlot, item, ctx.areaLevel);
    if (!best || g > bestItemGain) { best = item; bestItemGain = g; }
  }
  return { item: best!, fallback: true, slot: eqSlot };
}
