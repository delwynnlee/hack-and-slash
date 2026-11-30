/**
 * Floor bake key and the static wall view (SPEC §6.10; M2_PLAN §3.8 `render-mapkey`). Owner: stream D.
 *
 * Doors toggle `map.solid`; every render read of walls goes through `staticSolid` (wallMask ?? solid). So a rebake
 * during a sealed fight (e.g. after a WebGL context loss) bakes the same floor key, the same outer / rock plan, the same
 * wall blocks (doors stay doors, never walls) and the same camera bounds as before the seal; and no file in src/render
 * other than staticSolid.ts reads a MapData's `.solid` directly.
 */
import { describe, expect, it } from 'vitest';
import { floorBakeKey } from '../src/render/map/bakeKey';
import { mapBounds } from '../src/render/map/bounds';
import { planOuterZone } from '../src/render/map/outerPlan';
import { planWalls } from '../src/render/map/walls';
import { MAP_OVERHANG } from '../src/render/constants';
import { createArenaMap } from '../src/sim/arena';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { listTs } from './helpers/imports';
import { fs, path, REPO_ROOT } from './helpers/node';

describe('floor bake cache key', () => {
  it('is identical for two freshly built copies of the same map (no re-bake between runs)', () => {
    const a = createArenaMap();
    const b = createArenaMap();
    expect(a).not.toBe(b);
    expect(floorBakeKey(a, 1.5)).toBe(floorBakeKey(b, 1.5));
  });

  it('changes with resolution, floor, walls and floor-marking props', () => {
    const base = createArenaMap();
    const k = floorBakeKey(base, 1.5);
    expect(floorBakeKey(base, 1)).not.toBe(k);

    const floor = createArenaMap();
    floor.floor[floor.width * 5 + 5] = floor.floor[floor.width * 5 + 5] === 1 ? 2 : 1;
    expect(floorBakeKey(floor, 1.5)).not.toBe(k);

    const solid = createArenaMap();
    solid.solid[solid.width * 6 + 6] ^= 1;
    expect(floorBakeKey(solid, 1.5)).not.toBe(k);

    const props = createArenaMap();
    props.props[0] = { ...props.props[0], pos: { x: props.props[0].pos.x + 0.5, y: props.props[0].pos.y } };
    expect(floorBakeKey(props, 1.5)).not.toBe(k);
  });

  it('an Ossuary map keys on its wallMask: a change to it re-keys, a change to solid alone does not', () => {
    const { w } = makeChamberWorld({ hero: false });
    const m = w.map;
    const k = floorBakeKey(m, 1.5);
    const i = m.width * 5 + 5;
    m.solid[i] ^= 1;
    expect(floorBakeKey(m, 1.5)).toBe(k);
    (m.wallMask as Uint8Array)[i] ^= 1;
    expect(floorBakeKey(m, 1.5)).not.toBe(k);
  });
});

describe('a sealed fight changes nothing the renderer bakes (staticSolid)', () => {
  // The fixture floor's entry room has doors; seal them the way the director does (map.solid only).
  const layoutRooms = makeChamberWorld({ hero: false }).layout.rooms.filter((r) => r.doors.length >= 2);

  it('same bake key, outer plan, wall blocks and camera bounds with every door open and sealed', () => {
    expect(layoutRooms.length).toBeGreaterThan(3);
    for (const r of layoutRooms) {
      const open = makeChamberWorld({ hero: false, roomId: r.id }).w.map;
      const sealed = makeChamberWorld({ hero: false, roomId: r.id, sealed: true }).w.map;
      const o = mapDungeonInfo(sealed)!.origin;
      const doorIdx = r.doors.flatMap((d) => d.tiles.map((t) => (t.y - o.y) * sealed.width + (t.x - o.x)));
      // Precondition: the seal really is in `solid` (physics) and not in the wall mask.
      for (const i of doorIdx) { expect(sealed.solid[i]).toBe(1); expect(open.solid[i]).toBe(0); expect(sealed.wallMask![i]).toBe(0); }

      expect(floorBakeKey(sealed, 1.5)).toBe(floorBakeKey(open, 1.5));
      expect(JSON.stringify(planOuterZone(sealed))).toBe(JSON.stringify(planOuterZone(open)));
      expect(mapBounds(sealed, MAP_OVERHANG)).toEqual(mapBounds(open, MAP_OVERHANG));
      const ws = planWalls(sealed), wo = planWalls(open);
      expect(ws).toEqual(wo);
      // Doors stay doors: no wall block on a door tile.
      const wallIdx = new Set(ws.map((t) => t.y * sealed.width + t.x));
      for (const i of doorIdx) expect(wallIdx.has(i)).toBe(false);
    }
  });

  it('without the staticSolid read the seal WOULD change the bake (the guard is not vacuous)', () => {
    const r = layoutRooms[0];
    const sealed = makeChamberWorld({ hero: false, roomId: r.id, sealed: true }).w.map;
    const open = makeChamberWorld({ hero: false, roomId: r.id }).w.map;
    const asLive = { ...sealed, wallMask: undefined };
    expect(floorBakeKey(asLive, 1.5)).not.toBe(floorBakeKey(open, 1.5));
    expect(planWalls(asLive).length).not.toBe(planWalls(open).length);
  });
});

describe('no direct MapData.solid read in src/render outside staticSolid.ts', () => {
  const root = path.join(REPO_ROOT, 'src', 'render');
  const files = listTs(root);

  it('finds the render sources', () => expect(files.length).toBeGreaterThan(50));

  it('every `.solid[`, `.solid.<member>` and `= x.solid` alias is in staticSolid.ts', () => {
    // Entity `.solid` (a boolean, e.g. `e.solid = true` in render/preview) is an assignment, never indexed or aliased.
    const bad: string[] = [];
    for (const f of files) {
      const rel = path.relative(root, f).replace(/\\/g, '/');
      if (rel === 'map/staticSolid.ts') continue;
      fs.readFileSync(f, 'utf8').split('\n').forEach((line: string, i: number) => {
        if (/\.solid\s*\[|\.solid\s*\.\s*\w|=\s*[\w.]+\.solid\s*[;,)]|\{\s*[^}]*\bsolid\b[^}]*\}\s*=\s*\w*map\b/i.test(line)) bad.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
