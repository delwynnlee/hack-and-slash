/**
 * The Ossuary room template registry (SPEC §6.3). Owner: stream B. Pure data.
 *
 * Inc 2 ships 30 templates (GEN_VERSION 1): entry 2, combat 1 × 1 × 9, combat 2 × 1 × 3, elite 3, treasure 3, transit 3,
 * font 1, exit 2 (stairs) + 1 (the sealed Vigil gate, floor 3 until Inc 3), secret reliquary 3; Inc 3 adds the antechamber 1
 * and the Vigil's arena 1 (GEN_VERSION 2, 32 templates). Every template is linted
 * in all of its orientations by tests/dungeon-templates.test.ts (SPEC §6.4 plus the Ossuary role rules of
 * `lintRoleMarks`), and the coverage check proves every role × door-shape class the generator can request has ≥ 2
 * eligible (template, orientation) choices. 1 × 1 rooms that may hold more than one door are door-capable on all four
 * edges (unused sockets are walled by the stamp) and 2 × 1 rooms on all six cell-edge slots (template.ts `DoorSlot`).
 *
 * Template rows, roles, cells, weights, orientations and minFloor feed the layout `contentHash` (SPEC §6.6): editing a
 * template changes `contentHash`, and a saved floor of another hash takes the "shifted" fallback (SPEC §8.5). Ids are
 * frozen in tests/fixtures/content-ids.json at the Inc 2 integration (tests/helpers/contentScan.ts picks them up).
 *
 * The rows were laid out with a scratch builder (spawns ≥ 4 u from every door socket, ≥ 1.8 u from solid props) and
 * are kept as literal ASCII so a diff shows the room.
 */
import type { RoomTemplateSrc } from '../../../../sim/dungeon/types';
import { COMBAT_ROOMS } from './combat';
import { COMBAT_2X1_ROOMS } from './combatWide';
import { ELITE_ROOMS } from './elite';
import { ENTRY_ROOMS } from './entry';
import { EXIT_ROOMS } from './exit';
import { FONT_ROOMS } from './font';
import { SECRET_ROOMS } from './secret';
import { TRANSIT_ROOMS } from './transit';
import { TREASURE_ROOMS } from './treasure';
import { ANTECHAMBER_ROOMS, VIGIL_ROOMS } from './vigil';

export const OSSUARY_ROOMS: readonly RoomTemplateSrc[] = [
  ...ENTRY_ROOMS, ...COMBAT_ROOMS, ...COMBAT_2X1_ROOMS, ...ELITE_ROOMS, ...TREASURE_ROOMS, ...TRANSIT_ROOMS, ...FONT_ROOMS,
  ...EXIT_ROOMS, ...SECRET_ROOMS,
  // Inc 3 (GEN_VERSION 2): floor 3's antechamber and the Vigil's arena (rooms/vigil.ts). `oss.exit.vigil_gate` (the Inc 2
  // sealed-gate exit) stays registered for its frozen id but no GEN_VERSION 2 floor uses it: floor 3 ends at the antechamber.
  ...ANTECHAMBER_ROOMS, ...VIGIL_ROOMS,
];

/** A registry template by id (undefined for the authored fallback floors' placeholder ids 'oss.fixture.*'). */
export function ossuaryRoom(id: string): RoomTemplateSrc | undefined {
  return BY_ID.get(id);
}

const BY_ID = new Map(OSSUARY_ROOMS.map((t) => [t.id, t] as const));
