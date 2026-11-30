/**
 * Ossuary presentation rules that need no GPU (SPEC §6.2, §6.8–6.10, §11.2; Inc 2 rulings R2, R10, R11). Owner: stream D.
 *
 *  - the interactable view pool is keyed by (kind, id, roomId): the two sides of a floor-view door and a chest / door /
 *    font sharing a number never collide;
 *  - the portcullis texture follows the door's edge (axis) and side (full at the back, low on the camera side) and its
 *    state ('locked' = down);
 *  - an unlit room: ambient × 0.7 per channel and its own lamps at half strength; other rooms and maps untouched. In a
 *    chamber the room's ambient is the light map's; in the floor view only the unlit room's footprint is darker (a patch
 *    under the lights), whichever room the hero stands in.
 */
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { OSSUARY_THEME, UNLIT_TAG } from '../src/content/dungeons/ossuary/theme';
import { doorKey, viewKey } from '../src/render/dungeon/InteractableLayer';
import { type AmbientPatch, lightScaleAt, roomAmbient, UNLIT_LIGHT_SCALE, unlitPatches } from '../src/render/dungeon/unlit';
import { Lighting } from '../src/render/lighting/Lighting';
import { Renderer } from '../src/render/Renderer';
import { createArenaMap } from '../src/sim/arena';
import { interactables } from '../src/sim/dungeon/director';
import { mapDungeonInfo, roomFootprint } from '../src/sim/dungeon/layout';
import { floorMap, roomMap } from '../src/sim/dungeon/stamp';
import type { InteractKind } from '../src/sim/types';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { fixtureLayout } from './fixtures/layouts';

describe('interactable identity (R2)', () => {
  it('a floor world lists each door once per side: (kind, id, roomId) keys are all distinct', () => {
    for (const n of [1, 2, 3] as const) {
      const { w } = makeChamberWorld({ layout: fixtureLayout(n), presentation: 'floor', hero: false });
      const list = interactables(w);
      const doors = list.filter((v) => v.kind === 'door');
      expect(doors.length).toBe(2 * fixtureLayout(n).edges.filter((e) => e.kind === 'door').length);
      const keys = new Set(list.map((v) => viewKey(v.kind, v.id, v.roomId)));
      expect(keys.size).toBe(list.length);
      // (kind, id) alone WOULD collide (the guard is not vacuous).
      expect(new Set(list.map((v) => `${v.kind}:${v.id}`)).size).toBeLessThan(list.length);
    }
  });

  it('keys separate kinds, ids and rooms over the whole id range', () => {
    const kinds: InteractKind[] = ['door', 'chest', 'urn', 'trapdoor', 'ladder', 'stairs', 'font', 'tablet', 'gate'];
    const seen = new Set<number>();
    for (const k of kinds) for (let room = -1; room < 40; room++) for (let id = 0; id < 300; id += 7) seen.add(viewKey(k, id, room));
    expect(seen.size).toBe(kinds.length * 41 * Math.ceil(300 / 7));
  });
});

describe('portcullis texture', () => {
  it('axis from the edge, full on the back edges, down when locked', () => {
    expect(doorKey('n', 'open')).toBe('oss.door.x.full.up');
    expect(doorKey('n', 'locked')).toBe('oss.door.x.full.down');
    expect(doorKey('w', 'locked')).toBe('oss.door.y.full.down');
    expect(doorKey('s', 'open')).toBe('oss.door.x.short.up');
    expect(doorKey('e', 'locked')).toBe('oss.door.y.short.down');
  });
});

describe('unlit rooms (R11)', () => {
  it('ambient × 0.7 per channel for a room tagged unlit, unchanged otherwise', () => {
    const a = OSSUARY_THEME.ambient;
    expect(roomAmbient(a, [])).toBe(a);
    expect(roomAmbient(a, ['ritual'])).toBe(a);
    const d = roomAmbient(a, [UNLIT_TAG]);
    expect((d >> 16) & 255).toBe(Math.round(((a >> 16) & 255) * 0.7));
    expect((d >> 8) & 255).toBe(Math.round(((a >> 8) & 255) * 0.7));
    expect(d & 255).toBe(Math.round((a & 255) * 0.7));
  });

  it('the stamp never pre-dims (R11): every room map carries the plain ambient; the renderer dims from the tag', () => {
    const l = fixtureLayout(1);
    const unlit = l.rooms.find((r) => r.tags.includes(UNLIT_TAG))!;
    expect(unlit).toBeDefined();
    expect(roomMap(l, unlit.id).ambientColor).toBe(OSSUARY_THEME.ambient);
  });

  it('an unlit room\'s own lamps burn at half strength, in a chamber and on the floor map; the lab is untouched', () => {
    const l = fixtureLayout(1);
    const unlit = l.rooms.find((r) => r.tags.includes(UNLIT_TAG))!;
    const lit = l.rooms.find((r) => !r.tags.includes(UNLIT_TAG) && r.role === 'combat')!;
    const cm = roomMap(l, unlit.id);
    for (const li of cm.lights) expect(lightScaleAt(cm, li.pos.x, li.pos.y)).toBe(UNLIT_LIGHT_SCALE);
    const lm = roomMap(l, lit.id);
    for (const li of lm.lights) expect(lightScaleAt(lm, li.pos.x, li.pos.y)).toBe(1);
    const fm = floorMap(l);
    const fp = roomFootprint(l, unlit.id);
    expect(lightScaleAt(fm, (fp.x0 + fp.x1) / 2, (fp.y0 + fp.y1) / 2)).toBe(UNLIT_LIGHT_SCALE);
    const fq = roomFootprint(l, lit.id);
    expect(lightScaleAt(fm, (fq.x0 + fq.x1) / 2, (fq.y0 + fq.y1) / 2)).toBe(1);
    const arena = createArenaMap();
    for (const li of arena.lights) expect(lightScaleAt(arena, li.pos.x, li.pos.y)).toBe(1);
  });
});

describe('unlit rooms in the floor view: one room dimmed, not the screen (R11, review D-fix 8)', () => {
  /** A Renderer whose Pixi systems are stubs that record the light-map calls (applyTheme is GPU-free). */
  function themed(w: ReturnType<typeof makeChamberWorld>['w']): { ambient: number[]; patches: (readonly AmbientPatch[] | null)[] } {
    const rec = { ambient: [] as number[], patches: [] as (readonly AmbientPatch[] | null)[] };
    const r = new Renderer({} as HTMLElement, DEFAULT_SETTINGS);
    const ri = r as unknown as { sys: unknown; applyTheme(w: unknown): void };
    ri.sys = {
      app: { renderer: { background: { color: 0 } } },
      lighting: { setAmbient: (c: number) => rec.ambient.push(c), setAmbientPatches: (p: readonly AmbientPatch[] | null) => rec.patches.push(p) },
      interactables: { markerOf: null },
    };
    ri.applyTheme(w);
    return rec;
  }

  it('unlitPatches: the footprint rhombus of every unlit room with its dimmed ambient; nothing for chambers or the lab', () => {
    const l = fixtureLayout(1);
    const fm = floorMap(l);
    const unlit = l.rooms.filter((r) => r.tags.includes(UNLIT_TAG));
    const patches = unlitPatches(fm);
    expect(patches.length).toBe(unlit.length);
    const info = mapDungeonInfo(fm)!;
    unlit.forEach((room, i) => {
      const r = info.rooms.find((q) => q.roomId === room.id)!;
      const iso = (x: number, y: number): number[] => [(x - y) * 32, (x + y) * 16];
      expect(patches[i].pts).toEqual([...iso(r.x, r.y), ...iso(r.x + r.w, r.y), ...iso(r.x + r.w, r.y + r.h), ...iso(r.x, r.y + r.h)]);
      expect(patches[i].color).toBe(roomAmbient(OSSUARY_THEME.ambient, [UNLIT_TAG]));
    });
    expect(unlitPatches(roomMap(l, unlit[0].id))).toEqual([]);
    expect(unlitPatches(createArenaMap())).toEqual([]);
  });

  it('floor view: the light map keeps the lit ambient while the hero stands in the unlit room; the unlit room is a patch', () => {
    const l = fixtureLayout(1);
    const unlit = l.rooms.find((r) => r.tags.includes(UNLIT_TAG))!;
    const { w } = makeChamberWorld({ layout: l, presentation: 'floor', roomId: unlit.id });
    const rec = themed(w);
    expect(rec.ambient).toEqual([OSSUARY_THEME.ambient]);
    expect(rec.patches).toEqual([unlitPatches(w.map)]);
    expect(rec.patches[0]!.length).toBeGreaterThan(0);
  });

  it('chamber: the unlit room dims the whole light map (it is all that is on screen), no patches', () => {
    const l = fixtureLayout(1);
    const unlit = l.rooms.find((r) => r.tags.includes(UNLIT_TAG))!;
    const rec = themed(makeChamberWorld({ layout: l, roomId: unlit.id }).w);
    expect(rec.ambient).toEqual([roomAmbient(OSSUARY_THEME.ambient, [UNLIT_TAG])]);
    expect(rec.patches).toEqual([[]]);
  });

  it('Lighting paints the patches under the lights (normal blend, first child of the light root)', () => {
    const li = new Lighting(Texture.WHITE);
    expect(li.ambientPatches).toBe(0);
    li.setAmbientPatches(unlitPatches(floorMap(fixtureLayout(1))));
    expect(li.ambientPatches).toBeGreaterThan(0);
    expect(li.patchGfx.visible).toBe(true);
    expect(li.patchGfx.parent?.getChildIndex(li.patchGfx)).toBe(0);
    li.setAmbientPatches(null);
    expect(li.ambientPatches).toBe(0);
    expect(li.patchGfx.visible).toBe(false);
  });
});
