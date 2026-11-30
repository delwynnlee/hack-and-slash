/**
 * Room + line-of-sight targeting (SPEC §6.10; M2_PLAN §3.8 B `targeting-room-los`): in an Ossuary map `selectTarget`
 * auto-targets only foes in the hero's room (floor view) and in line of sight; a chamber holds one room, so there the
 * LOS filter alone applies. Maps without dungeon info (the lab, the courtyard) keep the M1 rule (lab-golden pins it).
 */
import { describe, expect, it } from 'vitest';
import { createEnemy } from '../src/sim/enemies/factory';
import { generateFloor } from '../src/sim/dungeon/generate';
import { mapDungeonInfo, roomFootprint } from '../src/sim/dungeon/layout';
import { selectTarget } from '../src/sim/targeting';
import { emptyIntent } from '../src/sim/types';
import type { Entity, Vec2 } from '../src/sim/types';
import { World } from '../src/sim/world';
import { createArenaMap } from '../src/sim/arena';
import { makeChamberWorld } from './helpers/dungeonWorld';

const attacking = (): ReturnType<typeof emptyIntent> => { const i = emptyIntent(); i.attackHeld = true; return i; };
const foe = (w: World, p: Vec2): Entity => createEnemy(w, 'husk', p, {});

describe('selectTarget in Ossuary maps', () => {
  it('chamber: a closer foe behind a wall is skipped for one in sight; without the wall the closer one wins', () => {
    const l = generateFloor(9, 1, 1);
    const { w, hero } = makeChamberWorld({ layout: l, roomId: l.entry });
    const h = hero!;
    h.pos.x = 8.5; h.pos.y = 8.5; h.facing = 0;
    const near = foe(w, { x: 11.5, y: 8.5 });
    const far = foe(w, { x: 8.5, y: 13.0 });
    w.director.phase = 'fighting';
    expect(selectTarget(w, h, attacking(), 8)).toBe(near);
    h.player!.targetId = null;
    const m = w.map;
    for (let y = 6; y <= 10; y++) m.solid[y * m.width + 10] = 1; // a wall between the hero and `near`
    expect(selectTarget(w, h, attacking(), 8)).toBe(far);
    for (let y = 6; y <= 10; y++) m.solid[y * m.width + 10] = m.wallMask![y * m.width + 10];
  });

  it('floor view: a foe in the next room is never auto-targeted, even when it is the closest', () => {
    const l = generateFloor(9, 1, 1);
    const { w, hero } = makeChamberWorld({ layout: l, roomId: l.entry, presentation: 'floor' });
    expect(mapDungeonInfo(w.map)?.presentation).toBe('floor');
    const h = hero!;
    const entry = l.rooms.find((r) => r.id === l.entry)!;
    const door = entry.doors[0];
    const next = roomFootprint(l, door.to);
    // The hero stands in its own lane just inside the shared edge; the other room's foe stands across it.
    const mid = { x: (door.tiles[0].x + door.tiles[1].x) / 2 + 0.5, y: (door.tiles[0].y + door.tiles[1].y) / 2 + 0.5 };
    const out = { n: { x: 0, y: -1 }, s: { x: 0, y: 1 }, e: { x: 1, y: 0 }, w: { x: -1, y: 0 } }[door.edge];
    h.pos.x = mid.x; h.pos.y = mid.y;
    let p = { ...mid };
    while (!(p.x >= next.x0 && p.x < next.x1 && p.y >= next.y0 && p.y < next.y1)) p = { x: p.x + out.x, y: p.y + out.y };
    const other = foe(w, { x: p.x + out.x * 0.5, y: p.y + out.y * 0.5 });
    w.director.phase = 'fighting';
    expect(selectTarget(w, h, attacking(), 12)).toBeNull();
    const mine = foe(w, { x: mid.x - out.x * 4, y: mid.y - out.y * 4 });
    expect(selectTarget(w, h, attacking(), 12)).toBe(mine);
    expect(Math.hypot(other.pos.x - h.pos.x, other.pos.y - h.pos.y)).toBeLessThan(Math.hypot(mine.pos.x - h.pos.x, mine.pos.y - h.pos.y));
  });

  it('the lab (no dungeon info) keeps the M1 rule: a foe behind a wall is still auto-targeted', () => {
    const map = createArenaMap();
    const w = new World(map, 1);
    const h = createEnemy(w, 'husk', { x: 5, y: 5 }, {});
    h.team = 'player';
    const e = foe(w, { x: 8, y: 5 });
    for (let y = 3; y <= 7; y++) map.solid[y * map.width + 6] = 1;
    expect(selectTarget(w, h, attacking(), 8)).toBe(e);
  });
});
