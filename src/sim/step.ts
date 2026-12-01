import type { InputIntent } from './types';
import type { World } from './world';
import { updatePlayer } from './player';
import { updateAI } from './enemies/ai';
import { updateActions } from './actions';
import { updateProjectiles } from './projectiles';
import { updatePhysics } from './physics';
import { updateStatuses } from './status';
import { updateFields } from './fields';
import { updateVitals } from './combat';
import { updateDirector } from './arena';
import { updateLoot } from './loot/runtime';
import { updateDungeon } from './dungeon/director';

export const SIM_DT = 1 / 60;

/**
 * Advance the simulation by exactly one fixed step. Order matters and is part of the contract (SPEC §2.8):
 *  0. copy prev                                          4. projectiles
 *  1. player controller (intent → actions/abilities)     5. physics (movement, knockback, collision, separation)
 *  2. enemy AI (decisions → actions/velocity)            6. statuses (DoT ticks) and vitals (regen, decay, flashes)
 *  3. actions (timers, markers → combat)
 *  6 also runs the ground fields (M2 Inc 3 W0, sim/fields.ts: ember lanes, rifts, motes) right after the statuses —
 *     a no-op for worlds without fields (the lab)
 *  6a. loot (M2): the dead-source sweep (every registered source that is dead and not yet rolled), then
 *      pickup, gather, magnet, landing — a no-op for worlds without installLoot (the lab)
 *  7. lab director (waves, victory/defeat) — a no-op outside the lab
 *  7a. room director (M2): encounters, interactables, exits; sets enemiesAlive / enemiesRemainingInWave —
 *      a no-op for worlds that are not in dungeon mode (the lab)
 *  8. bookkeeping (time, cleanup, spatial hash). Cleanup never removes a registered loot source before 6a
 *     has swept it (registered corpses stay in the loot registry until rolled, independent of the 6 s fade).
 */
export function stepWorld(world: World, intent: InputIntent, dt: number = SIM_DT): void {
  for (const e of world.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; e.prevZ = e.z; }
  updatePlayer(world, intent, dt);
  updateAI(world, dt);
  updateActions(world, dt);
  updateProjectiles(world, dt);
  updatePhysics(world, dt);
  updateStatuses(world, dt);
  updateFields(world, dt);
  updateVitals(world, dt);
  updateLoot(world, intent);
  updateDirector(world, dt);
  updateDungeon(world, dt);
  world.time += dt;
  world.cleanup();
  world.rebuildSpatial();
}
