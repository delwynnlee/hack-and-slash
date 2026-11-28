/**
 * Hero XP (SPEC §5.2, GAME_BALANCE §7). Owner after W0: stream C.
 *
 *  - `xpToNext(L) = round10(50 × T(L) × (1 + 0.12 (L − 1)))`, `T(L) = 3.9 + 0.044 L + 0.0212 L²`; 0 at the cap
 *    (Lv 20: XP stops). This one is final (pure data; the SPEC §5.2 table: 200, 230, 260 … 1 960).
 *  - `grantXp(w, hero, amount)` adds XP, levels up (full life, `level` FX, `xpGained` / `levelUp` events,
 *    growth + refreshDerived) and returns the levels gained. The loot runtime (A) calls it on the same two
 *    paths as drops (`killed` listener + step-6a sweep), once per source key per run.
 *
 * W0 STUB: `grantXp` changes nothing and returns 0.
 */
import type { Entity, WorldLike } from '../types';

export const HERO_LEVEL_CAP = 20;

/** XP needed to go from `level` to level + 1 (0 at the cap). */
export function xpToNext(level: number): number {
  const L = Math.max(1, Math.floor(level));
  if (L >= HERO_LEVEL_CAP) return 0;
  const t = 3.9 + 0.044 * L + 0.0212 * L * L;
  return Math.round((50 * t * (1 + 0.12 * (L - 1))) / 10) * 10;
}

/** Grant XP to the hero; returns levels gained (W0 stub: 0, nothing changes). */
export function grantXp(w: WorldLike, hero: Entity, amount: number): number {
  void w; void hero; void amount;
  return 0;
}
