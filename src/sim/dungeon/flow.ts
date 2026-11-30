/**
 * Expedition flow helpers shared by F's ExpeditionSession and B's `dungeon.sim` runner (tests/balance), so the floor
 * time the sim asserts models the shipped flow (SPEC §1.4, §2.7, §6.8, §6.9). Owner: stream B. Pure. FINAL at the
 * Inc 2 W0 delta (the seed rule is SPEC §2.7; the exit mapping is SPEC §6.8 / §6.9).
 *
 * Building the next RoomStart from the RunDoc is C's `roomStartOf` (meta/expedition.ts): one builder.
 */
import { hash32 } from '../../core/rng';
import type { DungeonExit } from '../types';
import type { DungeonLayout, RoomArrival } from './types';

/**
 * The world.rng seed of a chamber (or floor) world (SPEC §2.7): hash32(runSeed, descent, floor, roomId, visit,
 * ledger.attempt). A floor-view world uses its starting room id. `attempt` (the death counter) seeds only world.rng.
 */
export function chamberSeed(layout: Pick<DungeonLayout, 'runSeed' | 'descent' | 'floor'>, roomId: number, visit: number, attempt: number): number {
  return hash32(layout.runSeed, layout.descent, layout.floor, roomId, visit, attempt);
}

/** Where an exit leads. */
export type ExitTarget =
  | { kind: 'room'; roomId: number; fromDoor: number | null; arrival: RoomArrival }
  | { kind: 'floorDone' }
  | { kind: 'runEnd'; result: 'cleared' | 'victory' };

/**
 * Map the director's exit to the next world (SPEC §6.8, §6.9): a door → room `to` entered through that door (edge id);
 * the trapdoor → the reliquary ('trapdoor' arrival); the ladder → the host room ('ladder' arrival, beside the trapdoor);
 * the stairs → the floor is done (summary, then Descend / Rest); runEnd → the expedition ends ('cleared' = floor 3's
 * sealed Vigil gate in Inc 2).
 */
export function exitTarget(exit: DungeonExit): ExitTarget {
  switch (exit.kind) {
    case 'door': return { kind: 'room', roomId: exit.to, fromDoor: exit.doorId, arrival: 'door' };
    case 'trapdoor': return { kind: 'room', roomId: exit.to, fromDoor: null, arrival: 'trapdoor' };
    case 'ladder': return { kind: 'room', roomId: exit.to, fromDoor: null, arrival: 'ladder' };
    case 'stairs': return { kind: 'floorDone' };
    case 'runEnd': return { kind: 'runEnd', result: exit.result };
  }
}
