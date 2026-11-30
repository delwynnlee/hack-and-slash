/** Ossuary font room templates (SPEC §6.3; legend in sim/dungeon/template.ts). Owner: stream B. Pure data. */
import type { RoomTemplateSrc } from '../../../../sim/dungeon/types';

export const FONT_ROOMS: readonly RoomTemplateSrc[] = [
  {
    id: 'oss.font.ichor_font', roles: ['font'], cells: { w: 1, h: 1 }, weight: 1, minFloor: 1, rotate: true, mirror: true, tags: ['ritual'],
    rows: [
      '######DD######',
      '#............#',
      '#.B........B.#',
      '#............#',
      '#...,,,,,,...#',
      '#...,,,,,,...#',
      'D...,,F,,,...D',
      'D...,,,,,,...D',
      '#...,,,,,,...#',
      '#...,,,,,v...#',
      '#............#',
      '#.B........B.#',
      '#............#',
      '######DD######',
    ],
  },
];
