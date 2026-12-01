/**
 * Preview scenes of the Ossuary (render/preview/dungeon.ts; dev tooling). Owner: stream D.
 *
 * `?scene=floor&floor=N&room=<id>` is "the floor view of a whole floor, hero in room <id>". B's placeHero puts an 'entry'
 * arrival on the floor map's playerSpawn (the entry room) unless the room has an entryPoint, so the scene used to frame
 * the entry room under the requested room's title (QA Q17). The hero now stands in the requested room, on a free tile,
 * at build time and after the static scene has stepped.
 */
import { describe, expect, it } from 'vitest';
import { buildDungeon } from '../src/render/preview/dungeon';
import { staticSolid } from '../src/render/map/staticSolid';
import { mapDungeonInfo, roomIdAt } from '../src/sim/dungeon/layout';

describe('preview scene floor view: ?scene=floor&room=<id>', () => {
  it('every room of floors 1–3: the hero stands in the requested room (title and framing agree)', () => {
    let rooms = 0, nonEntry = 0;
    for (const floor of [1, 2, 3]) {
      const ids = mapDungeonInfo(buildDungeon(new URLSearchParams(`floor=${floor}`), 'floor').sim.world.map)!.layout.rooms.map((r) => r.id);
      for (const id of ids) {
        const s = buildDungeon(new URLSearchParams(`floor=${floor}&room=${id}`), 'floor');
        const w = s.sim.world;
        const p = w.player()!;
        const info = mapDungeonInfo(w.map)!;
        expect(s.title).toContain(`room ${id} `);
        const tx = Math.floor(p.pos.x), ty = Math.floor(p.pos.y);
        expect(roomIdAt(w.map, tx, ty), `floor ${floor} room ${id}`).toBe(id);
        expect(staticSolid(w.map)[ty * w.map.width + tx]).toBe(0);
        expect(p.prevPos).toEqual(p.pos);
        for (let i = 0; i < 30; i++) s.sim.step();
        expect(roomIdAt(w.map, Math.floor(p.pos.x), Math.floor(p.pos.y))).toBe(id);
        rooms++;
        if (id !== info.layout.entry) nonEntry++;
      }
    }
    expect(nonEntry).toBeGreaterThan(10);
    expect(rooms).toBe(nonEntry + 3);
  });

  it('no room given: the hero is in the entry room (unchanged)', () => {
    const s = buildDungeon(new URLSearchParams('floor=1'), 'floor');
    const w = s.sim.world;
    const p = w.player()!;
    expect(roomIdAt(w.map, Math.floor(p.pos.x), Math.floor(p.pos.y))).toBe(mapDungeonInfo(w.map)!.layout.entry);
  });
});
