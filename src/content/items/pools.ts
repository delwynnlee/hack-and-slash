/**
 * Loot pool gates (SPEC §3.4 step 2, §14). Owner: stream A. Pure data + one pure comparison.
 *
 * Every base, affix family and named item carries `pool: LootPoolId`, the first increment whose drops may roll
 * it. A drop may roll a piece of content only when `pool ≤ ACTIVE_POOL`. All 46 base families and all 62 M2 affix
 * families are authored as data from Inc 1; the gate decides what actually drops. `ACTIVE_POOL` is a
 * revision-controlled constant (SPEC §14): each bump is listed in CHANGELOG.md.
 *
 * Inc 1 ('inc1', M2_PLAN §2.2): 25 base families (weapons 1, 3, 4, 5, 6; helms 25–28; chests 29–32; gloves 34–36;
 * boots 38, 39; belts 40–42; amulets 43, 44; rings 45, 46) and 51 affix families (1–3, 10–20, 22–31, 39–44,
 * 46–58, 60–63, 65, 67, 68, 69), i.e. everything whose stats already have a consumer in the M1 sim. Shields are
 * pool 'inc2', so the shield-only families 43 and 48 are in the active pool but cannot appear yet.
 */
import type { LootPoolId } from '../../sim/items/types';

/** The pool of the current build's drops. */
export const ACTIVE_POOL: LootPoolId = 'inc1';

/** Order of the pools (inc1 < inc2 < inc3 < inc4). */
export const POOL_ORDER: readonly LootPoolId[] = ['inc1', 'inc2', 'inc3', 'inc4'];

/** 0-based rank of a pool. */
export function poolRank(p: LootPoolId): number {
  return POOL_ORDER.indexOf(p);
}

/** True when content of pool `p` may drop while `active` is the active pool. */
export function inPool(p: LootPoolId, active: LootPoolId = ACTIVE_POOL): boolean {
  return poolRank(p) <= poolRank(active);
}
