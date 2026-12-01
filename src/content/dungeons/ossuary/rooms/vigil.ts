/**
 * The Vigil's rooms on floor 3 (Inc 3, GEN_VERSION 2; SPEC §6.1, §6.3, §6.12; legend in sim/dungeon/template.ts). Owner:
 * stream B. Pure data.
 *
 *  - ANTECHAMBER (role 'antechamber', 1 × 1): the main path's end and floor 3's exit, a regular room with an Ichor Font
 *    and no encounter; door-capable on all four edges (the main path in, the arena door out, the rest walled).
 *  - THE ARENA (role 'boss', 2 × 2): a 28 × 28 template (26 × 26 interior) centred in the 32 × 32 footprint. ONE door
 *    slot (north, the first cell; rotations and mirrors reach the other seven slots), six rim braziers `B` in three
 *    opposite pairs through the centre (the ember lanes run between a pair, SPEC §6.12), three choir alcoves `Q`, the boss
 *    start `K` and, on the wall opposite the door side, the 2 × 2 `S` block of the arena's far gate (open after the defeat
 *    presentation; its use ends the expedition in victory — lead ruling R5). No spawn sockets: the Vigil and its choir
 *    are the director's (sim/dungeon/vigil.ts).
 */
import type { RoomTemplateSrc } from '../../../../sim/dungeon/types';

export const ANTECHAMBER_ROOMS: readonly RoomTemplateSrc[] = [
  {
    id: 'oss.antechamber.ember_vestibule', roles: ['antechamber'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 3, rotate: true, mirror: true,
    tags: ['ritual'],
    rows: [
      '######DD######',
      '#............#',
      '#.B..n..n..B.#',
      '#............#',
      '#....,,,,....#',
      '#...,,,,,,...#',
      'D...,,F,,,...D',
      'D...,,,,,,...D',
      '#...,,,,,,...#',
      '#....,,,,....#',
      '#.u..........#',
      '#.B........B.#',
      '#............#',
      '######DD######',
    ],
  },
];

export const VIGIL_ROOMS: readonly RoomTemplateSrc[] = [
  {
    id: 'oss.vigil.ember_nave', roles: ['boss'], cells: { w: 2, h: 2 }, weight: 1, minFloor: 3, rotate: true, mirror: true,
    tags: ['ritual'],
    rows: [
      '#####DD#####################',
      '#..........................#',
      '#..........................#',
      '#.............Qv...........#',
      '#..........................#',
      '#..........................#',
      '#...B..................B...#',
      '#..........................#',
      '#............,,............#',
      '#..........,,..,,...R....Q.#',
      '#.........,......,.......v.#',
      '#........u........,........#',
      '#........,.......k,........#',
      '#.B.....,..........,.......#',
      '#.......,..........,.....B.#',
      '#........,........,........#',
      '#........,...K....,........#',
      '#.........,......,.u.......#',
      '#.Q........,,..,,..........#',
      '#.v..........,,............#',
      '#.......R..................#',
      '#...B..................B...#',
      '#..........................#',
      '#..........................#',
      '#............SS............#',
      '#............SS............#',
      '#..........n....n..........#',
      '############################',
    ],
  },
];
