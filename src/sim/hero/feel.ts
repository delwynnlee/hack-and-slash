/**
 * Weapon feel lookup (SPEC §3.2 WeaponFeel table; consumed by Grave Cleave from Inc 2, stream A).
 * Owner: stream C (A requests changes).
 *
 * The feel of the weapon a hero swings comes from its base (`BaseDef.weapon.feel`), read through the equipped
 * map the hero publishes (`e.data['hero.equipped']`, set by `applyLoadout`). Every entity without one — the lab
 * Revenant, enemies, a hero whose weapon base is unknown to this build — reads the M1 greatsword (the reference
 * row: reach 2.3, half-angle 75°, stagger × 1, sweep, no extra hit-stop, move × 0.25), so the lab is unchanged.
 * Nothing consumes it in Inc 1.
 */
import { baseDef } from '../items/catalog';
import type { WeaponFeel } from '../items/types';
import { heroEquipped } from '../loot/hero';
import type { Entity } from '../types';

/** Family 1 Greatsword = the M1 Grave Cleave numbers (abilities/revenant/tuning.ts). */
export const GREATSWORD_FEEL: Readonly<WeaponFeel> = Object.freeze({ reach: 2.3, arcDeg: 75, staggerMult: 1, swing: 'sweep', hitstopMs: 0, moveMult: 0.25 });

/** The feel of the weapon `e` swings (the greatsword without a published hero weapon). */
export function weaponFeelOf(e: Entity): WeaponFeel {
  const w = heroEquipped(e)?.weapon;
  const feel = w ? baseDef(w.baseId)?.weapon?.feel : undefined;
  return feel ?? GREATSWORD_FEEL;
}
