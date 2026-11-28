/**
 * Hero creation and carry (SPEC §5.1). Owner after W0: stream C.
 *
 * `createHero(w, pos, spec)` = `createPlayer(w, pos, 'hollow')` (spawns the entity and hooks the Revenant
 * events, exactly as the lab) + the hero base sheet + `applyLoadout(spec.equipped)` + level growth + the carry.
 * `heroCarry(w, e)` reads what a world swap keeps (SPEC §5.1).
 *
 * W0 STUB: `createHero` is `createPlayer(…, 'hollow')` plus `heroId`, `level`, `xp` and `xpToNext` on
 * PlayerState (no base-sheet change, no item modifiers, no growth, carry ignored), so a stub hero fights
 * exactly like the Hollow lab Revenant. `heroCarry` reads the live values (power cooldowns empty).
 */
import type { Vec2 } from '../../core/math';
import { createPlayer } from '../player/create';
import type { Entity, WorldLike } from '../types';
import type { HeroCarry, HeroSpec } from './types';
import { xpToNext } from './xp';

/** Build and spawn the hero (world.playerId points at it). Do not call world.spawn on it again. */
export function createHero(w: WorldLike, pos: Vec2, spec: HeroSpec): Entity {
  const e = createPlayer(w, pos, 'hollow');
  const st = e.player;
  if (st) {
    st.heroId = spec.heroId;
    st.level = spec.level;
    st.xp = spec.xp;
    st.xpToNext = xpToNext(spec.level);
  }
  return e;
}

/** What the hero carries into the next world (W0 stub: live vitals, no power cooldowns). */
export function heroCarry(w: WorldLike, e: Entity): HeroCarry {
  void w;
  const st = e.player;
  const life = e.health;
  const cd = (i: number): number => st?.slots[i]?.cooldown ?? 0;
  return {
    lifeFrac: life && life.max > 0 ? life.hp / life.max : 1,
    rage: e.resource?.current ?? 0,
    potions: st?.potionCharges ?? 0,
    potionFill: st?.potionFill ?? 0,
    dodgeCharges: st?.dodgeCharges ?? 0,
    dodgeRecharge: st?.dodgeRecharge ?? 0,
    slotCooldowns: [cd(0), cd(1), cd(2)],
    powerCooldowns: {},
  };
}
