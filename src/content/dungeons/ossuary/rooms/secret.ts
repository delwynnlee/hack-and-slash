/** Ossuary secret room templates (SPEC §6.3; legend in sim/dungeon/template.ts). Owner: stream B. Pure data. */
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
      '#..........#',
      '#..........#',
      '#....A.....#',
      '#.......T..#',
      '#.L........#',
      '#..........#',
      '############',
    ],
  },
  {
    id: 'oss.secret.reliquary_b', roles: ['secret'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true,
    rows: [
      '##############',
      '#............#',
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
      '#............#',
      '##############',
    ],
  },
  {
    id: 'oss.secret.hidden_shrine', roles: ['secret'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true,
    rows: [
      '  ########  ',
      ' #........# ',
      '#....C.....#',
      '#..v....v..#',
      '#....Y.....#',
      '#..........#',
      '#....A.....#',
      '#..........#',
      '#..T....L..#',
      '#..........#',
      ' #........# ',
      '  ########  ',
    ],
  },
];
