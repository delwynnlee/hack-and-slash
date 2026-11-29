/**
 * `rollItem(rng, req)` (SPEC §3.4): pure — the same RNG state and request give the same item, byte for byte.
 * Owner: stream A. The RARITY comes in the request (rollDrops runs anchors, pity, the cascade and floors first,
 * SPEC §4.2 step 3); everything else is rolled here in a fixed order:
 *
 *  1. base: forced (named item / anchor / test) or slot by weight (SPEC §3.2) then family within the slot
 *     (dropWeight × class lean 1.5 × off-lean weapon 0.5), restricted to `pool ≤ ACTIVE_POOL` and to `req.slots`;
 *  2. item level (given, clamped 1..19) and required level max(reqLevel[tier − 1], ilvl − 3, 1);
 *  3. affixes: Common 0 · Magic 1 (55 %) or 2 (one prefix + one suffix) · Rare 4 (≤ 3 P, ≤ 3 S) · Legendary its
 *     fixed + `randomAffixes` · Mythic its 4 fixed at the highest unlocked tier; families by weight without
 *     replacement from the eligible pool; tier uniform (Magic: top tier × 2); value per `affixes.ts`;
 *  4. sockets (Common max 55 % else 0…max−1 · Magic 0…max−1 · Rare 0…max−2 · Legendary 0 · Mythic 1; the Tin
 *     Locket always 1; a named item uses its own `sockets`);
 *  5. marks, veil, power rolls (uniform in each range, rounded to step), uid and defVersion.
 * Never touches world.rng: the loot runtime passes a keyed stream (SPEC §2.7).
 */
import { Rng, hashString64 } from '../../core/rng';
import { ACTIVE_POOL, inPool } from '../../content/items/pools';
import {
  ACTIVE_CLASS, ALWAYS_ONE_SOCKET, CLASS_LEAN_MULT, COMMON_MAX_SOCKET_CHANCE, ITEM_DATA_VERSION, ITEM_LEVEL_CAP,
  MAGIC_ONE_AFFIX_CHANCE, MARKS, OFF_LEAN_WEAPON_CATEGORIES, OFF_LEAN_WEAPON_MULT, RARE_AFFIXES, RARE_MAX_PER_KIND,
  REQ_LEVEL_SLACK, SLOT_DROP_WEIGHTS,
} from '../../content/items/rules';
import { familyWeight, highestUnlockedTier, roundStep, rollAffixValue, rollTier } from './affixes';
import { affixDef, allBases, baseDef, namedDef } from './catalog';
import { eligibleFamilies } from './eligibility';
import type {
  AffixFamilyDef, AffixRoll, AreaId, BaseDef, BaseSlot, BaseTier, ClassId, DropSourceKind, ItemInstance, LootPoolId, Rarity,
} from './types';

export interface RollRequest {
  /** `hashString64(ledger.seed + ':' + ref.key + ':' + rollIndex)` (SPEC §2.7 r2.3, `itemUid`). */
  uid: string;
  /** Decided before rollItem (cascade, anchors, pity, floors). 'set' is not rolled in M2. */
  rarity: Rarity;
  /** Already min(19, areaLevel + source bonus); clamped to 1..19 here. */
  itemLevel: number;
  source: DropSourceKind;
  areaId: AreaId; areaLevel: number; heroLevel: number; playSec: number;
  descent?: number; floor?: number;
  /** Default 'revenant' (class lean, classOnly). */
  classId?: ClassId;
  /** Default ACTIVE_POOL. Tests and the χ² override pass 'inc3' / 'inc4'. */
  pool?: LootPoolId;
  /** Force the base family (anchors, essentials, the starter kit, tests). */
  baseId?: string;
  /** Restrict the base to these base slots (the opening urn's upgrade rule, the Rare anchor's slot). */
  slots?: readonly BaseSlot[];
  /** Legendary / Mythic: the named item (rollDrops picks it). Overrides baseId. */
  namedId?: string;
  /** Families placed first, in order, when eligible (the interesting-Rare anchor's useful families). */
  affixFamilies?: readonly string[];
  /** Force the socket count (essentials: 2; the starter kit: 0). Clamped to the base maximum. */
  sockets?: number;
}

const BASE_TIER: BaseTier = 1;

/** Within-slot weight of a base for a class (SPEC §3.2). */
export function baseWeight(b: BaseDef, classId: ClassId = ACTIVE_CLASS): number {
  let w = b.dropWeight;
  if (b.classLean.includes(classId)) w *= CLASS_LEAN_MULT;
  if (OFF_LEAN_WEAPON_CATEGORIES[classId].includes(b.category)) w *= OFF_LEAN_WEAPON_MULT;
  return w;
}

/** Bases a drop may roll: in the pool and in `slots` (all slots when absent). */
export function droppableBases(pool: LootPoolId = ACTIVE_POOL, slots?: readonly BaseSlot[]): BaseDef[] {
  return allBases().filter((b) => inPool(b.pool, pool) && (!slots || slots.includes(b.slot)));
}

/** Pick a base: slot by SLOT_DROP_WEIGHTS among slots that have a droppable base, then family by baseWeight. */
export function rollBase(rng: Rng, pool: LootPoolId = ACTIVE_POOL, slots?: readonly BaseSlot[], classId: ClassId = ACTIVE_CLASS): BaseDef {
  const bases = droppableBases(pool, slots);
  if (bases.length === 0) throw new Error('rollBase: no droppable base for this pool / slot set');
  const slotList: BaseSlot[] = [];
  for (const b of bases) if (!slotList.includes(b.slot)) slotList.push(b.slot);
  const slot = rng.weighted(slotList, (s) => SLOT_DROP_WEIGHTS[s]);
  return rng.weighted(bases.filter((b) => b.slot === slot), (b) => baseWeight(b, classId));
}

/** Required level of a rolled item (SPEC §3.4 step 3). */
export function requiredLevelFor(b: BaseDef, tier: BaseTier, itemLevel: number): number {
  return Math.max(b.reqLevel[tier - 1], itemLevel - REQ_LEVEL_SLACK, 1);
}

/** Item level clamp of M2 (1..19). */
export function clampItemLevel(ilvl: number): number {
  return Math.max(1, Math.min(ITEM_LEVEL_CAP, Math.floor(ilvl)));
}

interface AffixCtx { base: BaseDef; itemLevel: number; classId: ClassId; pool: LootPoolId; magic: boolean }

function addAffix(rng: Rng, ctx: AffixCtx, fam: AffixFamilyDef, out: AffixRoll[], taken: AffixFamilyDef[], fixedTier?: 'highest'): void {
  const t = fixedTier === 'highest' ? highestUnlockedTier(fam, ctx.itemLevel) : rollTier(rng, fam, ctx.itemLevel, ctx.magic);
  if (!t) return;
  out.push({ family: fam.id, tier: t.tier, value: rollAffixValue(rng, fam, t, ctx.base.slotCode, ctx.magic) });
  taken.push(fam);
}

/** Draw `n` families by weight without replacement, honouring the per-kind caps; returns how many were added. */
function drawAffixes(rng: Rng, ctx: AffixCtx, n: number, caps: { prefix: number; suffix: number }, out: AffixRoll[], taken: AffixFamilyDef[]): number {
  let added = 0;
  for (let i = 0; i < n; i++) {
    const p = taken.filter((f) => f.kind === 'prefix').length;
    const s = taken.length - p;
    const pool = eligibleFamilies(ctx.base, { itemLevel: ctx.itemLevel, classId: ctx.classId, pool: ctx.pool, taken })
      .filter((f) => (f.kind === 'prefix' ? p < caps.prefix : s < caps.suffix));
    if (pool.length === 0) break;
    const fam = rng.weighted(pool, (f) => familyWeight(f, ctx.base.slotCode));
    addAffix(rng, ctx, fam, out, taken);
    added++;
  }
  return added;
}

function rollSockets(rng: Rng, b: BaseDef, rarity: Rarity, named: number | null): number {
  const max = b.maxSockets[BASE_TIER - 1];
  if (ALWAYS_ONE_SOCKET.includes(b.id)) return 1;
  if (named !== null) return Math.max(0, Math.min(max, named));
  switch (rarity) {
    case 'common': return max === 0 ? 0 : rng.chance(COMMON_MAX_SOCKET_CHANCE) ? max : rng.int(0, max - 1);
    case 'magic': return max <= 1 ? 0 : rng.int(0, max - 1);
    case 'rare': return rng.int(0, Math.max(0, max - 2));
    default: return 0;
  }
}

/** Roll one item. Pure: identical (rng state, req) → identical item. */
export function rollItem(rng: Rng, req: RollRequest): ItemInstance {
  const classId = req.classId ?? ACTIVE_CLASS;
  const pool = req.pool ?? ACTIVE_POOL;
  const named = req.namedId ? namedDef(req.namedId) : undefined;
  if (req.namedId && !named) throw new Error(`rollItem: unknown named item '${req.namedId}'`);
  const forcedBase = named ? named.baseId : req.baseId;
  const base = forcedBase ? baseDef(forcedBase) : rollBase(rng, pool, req.slots, classId);
  if (!base) throw new Error(`rollItem: unknown base '${String(forcedBase)}'`);
  if (!named && (req.rarity === 'legendary' || req.rarity === 'mythic' || req.rarity === 'set')) {
    throw new Error(`rollItem: a ${req.rarity} needs a namedId`);
  }
  const rarity: Rarity = named ? named.rarity : req.rarity;

  const itemLevel = clampItemLevel(req.itemLevel);
  const ctx: AffixCtx = { base, itemLevel, classId, pool, magic: rarity === 'magic' };
  const affixes: AffixRoll[] = [];
  const taken: AffixFamilyDef[] = [];

  // Forced (anchor) families first, when eligible.
  for (const id of req.affixFamilies ?? []) {
    const fam = affixDef(id);
    if (!fam) continue;
    const ok = eligibleFamilies(base, { itemLevel, classId, pool, taken }).includes(fam);
    if (ok) addAffix(rng, ctx, fam, affixes, taken);
  }

  if (named) {
    // Fixed families: the Mythic's 4 at the highest unlocked tier (SPEC §3.7), Legendaries' (none in M2) likewise.
    for (const fx of named.fixedAffixes) {
      const fam = affixDef(fx.family);
      if (fam && !taken.includes(fam)) addAffix(rng, ctx, fam, affixes, taken, 'highest');
    }
    drawAffixes(rng, ctx, Math.max(0, named.randomAffixes - (affixes.length - named.fixedAffixes.length)), { prefix: RARE_MAX_PER_KIND, suffix: RARE_MAX_PER_KIND }, affixes, taken);
  } else if (rarity === 'magic') {
    const one = rng.chance(MAGIC_ONE_AFFIX_CHANCE);
    const want = Math.max(0, (one ? 1 : 2) - affixes.length);
    drawAffixes(rng, ctx, want, { prefix: 1, suffix: 1 }, affixes, taken);
  } else if (rarity === 'rare') {
    drawAffixes(rng, ctx, Math.max(0, RARE_AFFIXES - affixes.length), { prefix: RARE_MAX_PER_KIND, suffix: RARE_MAX_PER_KIND }, affixes, taken);
  }

  const maxSockets = base.maxSockets[BASE_TIER - 1];
  let sockets = rollSockets(rng, base, rarity, named ? named.sockets : null);
  if (req.sockets !== undefined) sockets = Math.max(0, Math.min(maxSockets, Math.floor(req.sockets)));

  let powerRolls: Record<string, number> | undefined;
  if (named) {
    powerRolls = {};
    for (const key of Object.keys(named.power.rolls).sort()) {
      const r = named.power.rolls[key];
      const lo = Math.min(r.range[0], r.range[1]), hi = Math.max(r.range[0], r.range[1]);
      powerRolls[key] = roundStep(rng.range(lo, hi), r.step);
    }
  }

  const marks = MARKS[rarity];
  const acquired: ItemInstance['acquired'] = {
    at: 0, playSec: req.playSec, source: req.source, areaId: req.areaId, areaLevel: req.areaLevel, heroLevel: req.heroLevel,
  };
  if (req.descent !== undefined) acquired.descent = req.descent;
  if (req.floor !== undefined) acquired.floor = req.floor;

  const item: ItemInstance = {
    uid: req.uid, defVersion: ITEM_DATA_VERSION, baseId: base.id, baseTier: BASE_TIER, rarity,
    itemLevel, requiredLevel: requiredLevelFor(base, BASE_TIER, itemLevel),
    affixes,
    sockets: { max: sockets, glyphs: new Array<null>(sockets).fill(null), bored: false },
    enhance: 0, marks: { left: marks, max: marks }, condition: 'sound',
    veiled: rarity === 'legendary' || rarity === 'mythic',
    acquired,
    flags: { favourite: false, junk: false, seen: false },
  };
  if (named) item.namedId = named.id;
  if (powerRolls) item.powerRolls = powerRolls;
  return item;
}

/**
 * The starter kit (SPEC §3.5): one Common Rusted Greatsword, i1 (9–15), 0 sockets, source 'start'. C's
 * profile creates it for a new hero with a uid of its choice (deterministic per hero).
 */
export function starterWeapon(uid: string): ItemInstance {
  return rollItem(new Rng(1), {
    uid, rarity: 'common', itemLevel: 1, source: 'start', areaId: 'courtyard', areaLevel: 1, heroLevel: 1, playSec: 0,
    baseId: 'greatsword', sockets: 0,
  });
}

/**
 * A Common tier-I item of a base at item level 1 with no affixes and no sockets (the starter baseline of
 * SPEC §4.6, used by C's isInterestingRare for empty slots).
 */
export function baselineItem(baseId: string): ItemInstance {
  return rollItem(new Rng(1), {
    uid: hashString64(`baseline:${baseId}`), rarity: 'common', itemLevel: 1, source: 'start', areaId: 'courtyard',
    areaLevel: 1, heroLevel: 1, playSec: 0, baseId, sockets: 0,
  });
}
