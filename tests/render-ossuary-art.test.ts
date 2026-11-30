/**
 * Ossuary presentation rules that need no GPU (SPEC §6.2, §6.8–6.10, §11.2; Inc 2 rulings R2, R10, R11). Owner: stream D.
 *
 *  - the interactable view pool is keyed by (kind, id, roomId): the two sides of a floor-view door and a chest / door /
 *    font sharing a number never collide;
 *  - the portcullis texture follows the door's edge (axis) and side (full at the back, low on the camera side) and its
 *    state ('locked' = down);
 *  - an unlit room: ambient × 0.7 per channel and its own lamps at half strength; other rooms and maps untouched.
 */
import { describe, expect, it } from 'vitest';
import { OSSUARY_THEME, UNLIT_TAG } from '../src/content/dungeons/ossuary/theme';
import { doorKey, viewKey } from '../src/render/dungeon/InteractableLayer';
import { lightScaleAt, roomAmbient, UNLIT_LIGHT_SCALE } from '../src/render/dungeon/unlit';
import { createArenaMap } from '../src/sim/arena';
import { interactables } from '../src/sim/dungeon/director';
import { roomFootprint } from '../src/sim/dungeon/layout';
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
