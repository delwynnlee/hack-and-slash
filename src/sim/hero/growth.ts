/**
 * Level growth (SPEC §5.3). Owner: stream C. Pure on a stat sheet: per level above 1, +12 maxLife, +2 armour and
 * +1 maxPoise as flat modifiers with source `lvl` (content/classes/revenant.ts LEVEL_GROWTH). Re-applying replaces
 * the previous growth (removeBySource first), so it is idempotent for a level.
 */
import { HERO_LEVEL_CAP, LEVEL_GROWTH, LEVEL_SOURCE } from '../../content/classes/revenant';
import type { StatId, StatSheet } from '../types';

export { LEVEL_SOURCE };

/** Clamp a stored level to 1..HERO_LEVEL_CAP (whole levels). */
export function clampHeroLevel(level: number): number {
  if (!Number.isFinite(level)) return 1;
  return Math.max(1, Math.min(HERO_LEVEL_CAP, Math.floor(level)));
}

/** Replace the `lvl` growth modifiers of `stats` with those of `level`. */
export function applyGrowth(stats: StatSheet, level: number): void {
  stats.removeBySource(LEVEL_SOURCE);
  const above = clampHeroLevel(level) - 1;
  if (above <= 0) return;
  for (const stat of Object.keys(LEVEL_GROWTH) as StatId[]) {
    const per = LEVEL_GROWTH[stat] ?? 0;
    if (per !== 0) stats.addModifier({ stat, kind: 'flat', value: per * above, source: LEVEL_SOURCE });
  }
}
