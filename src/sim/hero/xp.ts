/**
 * Hero XP (SPEC §5.2, §5.3; GAME_BALANCE §7). Owner: stream C.
 *
 *  - `xpToNext(L) = round10(50 × T(L) × (1 + 0.12 (L − 1)))`, `T(L) = 3.9 + 0.044 L + 0.0212 L²`; 0 at the cap
 *    (Lv 20: XP stops). The single source of the curve is content/classes/revenant.ts (`xpToNextLevel`); the
 *    SPEC §5.2 table (200, 230, 260 … 1 960; cumulative 15 610) is pinned by tests/xp-curve.test.ts.
 *  - `grantXp(w, hero, amount)` adds XP (kept to 3 decimals: kill XP is fractional after the area / gap
 *    factors), levels up as often as the XP allows, and returns the levels gained. Per level gained: the `lvl`
 *    growth is re-applied (+12 life, +2 armour, +1 poise per level above 1), `refreshDerived`, FULL LIFE (no
 *    flask refill), one `levelUp` GameEvent per level; once per grant: FX `level` (final level), SFX
 *    `level_up` and a 'level' banner. At the cap the XP is 0 and stays 0. `xpGained` is emitted for every
 *    accepted grant. A non-hero entity (no `PlayerState.xp`, e.g. the lab Revenant) gains nothing.
 *  - The loot runtime (A) calls it on the same two paths as drops (`killed` listener + step-6a sweep), once per
 *    source key per run (`ledger.rolledKeys`), so XP is never lost or doubled. Draws no RNG.
 */
import { HERO_LEVEL_CAP, xpToNextLevel } from '../../content/classes/revenant';
import type { Entity, WorldLike } from '../types';
import { refreshDerived } from './derive';
import { applyGrowth, clampHeroLevel } from './growth';

export { HERO_LEVEL_CAP };

/** XP needed to go from `level` to level + 1 (0 at the cap). */
export function xpToNext(level: number): number {
  return xpToNextLevel(level);
}

/** XP is kept to 3 decimals so sums of fractional kill XP stay exact across saves. */
const roundXp = (x: number): number => Math.round(x * 1000) / 1000;

/** Clamp a stored XP value for `level` (0 ≤ xp < xpToNext; 0 at the cap). */
export function clampHeroXp(level: number, xp: number): number {
  const need = xpToNext(clampHeroLevel(level));
  if (need <= 0 || !Number.isFinite(xp) || xp <= 0) return 0;
  return Math.min(roundXp(xp), need - 0.001);
}

/** Grant XP to the hero; returns levels gained (see module doc). */
export function grantXp(w: WorldLike, hero: Entity, amount: number): number {
  const st = hero.player;
  const stats = hero.stats;
  if (!st || !stats || st.xp === undefined || !(amount > 0) || !Number.isFinite(amount)) return 0;
  let level = clampHeroLevel(st.level);
  if (level >= HERO_LEVEL_CAP) { st.xp = 0; st.xpToNext = 0; return 0; }
  let xp = roundXp(st.xp + amount);
  w.events.emit('xpGained', { entity: hero, amount });
  let gained = 0;
  while (level < HERO_LEVEL_CAP) {
    const need = xpToNext(level);
    if (xp + 1e-9 < need) break;
    xp = roundXp(xp - need);
    level++;
    gained++;
  }
  if (level >= HERO_LEVEL_CAP) xp = 0;
  st.xp = Math.max(0, xp);
  if (gained === 0) return 0;
  st.level = level;
  st.xpToNext = xpToNext(level);
  applyGrowth(stats, level);
  refreshDerived(hero);
  if (hero.alive && hero.health) hero.health.hp = hero.health.max;
  for (let l = level - gained + 1; l <= level; l++) w.events.emit('levelUp', { entity: hero, level: l });
  const pos = { x: hero.pos.x, y: hero.pos.y };
  w.emitFx({ type: 'level', entityId: hero.id, level });
  w.emitFx({ type: 'sfx', id: 'level_up', pos });
  w.emitFx({ type: 'announce', text: `Level ${level}`, sub: 'Life restored', style: 'level' });
  return gained;
}
