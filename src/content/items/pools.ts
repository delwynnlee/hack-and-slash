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

/**
 * The pool of the current build's drops. Inc 3 W0 (lead): stays 'inc2'. Flipping it to 'inc3' would make the 14
 * Legendaries and the Mythic drop while their powers are still the W0 no-op stubs (a placeholder presented as finished,
 * AGENTS.md), and it is the build-wide pool, so it could not be hidden per device. Named drops are instead gated per WORLD
 * (`LootContext.pool` from `worldLootPool`, below, keyed on the `named` flag); the lead flips ACTIVE_POOL to 'inc3' at the
 * Inc 3 integration, when every power is implemented and `named` goes 'on'. The harness, the χ² tests and the fixtures
 * pass `pool: 'inc3'` explicitly; `?forceDrop=legendary|mythic` and Device tests → "Try a reveal" pick from the whole
 * named catalogue (debugForce), whatever the pool.
 */
export const ACTIVE_POOL: LootPoolId = 'inc2';

/** Inc 3 W0: the first pool that holds named items (all 14 Legendaries and the Mythic are pool 'inc3'). */
export const NAMED_POOL: LootPoolId = 'inc3';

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

/**
 * Inc 3 W0 (lead; FINAL): the pool of one world's drops (`LootContext.pool`). With named items enabled (the `named` flag
 * is on, or preview and opted in) it is `active`; otherwise it is capped just below NAMED_POOL ('inc2'), so no named item
 * can drop there whatever ACTIVE_POOL says. (Inc 4 revisits the cap if 'inc4' content must drop without named items.)
 */
export function worldLootPool(namedEnabled: boolean, active: LootPoolId = ACTIVE_POOL): LootPoolId {
  if (namedEnabled) return active;
  const cap = poolRank(NAMED_POOL) - 1;
  return poolRank(active) <= cap ? active : POOL_ORDER[cap];
}
