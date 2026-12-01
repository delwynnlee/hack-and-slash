/**
 * Ossuary secret room templates (SPEC §6.3; legend in sim/dungeon/template.ts). Owner: stream B. Pure data.
 * Inc 3 (SPEC §6.9, PLAN §4.9 cut item 5 — done): spawn sockets `a`, `b`, `c` for the 3-husk "ossuary keepers" pack of
 * floors 2–3 (content/dungeons/ossuary/encounters.ts OSSUARY_KEEPERS), each ≥ 4 u from the arrival `A`.
 */
import type { RoomTemplateSrc } from '../../../../sim/dungeon/types';

export const SECRET_ROOMS: readonly RoomTemplateSrc[] = [
  {
    id: 'oss.secret.reliquary_a', roles: ['secret'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true,
    rows: [
      '############',
      '#..........#',
      '#.B.,,,,.B.#',
      '#...,C,,...#',
      '#...,,,,...#',
      '#b........a#',
      '#..........#',
      '#....A.....#',
      '#.......T..#',
      '#.L........#',
      '#.........c#',
      '############',
    ],
  },
  {
    id: 'oss.secret.reliquary_b', roles: ['secret'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true,
    rows: [
      '##############',
      '#b..........a#',
      '#............#',
      '#..B......B..#',
      '#.....C......#',
      '#............#',
      '#.X........X.#',
      '#............#',
      '#.....A......#',
      '#............#',
      '#..L......T..#',
      '#............#',
      '#...........c#',
      '##############',
    ],
  },
  {
    id: 'oss.secret.hidden_shrine', roles: ['secret'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true,
    rows: [
      '  ########  ',
      ' #........# ',
      '#b...C....a#',
      '#..v....v..#',
      '#....Y.....#',
      '#..........#',
      '#....A.....#',
      '#..........#',
      '#..T....L..#',
      '#.........c#',
      ' #........# ',
      '  ########  ',
    ],
  },
];
