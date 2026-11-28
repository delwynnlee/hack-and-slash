/**
 * Weapon feel lookup (SPEC §3.2 WeaponFeel table; consumed by Grave Cleave from Inc 2, stream A).
 * Owner after W0: stream C (A requests changes).
 *
 * W0 STUB: always the M1 greatsword (the reference row: reach 2.3, half-angle 75°, stagger × 1, sweep, no
 * extra hit-stop, move × 0.25), so the lab — whose hero has no item — reads the M1 numbers unchanged.
 */
import type { Entity } from '../types';
import type { WeaponFeel } from '../items/types';

/** Family 1 Greatsword = the M1 Grave Cleave numbers (abilities/revenant/tuning.ts). */
export const GREATSWORD_FEEL: Readonly<WeaponFeel> = Object.freeze({ reach: 2.3, arcDeg: 75, staggerMult: 1, swing: 'sweep', hitstopMs: 0, moveMult: 0.25 });

/** The feel of the weapon `e` swings (W0 stub: the greatsword for every entity). */
export function weaponFeelOf(e: Entity): WeaponFeel {
  void e;
  return GREATSWORD_FEEL;
}
