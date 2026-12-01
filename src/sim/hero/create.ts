/**
 * Hero creation and carry (SPEC §5.1, §3.5). Owner: stream C.
 *
 * `createHero(w, pos, spec)` = `createPlayer(w, pos, 'hollow')` (spawns the entity and hooks the Revenant
 * events exactly as the lab does; the Hollow tier package is empty) + the hero base sheet (weaponMin /
 * weaponMax 0: the weapon ITEM supplies them) + `applyLoadout(spec.equipped, level)` (item modifiers, `lvl`
 * growth, refreshDerived, the published equipped map) + the hero fields (heroId, level, xp, xpToNext) + FULL
 * vitals (life, poise, flasks = potionMax, dodge charges, Rage 0) + the carry when one is given.
 * `PlayerState.powerTier` stays 'hollow'. All four abilities are slotted from Lv 1 (SPEC §5.4): the M1
 * default loadout. A fresh Lv 1 hero with the starter Rusted Greatsword equals the Hollow lab Revenant
 * (tests/hero-parity.test.ts).
 *
 * `heroCarry(w, e)` reads what a world swap keeps (SPEC §5.1): vitals, Rage, flasks and flask fill, dodge
 * charges and recharge, slot cooldowns, power cooldowns (Inc 3 W0 seam: `exportHeroPowerCooldowns(w, e)`,
 * sim/items/powers/clock.ts — the hero's PowerClock export at `w.time`, or the carried map `e.data['hero.powerCooldowns']`
 * unchanged when no clock was made in this world). Dropped at a swap: statuses, barrier, riposte window.
 * `applyCarry` is its inverse (clamped to the new world's maxima).
 */
import type { Vec2 } from '../../core/math';
import { createPlayer } from '../player/create';
import { syncWrath } from '../player/rage';
import { HERO_POWER_COOLDOWNS_KEY, exportHeroPowerCooldowns } from '../items/powers/clock';
import type { Entity, WorldLike } from '../types';
import { clampHeroLevel } from './growth';
import { applyLoadout } from './loadout';
import type { HeroCarry, HeroSpec } from './types';
import { clampHeroXp, xpToNext } from './xp';

/**
 * `Entity.data` key of the carried power cooldowns (key → remaining seconds at world start). Inc 3 W0: declared in
 * sim/items/powers/clock.ts (the clock imports it; one source) and re-exported here unchanged.
 */
export { HERO_POWER_COOLDOWNS_KEY };

const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo);

/** Build and spawn the hero (world.playerId points at it). Do not call world.spawn on it again. */
export function createHero(w: WorldLike, pos: Vec2, spec: HeroSpec): Entity {
  const e = createPlayer(w, pos, 'hollow');
  const st = e.player;
  const stats = e.stats;
  if (!st || !stats) return e;
  const level = clampHeroLevel(spec.level);
  st.heroId = spec.heroId;
  st.xp = 0;
  applyLoadout(e, spec.equipped, level);
  st.xp = clampHeroXp(level, spec.xp);
  st.xpToNext = xpToNext(level);
  // Full vitals (a new run), then the carry of the previous world when there is one.
  if (e.health) e.health.hp = e.health.max;
  if (e.poise) e.poise.current = e.poise.max;
  if (e.resource) e.resource.current = 0;
  st.potionCharges = st.potionMax;
  st.potionFill = 0;
  st.dodgeCharges = st.dodgeMax;
  st.dodgeRecharge = 0;
  if (spec.carry) applyCarry(e, spec.carry);
  syncWrath(e);
  return e;
}

/** Apply a carry to a freshly built hero (values clamped to this world's maxima). */
export function applyCarry(e: Entity, c: HeroCarry): void {
  const st = e.player;
  if (!st) return;
  if (e.health) e.health.hp = Math.max(1, e.health.max * clamp(c.lifeFrac, 0, 1));
  if (e.resource) e.resource.current = clamp(c.rage, 0, e.resource.max);
  st.potionCharges = Math.floor(clamp(c.potions, 0, st.potionMax));
  st.potionFill = clamp(c.potionFill, 0, 1);
  st.dodgeCharges = Math.floor(clamp(c.dodgeCharges, 0, st.dodgeMax));
  st.dodgeRecharge = clamp(c.dodgeRecharge, 0, 1e6);
  for (let i = 0; i < 3; i++) {
    const s = st.slots[i];
    if (s) s.cooldown = clamp(c.slotCooldowns[i] ?? 0, 0, s.cooldownMax);
  }
  const pc: Record<string, number> = {};
  for (const [k, v] of Object.entries(c.powerCooldowns ?? {})) if (Number.isFinite(v) && v > 0) pc[k] = v;
  e.data[HERO_POWER_COOLDOWNS_KEY] = pc;
  syncWrath(e);
}

/** What the hero carries into the next world (see module doc). */
export function heroCarry(w: WorldLike, e: Entity): HeroCarry {
  const st = e.player;
  const life = e.health;
  const cd = (i: number): number => st?.slots[i]?.cooldown ?? 0;
  const powers = exportHeroPowerCooldowns(w, e);
  return {
    lifeFrac: life && life.max > 0 ? Math.max(0, Math.min(1, life.hp / life.max)) : 1,
    rage: e.resource?.current ?? 0,
    potions: st?.potionCharges ?? 0,
    potionFill: st?.potionFill ?? 0,
    dodgeCharges: st?.dodgeCharges ?? 0,
    dodgeRecharge: st?.dodgeRecharge ?? 0,
    slotCooldowns: [cd(0), cd(1), cd(2)],
    powerCooldowns: powers,
  };
}
