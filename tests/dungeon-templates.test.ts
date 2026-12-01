/**
 * Room template parser + lint skeleton (SPEC §6.3–6.4; M2_PLAN §2.8 B). Inc 1 has no authored Ossuary templates
 * (Inc 2 ships 30): these tests pin the parser, the transforms and every lint rule on hand-written samples. From
 * Inc 2 the same file lints every template in src/content/dungeons/ossuary/rooms/ and runs the coverage check.
 */
import { describe, expect, it } from 'vitest';
import { OSSUARY_ROOMS, ossuaryRoom } from '../src/content/dungeons/ossuary/rooms';
import {
  DOOR_EDGES, TILE_FLOOR, TILE_OUTSIDE, TILE_WALL, doorEdges, doorShape, edgeSetsOf, eligibleOrientations, laneTiles, lintOssuaryTemplate,
  lintRoleMarks, lintTemplate, mirrorRows, parseTemplate, parsedVariant, rotateRows, templateVariants, transformEdge, transformRows,
} from '../src/sim/dungeon/template';
import type { DoorEdge, DoorShape, Rot } from '../src/sim/dungeon/template';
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

// ───────────────────────────── Inc 2: the 30 Ossuary templates (SPEC §6.3, §6.4) ─────────────────────────────

describe('the Ossuary template registry (Inc 2, SPEC §6.3)', () => {
  it('ships 32 templates: entry 2, combat 1 x 1 x 9, combat 2 x 1 x 3, elite 3, treasure 3, transit 3, font 1, exit 2 + gate 1, secret 3; Inc 3 antechamber 1 + arena 1', () => {
    expect(OSSUARY_ROOMS).toHaveLength(32);
    const count = (role: string, w = 0): number => OSSUARY_ROOMS.filter((t) => t.roles.includes(role as never) && (w === 0 || t.cells.w === w)).length;
    expect([count('entry'), count('combat', 1), count('combat', 2), count('elite'), count('treasure'), count('transit'), count('font'), count('secret')])
      .toEqual([2, 9, 3, 3, 3, 3, 1, 3]);
    const exits = OSSUARY_ROOMS.filter((t) => t.roles.includes('exit'));
    expect(exits.filter((t) => !t.gate)).toHaveLength(2);
    expect(exits.filter((t) => t.gate)).toEqual([expect.objectContaining({ minFloor: 3 })]);
    // Inc 3 (GEN_VERSION 2, SPEC §6.3): the antechamber and the 2 x 2 arena, floor 3 only.
    expect(OSSUARY_ROOMS.filter((t) => t.roles.includes('antechamber'))).toEqual([expect.objectContaining({ minFloor: 3, cells: { w: 1, h: 1 } })]);
    expect(OSSUARY_ROOMS.filter((t) => t.roles.includes('boss'))).toEqual([expect.objectContaining({ minFloor: 3, cells: { w: 2, h: 2 } })]);
    expect(new Set(OSSUARY_ROOMS.map((t) => t.id)).size).toBe(32);
    for (const t of OSSUARY_ROOMS) expect(t.id).toMatch(/^oss\.[a-z]+\.[a-z0-9_]+$/);
    expect(ossuaryRoom('oss.combat.crypt_a')).toBe(OSSUARY_ROOMS.find((t) => t.id === 'oss.combat.crypt_a'));
    expect(ossuaryRoom('oss.fixture.combat')).toBeUndefined();
  });

  it('1 x 1 sizes 12, 14 or 16 tiles (interiors 10, 12, 14); 2 x 1 templates 30 x 14; the 2 x 2 arena 28 x 28 (interior 26 x 26, SPEC §6.12)', () => {
    for (const t of OSSUARY_ROOMS) {
      const w = t.rows[0].length, h = t.rows.length;
      if (t.cells.w === 1) { expect([12, 14, 16], t.id).toContain(w); expect(h, t.id).toBe(w); }
      else if (t.cells.h === 2) expect([w, h], t.id).toEqual([28, 28]);
      else expect([w, h], t.id).toEqual([30, 14]);
    }
  });

  it('the arena (Inc 3): one door slot per orientation (8 orientations reach all 8 slots); K, three Q, the far gate; six braziers in opposite pairs', () => {
    const arena = OSSUARY_ROOMS.find((t) => t.roles.includes('boss'))!;
    const slots = new Set<string>();
    for (const v of templateVariants(arena)) {
      const p = parsedVariant(arena, v.rot, v.mirror);
      expect(p.slots).toHaveLength(1);
      slots.add(`${p.slots[0].edge}${p.slots[0].k}`);
      expect([p.marks.bossStart.length, p.marks.choir.length, p.marks.stairs.length]).toEqual([1, 3, 4]);
      expect(p.props.filter((x) => x.kind === 'brazier')).toHaveLength(6);
    }
    expect([...slots].sort()).toEqual(['e0', 'e1', 'n0', 'n1', 's0', 's1', 'w0', 'w1']);
    // The role rules catch a broken arena.
    const base = parseTemplate(arena);
    expect(lintRoleMarks({ ...base, marks: { ...base.marks, choir: base.marks.choir.slice(1) } })).toContain('a boss template needs three Q');
    const oneBrazier = base.props.findIndex((p) => p.kind === 'brazier');
    expect(lintRoleMarks({ ...base, props: base.props.filter((_, i) => i !== oneBrazier) })).toContain('a boss template needs six braziers (B)');
    expect(lintRoleMarks(base)).toEqual([]);
  });

  for (const t of OSSUARY_ROOMS) {
    it(`${t.id}: SPEC §6.4 lint and the Ossuary role rules in every orientation`, () => {
      expect(lintOssuaryTemplate(t)).toEqual([]);
    });
  }

  it('2 x 1 templates: six door slots per orientation, two per long edge (one per cell)', () => {
    for (const t of OSSUARY_ROOMS.filter((x) => x.cells.w === 2 && x.cells.h === 1)) {
      for (const v of templateVariants(t)) {
        const p = parsedVariant(t, v.rot, v.mirror);
        expect(p.slots, `${t.id} ${v.rot}${v.mirror}`).toHaveLength(6);
        const long = p.cells.w === 2 ? ['n', 's'] : ['e', 'w'];
        for (const e of long) expect(p.slots.filter((s) => s.edge === e).map((s) => s.k)).toEqual([0, 1]);
      }
    }
  });

  it('coverage: every role x door-shape class the generator can request has >= 2 eligible (template, orientation) choices', () => {
    const request: Record<string, DoorShape[]> = {
      entry: ['deadEnd'], exit: ['deadEnd'], treasure: ['deadEnd'],
      combat: ['deadEnd', 'straight', 'corner', 'T', 'cross'], elite: ['deadEnd', 'straight', 'corner', 'T', 'cross'],
      transit: ['deadEnd', 'straight', 'corner', 'T', 'cross'], font: ['straight', 'corner', 'T', 'cross'],
    };
    for (const [role, shapes] of Object.entries(request)) {
      for (const floor of [1, 2, 3]) {
        const pool = OSSUARY_ROOMS.filter((t) => t.roles.includes(role as never) && t.cells.w === 1 && t.minFloor <= floor
          && (role !== 'exit' || !!t.gate === (floor === 3)));
        for (const shape of shapes) {
          for (const set of edgeSetsOf(shape)) {
            const n = pool.reduce((k, t) => k + eligibleOrientations(t, set).length, 0);
            expect(n, `${role} floor ${floor} ${set.join('')}`).toBeGreaterThanOrEqual(2);
          }
        }
      }
    }
  });

  it('coverage (Inc 3): the floor-3 antechamber (two doors: straight or corner) has >= 2 eligible choices', () => {
    const pool = OSSUARY_ROOMS.filter((t) => t.roles.includes('antechamber') && t.minFloor <= 3);
    for (const shape of ['straight', 'corner'] as const) {
      for (const set of edgeSetsOf(shape)) expect(pool.reduce((k, t) => k + eligibleOrientations(t, set).length, 0), set.join('')).toBeGreaterThanOrEqual(2);
    }
    expect(lintRoleMarks(parseTemplate({ ...SAMPLE, roles: ['antechamber'], rotate: false, mirror: false }))).toContain('an antechamber template needs exactly one F');
  });

  it('lintRoleMarks reports a missing socket per role', () => {
    const one = (over: Partial<RoomTemplateSrc>): string[] => lintRoleMarks(parseTemplate({ ...SAMPLE, rotate: false, mirror: false, ...over }));
    expect(one({ roles: ['entry'] })).toContain('an entry template needs exactly one @');
    expect(one({ roles: ['treasure'] }).join('\n')).toMatch(/exactly one C/);
    expect(one({ roles: ['font'] })).toContain('a font template needs exactly one F');
    // The sample has doors on n and s only: a multi-door template must be door-capable on every slot.
    expect(one({ roles: ['elite'] })).toEqual(['a multi-door template must be door-capable on every slot (2 of 4)']);
    expect(one({ roles: ['exit'] }).join('\n')).toMatch(/2 x 2 block of S/);
    expect(one({ roles: ['secret'] }).join('\n')).toMatch(/no doors/);
    expect(one({ roles: ['combat'], rows: ROWS.map((r, y) => (y === 5 || y === 6 ? `D${r.slice(1, 11)}D` : r)) })).toEqual([]);
  });
});
