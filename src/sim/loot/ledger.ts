/**
 * Ledger construction (SPEC §4.2, §4.6). Owner after W0: stream A.
 *
 * `createLedger(seed)` is what the profile (C) stores in a NEW HeroDoc. A's real version draws the anchor
 * times once from `new Rng(hash32(seed, 0xA7C4))`: `rareAnchorAtSec ~ U(22, 32) min`,
 * `legendaryAnchorAtSec ~ U(45, 75) min`.
 *
 * Pure-layer import (ARCHITECTURE.md "M2 import rules"): `src/meta` may import THIS file, so C's pure
 * `meta/profile` creates HeroDocs itself. Keep it pure: import only `src/core/**`, `src/content/**` and sim
 * `types.ts` files (never sim/world or anything that does); tests/arch-boundaries.test.ts enforces it.
 *
 * W0 STUB: a fresh ledger with run 0, attempt 0 and both anchor times at ANCHOR_NEVER_SEC (finite, so it
 * survives JSON; no anchor fires). A replaces the draw before any hero is saved by a shipped build.
 */
import type { LootLedger } from './types';

/** Anchor time that is never reached (≈ 31 years of play); used by the W0 stub only. */
export const ANCHOR_NEVER_SEC = 1e9;

export function createLedger(seed: number): LootLedger {
  return {
    seed: seed >>> 0, run: 0, attempt: 0,
    rollsSinceLegendary: 0, legendaries: 0, mythics: 0, pityForced: 0,
    rareAnchorAtSec: ANCHOR_NEVER_SEC, legendaryAnchorAtSec: ANCHOR_NEVER_SEC,
    anchors: { interestingRare: false, firstLegendary: false, essential2h: false },
    anchorFired: { rare: false, legendary: false },
    vigilFirstKills: [], namedFound: [], mythicEligibleSec: 0, rolledKeys: [],
  };
}
