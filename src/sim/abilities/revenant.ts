/**
 * Revenant ability catalogue: Grave Cleave (primary), Ruinous Leap, Reaping Gale and Earthsplitter.
 * Implementations live in ./revenant/*.ts; tuning numbers in ./revenant/tuning.ts.
 *
 * Abilities are activated by the player controller (src/sim/player), which checks cooldown, cost and
 * action-cancel windows, builds the AbilityContext, spends the cost and starts the cooldown.
 */
import type { AbilityDef, Entity, WorldLike } from '../types';
import { EARTHSPLITTER_DEF, updateFissures } from './revenant/earthsplitter';
import { GRAVE_CLEAVE_DEF } from './revenant/graveCleave';
import { REAPING_GALE_DEF } from './revenant/reapingGale';
import { RUINOUS_LEAP_DEF } from './revenant/ruinousLeap';

export { ABILITY_IDS, EARTHSPLITTER, GRAVE_CLEAVE, REAPING_GALE, RUINOUS_LEAP } from './revenant/tuning';
export { CLEAVE_STEP_SPECS, cleaveAcceptsQueue, cleaveHitPending, cleaveStepOf, cleaveStepTags, isCleaveAction } from './revenant/graveCleave';
export { GALE_SPEC, galeTickInterval, isGaleChanneling } from './revenant/reapingGale';
export { EARTHSPLITTER_SPEC, activeFissureCount } from './revenant/earthsplitter';
export { LEAP_SPEC, leapHeight } from './revenant/ruinousLeap';
export { areaScale, rollWeapon } from './revenant/shared';

export const REVENANT_ABILITIES: Record<string, AbilityDef> = {
  [GRAVE_CLEAVE_DEF.id]: GRAVE_CLEAVE_DEF,
  [RUINOUS_LEAP_DEF.id]: RUINOUS_LEAP_DEF,
  [REAPING_GALE_DEF.id]: REAPING_GALE_DEF,
  [EARTHSPLITTER_DEF.id]: EARTHSPLITTER_DEF,
};

/** Default loadout for the combat laboratory: [primary, slot1, slot2, slot3]. */
export const REVENANT_DEFAULT_LOADOUT: string[] = ['grave_cleave', 'ruinous_leap', 'reaping_gale', 'earthsplitter'];

/** Advance Revenant world effects that outlive their action (Earthsplitter fissures). */
export function updateRevenantEffects(w: WorldLike, caster: Entity): void {
  updateFissures(w, caster);
}
