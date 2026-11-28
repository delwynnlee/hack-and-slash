/**
 * Ledger construction and run bookkeeping (SPEC §4.2, §4.6). Owner: stream A.
 *
 * `createLedger(seed)` is what the profile (C) stores in a NEW HeroDoc: the anchor times are drawn ONCE here
 * from `new Rng(hash32(seed, 0xA7C4))`: `rareAnchorAtSec ~ U(22, 32) min`, then `legendaryAnchorAtSec ~
 * U(45, 75) min` (whole seconds of playSec). `beginRun` / `nextAttempt` are the pure ledger steps of the hero
 * write that starts a run (run + 1, attempt 0, rolledKeys cleared) and of a death (attempt + 1, SPEC §5.6).
 *
 * Pure-layer import (ARCHITECTURE.md "M2 import rules"): `src/meta` may import THIS file, so C's pure
 * `meta/profile` creates HeroDocs itself. Keep it pure: import only `src/core/**`, `src/content/**` and sim
 * `types.ts` files (never sim/world or anything that does); tests/arch-boundaries.test.ts enforces it.
 */
import { Rng, hash32 } from '../../core/rng';
import { ANCHOR_DRAW_SALT, LEGENDARY_ANCHOR_WINDOW_SEC, RARE_ANCHOR_WINDOW_SEC } from '../../content/loot/rules';
import type { LootLedger } from './types';

/** Anchor time that is never reached (≈ 31 years of play): the W0 stub's value, kept for old test data. */
export const ANCHOR_NEVER_SEC = 1e9;

/** The two anchor times of a hero seed (SPEC §2.7 "Anchor draws"). */
export function drawAnchorTimes(seed: number): { rareAnchorAtSec: number; legendaryAnchorAtSec: number } {
  const rng = new Rng(hash32(seed >>> 0, ANCHOR_DRAW_SALT));
  const rare = Math.round(rng.range(RARE_ANCHOR_WINDOW_SEC[0], RARE_ANCHOR_WINDOW_SEC[1]));
  const legendary = Math.round(rng.range(LEGENDARY_ANCHOR_WINDOW_SEC[0], LEGENDARY_ANCHOR_WINDOW_SEC[1]));
  return { rareAnchorAtSec: rare, legendaryAnchorAtSec: legendary };
}

/** A fresh ledger for a new hero: run 0, attempt 0, anchors drawn from the seed. */
export function createLedger(seed: number): LootLedger {
  const t = drawAnchorTimes(seed);
  return {
    seed: seed >>> 0, run: 0, attempt: 0,
    rollsSinceLegendary: 0, legendaries: 0, mythics: 0, pityForced: 0,
    rareAnchorAtSec: t.rareAnchorAtSec, legendaryAnchorAtSec: t.legendaryAnchorAtSec,
    anchors: { interestingRare: false, firstLegendary: false, essential2h: false },
    anchorFired: { rare: false, legendary: false },
    vigilFirstKills: [], namedFound: [], mythicEligibleSec: 0, rolledKeys: [],
  };
}

/** A deep copy (the runtime never mutates the ledger it was given). */
export function cloneLedger(l: LootLedger): LootLedger {
  return {
    ...l,
    anchors: { ...l.anchors },
    anchorFired: { ...l.anchorFired },
    vigilFirstKills: [...l.vigilFirstKills],
    namedFound: [...l.namedFound],
    rolledKeys: [...l.rolledKeys],
  };
}

/** The ledger of a new run (courtyard run or expedition): run + 1, attempt 0, rolledKeys cleared. */
export function beginRun(l: LootLedger): LootLedger {
  return { ...cloneLedger(l), run: l.run + 1, attempt: 0, rolledKeys: [] };
}

/** The ledger after a death inside the run: attempt + 1 (reseeds world.rng only, never a loot key). */
export function nextAttempt(l: LootLedger): LootLedger {
  return { ...cloneLedger(l), attempt: l.attempt + 1 };
}
