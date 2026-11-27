import type { InputIntent } from './types';
import type { World } from './world';
import { updatePlayer } from './player';
import { updateAI } from './enemies/ai';
import { updateActions } from './actions';
import { updateProjectiles } from './projectiles';
import { updatePhysics } from './physics';
import { updateStatuses } from './status';
import { updateVitals } from './combat';
import { updateDirector } from './arena';

export const SIM_DT = 1 / 60;

/**
 * Advance the simulation by exactly one fixed step. Order matters and is part of the contract:
 *  1. player controller (intent → actions/abilities)   4. projectiles
 *  2. enemy AI (decisions → actions/velocity)            5. physics (movement, knockback, collision, separation)
 *  3. actions (timers, markers → combat)                 6. statuses (DoT ticks) and vitals (regen, decay, flashes)
 *  7. director (waves, victory/defeat)                   8. bookkeeping (time, spatial hash, cleanup)
 */
export function stepWorld(world: World, intent: InputIntent, dt: number = SIM_DT): void {
  for (const e of world.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; e.prevZ = e.z; }
  updatePlayer(world, intent, dt);
  updateAI(world, dt);
  updateActions(world, dt);
  updateProjectiles(world, dt);
  updatePhysics(world, dt);
  updateStatuses(world, dt);
  updateVitals(world, dt);
  updateDirector(world, dt);
  world.time += dt;
  world.cleanup();
  world.rebuildSpatial();
}
