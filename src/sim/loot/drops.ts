/**
 * `rollDrops` (SPEC §4.2 step 3): the pure roll of one source — the runtime and the harness call the same
 * function. Owner: stream A.
 *
 *  1. A `ref.key` already in `ledger.rolledKeys` rolls nothing (and changes nothing). Otherwise the key is
 *     appended (≤ 512 kept), then:
 *  2. Item count from the source row (stream hash32(seed, run, hashString(key), COUNT_STREAM)); the Vigil adds
 *     its first-kill-per-Descent bonus roll; a debug-forced source rolls at least one item.
 *  3. Per item (rollIndex 0, 1 …; stream hash32(seed, run, hashString(key), rollIndex)): debugForce (first item
 *     only), then the Legendary anchor and the Rare anchor (only while anchors are on: `opts.anchors`, else
 *     `ANCHORS_LIVE`, false in Inc 2), then the hard pity, else the cascade (with the pity ramp);
 *     then the source floor (secret / Vigil: Magic; opening urn: Magic for the hero's first 5 runs, for a slot
 *     that is empty or holds a Common, rebuilt on keyed streams until it compares as ▲ — `buildUrnItem`; the
 *     Vigil bonus: Magic- / Rare-or-better); then `rollItem`.
 *     Every item roll increments `rollsSinceLegendary`; a Legendary or Mythic resets it (and counts).
 *  4. Currency (stream hash32(seed, run, hashString(key), CURRENCY_STREAM)); the Vigil's Tears on the hero's first
 *     Vigil kill. Glyphs: Inc 4.
 * Drops are APPENDED to `out` (items first, then currency). `ledger` is mutated in place (the runtime owns a copy).
 * Never draws world.rng; every stream is keyed (SPEC §2.7); `ledger.attempt` never enters a key.
 */
import { Rng, hash32, hashString, hashString64 } from '../../core/rng';
import { ACTIVE_POOL } from '../../content/items/pools';
import { ITEM_LEVEL_CAP } from '../../content/items/rules';
import {
  ANCHORS_LIVE, DISCOVERY_WEIGHT, EQUIP_SLOTS_OF, ROLLED_KEYS_MAX, URN_BUILD_SALT, URN_UPGRADE_ATTEMPTS, URN_UPGRADE_GAIN,
  URN_UPGRADE_MAX_LOSS, USEFUL_FAMILIES, VIGIL_BONUS_FLOOR, VIGIL_BONUS_FLOOR_D1, VIGIL_FIRST_KILL_TEARS,
} from '../../content/loot/rules';
import { familyWeight } from '../items/affixes';
import { allNamed } from '../items/catalog';
import { eligibleFamilies } from '../items/eligibility';
import { isTwoHandedItem } from '../items/equip';
import { compareDeltas, compareSlot } from '../items/interesting';
import { droppableBases, rollBase, rollItem } from '../items/roll';
import type { RollRequest } from '../items/roll';
import type { BaseSlot, EquipSlot, ItemInstance, LootPoolId, NamedItemDef, Rarity } from '../items/types';
import { buildAnchorRare, hardPityDue, legendaryAnchorDue, pickAnchorLegendary, rareAnchorDue } from './anchors';
import { applyFloor, namedPool, rarityChances, rollRarity } from './cascade';
import type { CascadeOpts } from './cascade';
import { rollItemCount, rollSourceCurrency, sourceDef } from './sources';
import type { Drop, DropRef, LootLedger, LootRollCtx } from './types';

/** Stream salts of the per-source draws (outside the rollIndex range 0..15). */
export const COUNT_STREAM = 0x7fff0001;
export const CURRENCY_STREAM = 0x7fff0002;

/** Counters a roll reports to the runtime / harness (report v3 Loot section). */
export interface RollReport {
  rolls: number;
  byRarity: Record<Rarity, number>;
  anchorRare: number; anchorLegendary: number; anchorFallbacks: number; pityForced: number; debugForced: number;
  /** First-runs urn items rebuilt so they compare as ▲ (SPEC §1.3), and rebuilds where no attempt passed. */
  urnRebuilt?: number; urnFallbacks?: number;
}
export const emptyRollReport = (): RollReport => ({
  rolls: 0, byRarity: { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 },
  anchorRare: 0, anchorLegendary: 0, anchorFallbacks: 0, pityForced: 0, debugForced: 0, urnRebuilt: 0, urnFallbacks: 0,
});

export interface RollDropsOpts extends CascadeOpts {
  /** Counters to add to (the runtime's per-world stats, the harness). */
  report?: RollReport;
  /**
   * false = the played-time anchors never fire (the first-Legendary and the interesting-Rare anchor); pity, floors and the
   * first-runs urn are untouched; the ledger's `anchorFired` flags stay false. true = they fire when due. Omitted = the
   * game's setting, `ANCHORS_LIVE` (content/loot/rules.ts): false in Inc 2 (M2_PLAN §0: anchors go live with Inc 3), so
   * the runtime, which never passes it, rolls with the anchors off. The harness passes it explicitly (its sensitivity run).
   */
  anchors?: boolean;
}

/** Legendary pick: weight = source weight (Vigil: its boss weight) × 1.5 while not yet found (SPEC §4.3). */
export function pickNamed(rng: Rng, cands: readonly NamedItemDef[], ref: DropRef, found: readonly string[]): NamedItemDef {
  return rng.weighted(cands, (n) => {
    let w = 0;
    for (const s of n.sources) {
      if (s.kind === 'world') w = Math.max(w, s.weight);
      else if (ref.kind === 'boss' && s.bossId === 'vigil') w = Math.max(w, s.weight);
    }
    return w * (found.includes(n.id) ? 1 : DISCOVERY_WEIGHT);
  });
}

/**
 * Base slots of the opening urn's first-runs rule (SPEC §1.3): base slots with an equip slot that is empty or
 * holds a Common (`loadout.slotsEmpty` ∪ `loadout.slotsCommon`), so the urn's Magic compares as an upgrade (▲).
 * The off-hand is skipped while a two-hander is worn (it could not be equipped). Undefined = no restriction
 * (every slot holds a Magic or better: the floor still applies, any slot may roll).
 */
export function urnSlots(ctx: Pick<LootRollCtx, 'loadout'>, pool: LootPoolId): BaseSlot[] | undefined {
  const l = ctx.loadout;
  const open = (s: EquipSlot): boolean => l.slotsEmpty.includes(s) || (l.slotsCommon ?? []).includes(s);
  const out: BaseSlot[] = [];
  for (const [bs, eqs] of Object.entries(EQUIP_SLOTS_OF) as [BaseSlot, readonly EquipSlot[]][]) {
    if (bs === 'offhand' && l.weaponHands === 2) continue;
    if (eqs.some(open) && droppableBases(pool, [bs]).length > 0) out.push(bs);
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Score of a first-runs urn item against the hero's loadout at roll time (SPEC §1.3, the ProfileView compare
 * rule: an empty slot against its starter baseline, rings against the weaker ring). `ok` = it would show ▲ with a
 * margin (content/loot/rules.ts URN_UPGRADE_*). Pure.
 */
export function urnUpgradeScore(item: ItemInstance, ctx: Pick<LootRollCtx, 'heroLevel' | 'areaLevel' | 'equipped'>): { ok: boolean; score: number } {
  const hero = { level: ctx.heroLevel, equipped: ctx.equipped ?? {}, areaLevel: ctx.areaLevel };
  if (item.requiredLevel > hero.level) return { ok: false, score: -Infinity };
  const slot = compareSlot(item, hero);
  if (!slot) return { ok: false, score: -Infinity };
  if (slot === 'offhand' && hero.equipped.weapon && isTwoHandedItem(hero.equipped.weapon)) return { ok: false, score: -Infinity };
  const d = compareDeltas(item, slot, hero);
  const up = Math.max(d.strike, d.toughness), down = Math.min(d.strike, d.toughness);
  return { ok: up >= URN_UPGRADE_GAIN && down > -URN_UPGRADE_MAX_LOSS, score: up + Math.min(0, down) * 2 };
}

/**
 * The first-runs urn item (SPEC §1.3): the ordinary floored roll when it already compares as ▲, else up to
 * URN_UPGRADE_ATTEMPTS constructions on keyed streams (one useful prefix + one useful suffix on a base of an
 * empty-or-Common slot); none passing → the best-scoring attempt (`fallback`). Never draws world.rng.
 */
export function buildUrnItem(
  rng: Rng, req: Omit<RollRequest, 'rarity'> & { rarity: Rarity }, ctx: LootRollCtx, ledger: LootLedger, keyHash: number,
  rollIndex: number, pool: LootPoolId,
): { item: ItemInstance; rebuilt: boolean; fallback: boolean } {
  const first = rollItem(rng, req);
  const s0 = urnUpgradeScore(first, ctx);
  if (s0.ok) return { item: first, rebuilt: false, fallback: false };
  let best = first, bestScore = s0.score;
  for (let k = 1; k <= URN_UPGRADE_ATTEMPTS; k++) {
    const r = new Rng(hash32(ledger.seed, ledger.run, keyHash, rollIndex, URN_BUILD_SALT + k));
    const base = rollBase(r, pool, req.slots, ctx.classId);
    const useful = eligibleFamilies(base, { itemLevel: req.itemLevel, classId: ctx.classId, pool }).filter((f) => USEFUL_FAMILIES.includes(f.id));
    const picks: string[] = [];
    for (const kind of ['prefix', 'suffix'] as const) {
      const c = useful.filter((f) => f.kind === kind);
      if (c.length > 0) picks.push(r.weighted(c, (f) => familyWeight(f, base.slotCode)).id);
    }
    const item = rollItem(r, { ...req, baseId: base.id, affixFamilies: picks });
    const sc = urnUpgradeScore(item, ctx);
    if (sc.ok) return { item, rebuilt: true, fallback: false };
    if (sc.score > bestScore) { best = item; bestScore = sc.score; }
  }
  return { item: best, rebuilt: best !== first, fallback: true };
}

/**
 * The uid of roll `rollIndex` of source `key` for the hero whose ledger seed is `seed` (SPEC §2.7 r2.3): salted with
 * the seed so two heroes (or a hero re-created under a kept id) never share a uid for the same key, while one hero
 * still re-rolls the same uid for the same key (crash-before-write replays, the `knownUid` guard).
 */
export function itemUid(seed: number, key: string, rollIndex: number): string {
  return hashString64(`${seed >>> 0}:${key}:${rollIndex}`);
}

/** The pure roll of one source (see module doc). */
export function rollDrops(ref: DropRef, ctx: LootRollCtx, ledger: LootLedger, out: Drop[], opts: RollDropsOpts = {}): void {
  if (ledger.rolledKeys.includes(ref.key)) return;
  const src = sourceDef(ref.kind);
  ledger.rolledKeys.push(ref.key);
  while (ledger.rolledKeys.length > ROLLED_KEYS_MAX) ledger.rolledKeys.shift();
  if (!src) return;

  const pool = opts.pool ?? ACTIVE_POOL;
  const keyHash = hashString(ref.key);
  const descent = ref.descent ?? ctx.descent;
  const countRng = new Rng(hash32(ledger.seed, ledger.run, keyHash, COUNT_STREAM));
  let count = rollItemCount(countRng, src);
  let bonusFloor: Rarity | null = null;
  let tears = 0;
  if (ref.kind === 'boss' && ctx.areaId === 'ossuary' && !ledger.vigilFirstKills.includes(descent)) {
    if (ledger.vigilFirstKills.length === 0) tears = VIGIL_FIRST_KILL_TEARS;
    ledger.vigilFirstKills.push(descent);
    bonusFloor = descent === 1 ? VIGIL_BONUS_FLOOR_D1 : VIGIL_BONUS_FLOOR;
    count += 1;
  }
  const debug = ctx.debugForce;
  if (debug && count === 0) count = 1;
  const ilvl = Math.min(ITEM_LEVEL_CAP, Math.max(1, ctx.areaLevel + src.ilvlBonus));
  const report = opts.report;
  const anchors = opts.anchors ?? ANCHORS_LIVE;

  for (let i = 0; i < count; i++) {
    const rng = new Rng(hash32(ledger.seed, ledger.run, keyHash, i));
    const req = {
      uid: itemUid(ledger.seed, ref.key, i), itemLevel: ilvl, source: ref.kind, areaId: ctx.areaId, areaLevel: ctx.areaLevel,
      heroLevel: ctx.heroLevel, playSec: ctx.playSec, classId: ctx.classId, pool,
      ...(ctx.areaId === 'ossuary' ? { descent, floor: ctx.floor } : {}),
    };
    let rarity: Rarity;
    let named: NamedItemDef | null = null;
    let forcedItem = null as ReturnType<typeof buildAnchorRare> | null;
    let slots: BaseSlot[] | undefined;
    let urnUpgrade = false;

    if (i === 0 && debug) {
      // ?forceDrop: this rarity, gates ignored (named items from the whole catalogue).
      rarity = debug === 'set' ? 'rare' : debug;
      if (rarity === 'legendary' || rarity === 'mythic') {
        const cands = allNamed().filter((n) => n.rarity === rarity);
        named = cands.length > 0 ? pickNamed(rng, cands, ref, ledger.namedFound) : null;
        if (!named) rarity = 'rare';
      }
      if (report) report.debugForced++;
    } else if (anchors && legendaryAnchorDue(ref, ctx, ledger) && (named = pickAnchorLegendary(rng, ctx, pool))) {
      rarity = 'legendary';
      if (report) report.anchorLegendary++;
    } else if (anchors && rareAnchorDue(ref, ctx, ledger)) {
      forcedItem = buildAnchorRare(ref, ctx, ledger, i, req, pool);
      ledger.anchorFired.rare = true;
      rarity = 'rare';
      if (report) { report.anchorRare++; if (forcedItem.fallback) report.anchorFallbacks++; }
    } else if (hardPityDue(ref, ctx, ledger, pool)) {
      rarity = 'legendary';
      named = pickNamed(rng, namedPool('legendary', ctx.areaLevel, { pool }), ref, ledger.namedFound);
      ledger.pityForced++;
      if (report) report.pityForced++;
    } else {
      rarity = rollRarity(rng, rarityChances(ctx, src, ledger, opts));
      if (rarity === 'legendary' || rarity === 'mythic') {
        named = pickNamed(rng, namedPool(rarity, ctx.areaLevel, opts), ref, ledger.namedFound);
      }
      const isBonus = bonusFloor !== null && i === count - 1;
      urnUpgrade = ref.kind === 'urn' && ctx.firstRuns && !!src.firstRunsFloor && !named;
      const floor = isBonus ? bonusFloor : urnUpgrade ? src.firstRunsFloor ?? null : src.floor;
      rarity = applyFloor(rarity, floor);
      // The first-runs urn item goes to a slot that is empty or holds a Common, so its compare shows ▲.
      if (urnUpgrade) slots = urnSlots(ctx, pool);
    }

    let item: ItemInstance;
    if (forcedItem) item = forcedItem.item;
    else if (urnUpgrade) {
      const u = buildUrnItem(rng, { ...req, rarity, ...(slots ? { slots } : {}) }, ctx, ledger, keyHash, i, pool);
      item = u.item;
      if (report) { if (u.rebuilt) report.urnRebuilt = (report.urnRebuilt ?? 0) + 1; if (u.fallback) report.urnFallbacks = (report.urnFallbacks ?? 0) + 1; }
    } else item = rollItem(rng, { ...req, rarity, ...(named ? { namedId: named.id } : {}), ...(slots ? { slots } : {}) });
    if (i === 0 && debug) item.acquired.source = 'debug';

    if (item.rarity === 'legendary' || item.rarity === 'mythic') {
      ledger.rollsSinceLegendary = 0;
      if (item.rarity === 'legendary') { ledger.legendaries++; ledger.anchorFired.legendary = true; } else ledger.mythics++;
    } else {
      ledger.rollsSinceLegendary++;
    }
    if (report) { report.rolls++; report.byRarity[item.rarity]++; }
    out.push({ kind: 'item', item });
  }

  const curRng = new Rng(hash32(ledger.seed, ledger.run, keyHash, CURRENCY_STREAM));
  for (const c of rollSourceCurrency(curRng, src, ctx.areaLevel, descent)) out.push({ kind: 'currency', id: c.id, amount: c.amount });
  if (tears > 0) out.push({ kind: 'currency', id: 'tears', amount: tears });
}
