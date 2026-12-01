/**
 * Rarity cascade and Treasure Find (SPEC §4.3–§4.4; GAME_BALANCE §8.2–§8.3). Owner: stream A. Pure.
 *
 * Order Mythic → Legendary → (Set: disabled in M2) → Rare → Magic; the first success wins, else Common (sources
 * with a floor are lifted after the cascade). Chance = base × sourceMult × (1 + TF_eff(r)) [× the Legendary pity
 * ramp, × the Mythic soft ramp], capped at 0.5 (Magic 0.7). A check whose eligible pool is empty is SKIPPED (no
 * RNG draw): every gate reads the AREA level, never the item level.
 *  - Mythic: Ossuary, area ≥ 16, a Mythic in the pool.
 *  - Legendary: Ossuary, area ≥ 4, playSec ≥ 20 min, a Legendary with minArea ≤ area in the pool.
 *  - Rare: area ≥ `rareMinArea(areaId)` (the Ossuary 5 since the Inc 3 tuning; Courtyard Spoils 4).
 * `CascadeOpts.pool` / `gatesOpen` are the explicit override of the χ² test at area 40 (SPEC §4.3).
 */
import type { Rng } from '../../core/rng';
import { ACTIVE_POOL, inPool } from '../../content/items/pools';
import type { SourceDef } from '../../content/loot/sources';
import {
  CASCADE_BASE, CASCADE_CAP, CASCADE_CAP_MAGIC, LEGENDARY_AREAS, LEGENDARY_MIN_AREA, LEGENDARY_MIN_PLAY_SEC,
  MYTHIC_MIN_AREA, MYTHIC_RAMP_AFTER_SEC, MYTHIC_RAMP_PER_HOUR, PITY_SOFT_DIV, PITY_SOFT_FROM, RARE_MIN_AREA, RARE_MIN_AREA_BY_AREA, TF_K,
} from '../../content/loot/rules';
import { allNamed } from '../items/catalog';
import type { LootPoolId, NamedItemDef, Rarity } from '../items/types';
import type { LootLedger, LootRollCtx } from './types';

/** Test / harness override of the pool and the gates (the area-40 χ² test, SPEC §4.3). */
export interface CascadeOpts {
  pool?: LootPoolId;
  /** Ignore the area, played-time and Ossuary gates (named items still need to be in the pool). */
  gatesOpen?: boolean;
  /**
   * GAME_BALANCE §8.2 comparison mode ("Set folded into Common", SPEC §4.3): run the Set check (base 0.0026 ×
   * the Legendary multiplier) between Legendary and Rare; a success yields Common (M2 has no Set items). Off in
   * every M2 roll (the Set check is disabled, SPEC §4.1).
   */
  foldSet?: boolean;
}

type Checked = Exclude<Rarity, 'common'>;

/** The Rare gate of an area (content/loot/rules.ts: its own entry, else RARE_MIN_AREA). */
export function rareMinArea(areaId: string): number {
  return RARE_MIN_AREA_BY_AREA[areaId] ?? RARE_MIN_AREA;
}

/** TF_eff(r) = K_r (1 − e^(−TF / K_r)), TF as a fraction (0.25 = 25 %). */
export function tfEff(r: Exclude<Rarity, 'common'>, tf: number): number {
  if (!(tf > 0)) return 0;
  const k = TF_K[r];
  return k * (1 - Math.exp(-tf / k));
}

/** Legendary pity ramp: × (1 + (n − 150) / 50) for n > 150 rolls since the last Legendary or Mythic. */
export function pityMultiplier(rollsSinceLegendary: number): number {
  return rollsSinceLegendary > PITY_SOFT_FROM ? 1 + (rollsSinceLegendary - PITY_SOFT_FROM) / PITY_SOFT_DIV : 1;
}

/** Mythic soft ramp: × (1 + 0.1 per hour of eligible play beyond 12 h). */
export function mythicRamp(mythicEligibleSec: number): number {
  return mythicEligibleSec > MYTHIC_RAMP_AFTER_SEC ? 1 + (MYTHIC_RAMP_PER_HOUR * (mythicEligibleSec - MYTHIC_RAMP_AFTER_SEC)) / 3600 : 1;
}

/** Named items of a rarity that a drop at `area` may be (pool-gated; `gatesOpen` ignores minArea). */
export function namedPool(rarity: 'legendary' | 'mythic', area: number, opts: CascadeOpts = {}): NamedItemDef[] {
  const pool = opts.pool ?? ACTIVE_POOL;
  return allNamed().filter((n) => n.rarity === rarity && inPool(n.pool, pool) && (opts.gatesOpen || n.minArea <= area));
}

/** True when the Legendary-class gates of an area are open (Ossuary only). */
export function legendaryAreaOpen(ctx: Pick<LootRollCtx, 'areaId'>, opts: CascadeOpts = {}): boolean {
  return !!opts.gatesOpen || LEGENDARY_AREAS.includes(ctx.areaId);
}

/** The per-check chances of one item roll (0 = skipped; `set` is 0 unless `foldSet`). */
export function rarityChances(ctx: LootRollCtx, src: SourceDef, ledger: Pick<LootLedger, 'rollsSinceLegendary' | 'mythicEligibleSec'>, opts: CascadeOpts = {}): Record<Checked, number> {
  const area = ctx.areaLevel;
  const open = !!opts.gatesOpen;
  const ossuary = legendaryAreaOpen(ctx, opts);
  const cap = (p: number, c: number): number => Math.max(0, Math.min(c, p));
  const legMult = ctx.descent === 1 && src.legendaryMultDescent1 !== undefined ? src.legendaryMultDescent1 : src.mult.legendary;

  let mythic = 0;
  if (ossuary && (open || area >= MYTHIC_MIN_AREA) && namedPool('mythic', area, opts).length > 0) {
    mythic = cap(CASCADE_BASE.mythic * src.mult.mythic * (1 + tfEff('mythic', ctx.tf)) * mythicRamp(ledger.mythicEligibleSec), CASCADE_CAP);
  }
  let legendary = 0;
  if (ossuary && (open || (area >= LEGENDARY_MIN_AREA && ctx.playSec >= LEGENDARY_MIN_PLAY_SEC)) && namedPool('legendary', area, opts).length > 0) {
    legendary = cap(CASCADE_BASE.legendary * legMult * (1 + tfEff('legendary', ctx.tf)) * pityMultiplier(ledger.rollsSinceLegendary), CASCADE_CAP);
  }
  const set = opts.foldSet ? cap(CASCADE_BASE.set * legMult * (1 + tfEff('set', ctx.tf)), CASCADE_CAP) : 0;
  const rare = open || area >= rareMinArea(ctx.areaId) ? cap(CASCADE_BASE.rare * src.mult.rare * (1 + tfEff('rare', ctx.tf)), CASCADE_CAP) : 0;
  const magic = cap(CASCADE_BASE.magic * src.mult.magic * (1 + tfEff('magic', ctx.tf)), CASCADE_CAP_MAGIC);
  return { mythic, legendary, set, rare, magic };
}

/** Run the cascade: one draw per non-skipped check, highest rarity first. */
export function rollRarity(rng: Rng, chances: Record<Checked, number>): Rarity {
  if (chances.mythic > 0 && rng.next() < chances.mythic) return 'mythic';
  if (chances.legendary > 0 && rng.next() < chances.legendary) return 'legendary';
  if (chances.set > 0 && rng.next() < chances.set) return 'common'; // folded into Common (no Set items in M2)
  if (chances.rare > 0 && rng.next() < chances.rare) return 'rare';
  if (chances.magic > 0 && rng.next() < chances.magic) return 'magic';
  return 'common';
}

/**
 * Exact per-item probabilities of the cascade (no floor), for the χ² tests and the harness:
 * P(r) = c_r × Π(1 − c_higher).
 */
export function cascadeProbabilities(chances: Record<Checked, number>): Record<'common' | Exclude<Checked, 'set'>, number> {
  const pM = chances.mythic;
  const pL = (1 - pM) * chances.legendary;
  const afterL = (1 - pM) * (1 - chances.legendary) * (1 - chances.set);
  const pR = afterL * chances.rare;
  const pG = afterL * (1 - chances.rare) * chances.magic;
  return { mythic: pM, legendary: pL, rare: pR, magic: pG, common: 1 - pM - pL - pR - pG };
}

const ORDER: readonly Rarity[] = ['common', 'magic', 'rare', 'set', 'legendary', 'mythic'];
/** Rarity rank (common 0 … mythic 5). */
export function rarityRank(r: Rarity): number { return ORDER.indexOf(r); }
/** The higher of a rolled rarity and a floor. */
export function applyFloor(r: Rarity, floor: Rarity | null | undefined): Rarity {
  return floor && rarityRank(floor) > rarityRank(r) ? floor : r;
}
