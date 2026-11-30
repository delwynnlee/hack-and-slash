/**
 * The Ossuary room template registry (SPEC §6.3). Owner: stream B.
 *
 * Inc 2 W0 (lead): the import path is fixed now so D's room preview scenes, the template lint / coverage tests and the
 * generator all read ONE list; it is empty until B authors the 30 templates (entry 2, combat 1 × 1 × 9, combat 2 × 1 × 3,
 * elite 3, treasure 3, transit 3, font 1, exit 2 + the sealed Vigil gate, secret reliquary 3). B may split the
 * templates into `rooms/<role>.ts` files and concatenate them here. Template ids are frozen in
 * tests/fixtures/content-ids.json at the Inc 2 integration (tests/helpers/contentScan.ts picks them up), so choose the
 * final ids before then.
 */
import type { RoomTemplateSrc } from '../../../../sim/dungeon/types';

export const OSSUARY_ROOMS: readonly RoomTemplateSrc[] = [];
