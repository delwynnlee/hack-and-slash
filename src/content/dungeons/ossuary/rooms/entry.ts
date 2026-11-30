/** Ossuary entry room templates (SPEC §6.3; legend in sim/dungeon/template.ts). Owner: stream B. Pure data. */
import type { RoomTemplateSrc } from '../../../../sim/dungeon/types';

export const ENTRY_ROOMS: readonly RoomTemplateSrc[] = [
  {
    id: 'oss.entry.vestibule', roles: ['entry'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true,
    rows: [
      '##############',
      '#............#',
      '#.....Y......#',
      '#..B......B..#',
      '#............#',
      '#............#',
      '#.....@......#',
      '#.........R..#',
      '#............#',
      '#.u..........#',
      '#..........u.#',
      '#............#',
      '#............#',
      '######DD######',
    ],
  },
  {
    id: 'oss.entry.stair_foot', roles: ['entry'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true,
    rows: [
      '############',
      '#....v.....#',
      '#.B......B.#',
      '#..........#',
      '#..........#',
      '#....@.....#',
      '#.......G..#',
      '#.k........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '#####DD#####',
    ],
  },
];
