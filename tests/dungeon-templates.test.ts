/**
 * Room template parser + lint skeleton (SPEC §6.3–6.4; M2_PLAN §2.8 B). Inc 1 has no authored Ossuary templates
 * (Inc 2 ships 30): these tests pin the parser, the transforms and every lint rule on hand-written samples. From
 * Inc 2 the same file lints every template in src/content/dungeons/ossuary/rooms/ and runs the coverage check.
 */
import { describe, expect, it } from 'vitest';
import {
  DOOR_EDGES, TILE_FLOOR, TILE_OUTSIDE, TILE_WALL, doorEdges, doorShape, laneTiles, lintTemplate, mirrorRows, parseTemplate,
  rotateRows, templateVariants, transformEdge, transformRows,
} from '../src/sim/dungeon/template';
import type { DoorEdge, Rot } from '../src/sim/dungeon/template';
import type { RoomTemplateSrc } from '../src/sim/dungeon/types';

/** A clean 12 × 12 combat room: doors north and south, four spawn groups, an elite anchor, a trapdoor, braziers. */
const ROWS: readonly string[] = [
  '#####DD#####', // 0
  '#..........#', // 1
  '#.B......B.#', // 2
  '#..........#', // 3
  '#..........#', // 4
  '#a........b#', // 5
  '#....H.....#', // 6
  '#c...E....d#', // 7
  '#....,,....#', // 8
  '#.B......B.#', // 9
  '#..........#', // 10
  '#####DD#####', // 11
];

const SAMPLE: RoomTemplateSrc = {
  id: 'oss.combat.sample_a', roles: ['combat'], cells: { w: 1, h: 1 }, rows: ROWS, weight: 1, minFloor: 1, rotate: true, mirror: true,
};

/** Replace the character at (x, y). */
function put(rows: readonly string[], x: number, y: number, ch: string): string[] {
  return rows.map((r, j) => (j === y ? r.slice(0, x) + ch + r.slice(x + 1) : r));
}
const variant = (over: Partial<RoomTemplateSrc>): RoomTemplateSrc => ({ ...SAMPLE, rotate: false, mirror: false, ...over });

describe('dungeon template parser (SPEC §6.3)', () => {
  it('parses tiles, doors, spawns, marks and props', () => {
    const t = parseTemplate(SAMPLE);
    expect([t.w, t.h]).toEqual([12, 12]);
    expect(t.tiles[0]).toBe(TILE_WALL);
    expect(t.tiles[1 * 12 + 1]).toBe(TILE_FLOOR);
    expect(t.tiles[0 * 12 + 5]).toBe(TILE_FLOOR); // door sockets are floor
    expect(t.floorVariant[8 * 12 + 5]).toBe(5); // ritual slate
    expect(t.floorVariant[1 * 12 + 1]).toBe(1);
    expect(doorEdges(t)).toEqual(['n', 's']);
    expect(t.doors.n).toEqual([{ x: 5, y: 0 }, { x: 6, y: 0 }]);
    expect(t.spawns.map((s) => s.group).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(t.marks.elite).toEqual([{ x: 5, y: 7 }]);
    expect(t.marks.trapdoor).toEqual([{ x: 5, y: 6 }]);
    expect(t.props.filter((p) => p.kind === 'brazier')).toHaveLength(4);
    expect(t.marks.light).toHaveLength(4);
    expect(t.props.every((p) => p.kind !== 'brazier' || (p.solid && p.light))).toBe(true);
  });

  it('outside tiles parse as outside, unknown characters as walls', () => {
    const t = parseTemplate(variant({ rows: ['  ####', ' #..# ', '#....#', '#....#', '##..##', ' #### '].map((r) => r.padEnd(6, ' ')) }));
    expect(t.tiles[0]).toBe(TILE_OUTSIDE);
    expect(t.tiles[2]).toBe(TILE_WALL);
    const u = parseTemplate(variant({ rows: put(ROWS, 3, 3, 'Z') }));
    expect(u.tiles[3 * 12 + 3]).toBe(TILE_WALL);
  });

  it('rotation and mirror are exact: four turns and two mirrors are the identity; dimensions swap', () => {
    const wide = ['#DD###', '#....#', '#.a..#', '######'];
    let r = wide.slice();
    for (let k = 0; k < 4; k++) r = rotateRows(r);
    expect(r).toEqual(wide);
    expect(mirrorRows(mirrorRows(wide))).toEqual(wide);
    const once = rotateRows(wide);
    expect([once[0].length, once.length]).toEqual([4, 6]);
    // Clockwise: the old top row becomes the right column.
    expect(once.map((row) => row[row.length - 1]).join('')).toBe(wide[0]);
    expect(transformRows(wide, 2, false)).toEqual(rotateRows(rotateRows(wide)));
    expect(transformRows(wide, 1, true)).toEqual(rotateRows(mirrorRows(wide)));
  });

  it('door edges follow transformEdge in every orientation; counts are preserved; odd turns swap the cells', () => {
    const base = doorEdges(parseTemplate(SAMPLE));
    const east = variant({ rows: ['####', '#..D', '#..D', '####'], rotate: true, mirror: true, roles: ['entry'] });
    for (const src of [SAMPLE, east]) {
      const edges0 = doorEdges(parseTemplate(src));
      for (const v of templateVariants(src)) {
        const t = parseTemplate(src, v.rot, v.mirror);
        const want = DOOR_EDGES.filter((e) => edges0.some((o) => transformEdge(o, v.rot, v.mirror) === e));
        expect(doorEdges(t), `${src.id} rot ${v.rot} mirror ${v.mirror}`).toEqual(want);
        expect(t.spawns.length).toBe(parseTemplate(src).spawns.length);
        expect(t.props.length).toBe(parseTemplate(src).props.length);
      }
    }
    expect(base).toEqual(['n', 's']);
    const twoByOne = variant({ cells: { w: 2, h: 1 } });
    expect(parseTemplate(twoByOne, 1, false).cells).toEqual({ w: 1, h: 2 });
    expect(parseTemplate(twoByOne, 2, true).cells).toEqual({ w: 2, h: 1 });
  });

  it('templateVariants: 1, 4 or 8 orientations, identity first', () => {
    expect(templateVariants({ rotate: false, mirror: false })).toEqual([{ rot: 0, mirror: false }]);
    expect(templateVariants({ rotate: true, mirror: false })).toHaveLength(4);
    const all = templateVariants({ rotate: true, mirror: true });
    expect(all).toHaveLength(8);
    expect(all[0]).toEqual({ rot: 0, mirror: false });
    expect(new Set(all.map((v) => `${v.rot}${v.mirror}`)).size).toBe(8);
  });

  it('door shape classes (coverage, SPEC §6.4)', () => {
    const cls = (e: DoorEdge[]): string => doorShape(e);
    expect(cls([])).toBe('none');
    expect(cls(['n'])).toBe('deadEnd');
    expect(cls(['n', 's'])).toBe('straight');
    expect(cls(['e', 'w'])).toBe('straight');
    expect(cls(['n', 'e'])).toBe('corner');
    expect(cls(['n', 'e', 's'])).toBe('T');
    expect(cls(['n', 'e', 's', 'w'])).toBe('cross');
    for (const rot of [0, 1, 2, 3] as Rot[]) {
      expect(doorShape(['n', 'e'].map((e) => transformEdge(e as DoorEdge, rot, true)))).toBe('corner');
    }
  });

  it('door lanes are 2 wide and 2 deep inward of each door', () => {
    const t = parseTemplate(SAMPLE);
    const lanes = [...laneTiles(t)].sort((a, b) => a - b);
    expect(lanes).toEqual([1 * 12 + 5, 1 * 12 + 6, 2 * 12 + 5, 2 * 12 + 6, 9 * 12 + 5, 9 * 12 + 6, 10 * 12 + 5, 10 * 12 + 6].sort((a, b) => a - b));
  });
});

describe('dungeon template lint (SPEC §6.4)', () => {
  it('the clean sample passes in all 8 orientations', () => {
    expect(lintTemplate(SAMPLE)).toEqual([]);
  });

  const broken: [string, RoomTemplateSrc, RegExp][] = [
    ['odd dimensions', variant({ rows: ROWS.map((r) => r.slice(0, 11)) }), /not even/],
    ['ragged rows', variant({ rows: ROWS.map((r, i) => (i === 3 ? r.slice(0, 10) : r)) }), /not rectangular/],
    ['an illegal character', variant({ rows: put(ROWS, 3, 3, 'Z') }), /illegal characters "Z"/],
    ['a footprint overflow', variant({ rows: ROWS.map((r) => `${r}######`) }), /exceed the 1 x 1 cell footprint/],
    ['a non-ASCII id', variant({ id: 'oss.combat.café' }), /not ASCII/],
    ['an off-centre door', variant({ rows: put(put(put(ROWS, 6, 0, '#'), 5, 0, '#'), 4, 0, 'D') }), /not one of the two centre tiles/],
    ['a split walkable area', variant({ rows: ROWS.map((r, y) => (y === 4 ? '############' : r)) }), /split into 2 regions/],
    ['outside touching floor', variant({ rows: put(ROWS, 1, 1, ' ') }), /outside tile \(1,1\) touches floor/],
    ['a spawn near a door', variant({ rows: put(ROWS, 5, 2, 'a') }), /spawn a \(5,2\) is closer than 4 u to a door/],
    ['a spawn near a solid prop', variant({ rows: put(ROWS, 2, 4, 'O') }), /closer than 1.8 u to a solid pillar/],
    ['an elite anchor near a door', variant({ rows: put(put(ROWS, 5, 7, '.'), 5, 9, 'E') }), /elite anchor \(5,9\) is closer than 4 tiles/],
    ['a chest in a door lane', variant({ rows: put(ROWS, 6, 10, 'C') }), /chest \(6,10\) is inside a door lane/],
    ['no light', variant({ rows: ROWS.map((r) => r.replace(/B/g, '.')) }), /no light/],
    ['a combat room without a trapdoor', variant({ rows: put(ROWS, 5, 6, '.') }), /needs a trapdoor candidate/],
  ];
  for (const [what, src, re] of broken) {
    it(`reports ${what}`, () => {
      const problems = lintTemplate(src);
      expect(problems.some((p) => re.test(p)), problems.join('\n')).toBe(true);
    });
  }

  it('an entry room needs no trapdoor; a rotated variant reports its orientation', () => {
    expect(lintTemplate(variant({ roles: ['entry'], rows: put(ROWS, 5, 6, '.') }))).toEqual([]);
    const bad = lintTemplate({ ...SAMPLE, rows: put(ROWS, 6, 10, 'C') });
    expect(bad).toHaveLength(8);
    expect(bad.some((p) => p.startsWith('[rot 3, mirror 1]'))).toBe(true);
  });
});
