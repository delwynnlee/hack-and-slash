/**
 * Enemy routing around long walls (fix round 2, src/sim/enemies/route.ts): a husk on the far side of
 * a long wall used to slide against it forever (wall-feeler steering sees 3 u ahead), which timed out
 * a sim lab. When a wall tile blocks the straight line, moveToward heads for the farthest visible
 * tile on the shortest tile path.
 */
import { describe, expect, it } from 'vitest';
import { updateActions } from '../src/sim/actions';
import { updateVitals } from '../src/sim/combat';
import { updateAI } from '../src/sim/enemies/ai';
import { createEnemy } from '../src/sim/enemies/factory';
import { routeWaypoint } from '../src/sim/enemies/route';
import { hasLineOfSight, updatePhysics } from '../src/sim/physics';
import { World } from '../src/sim/world';
import { createArenaMap } from '../src/sim/arena';
import { DT, makeWorld, solidRect, spawnPlayer } from './helpers/combatHarness';

function step(w: World): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updateAI(w, DT);
  updateActions(w, DT);
  updatePhysics(w, DT);
  updateVitals(w, DT);
  w.time += DT;
  w.cleanup();
  w.rebuildSpatial();
}

/** 30 × 30 room with a wall from the east edge to x = 8 at y = 14 (an L-shaped pocket like the SE alcove). */
function walled(): World {
  const w = makeWorld(30, 30, 9);
  solidRect(w, 0, 0, 29, 0);
  solidRect(w, 0, 29, 29, 29);
  solidRect(w, 0, 0, 0, 29);
  solidRect(w, 29, 0, 29, 29);
  solidRect(w, 8, 14, 28, 14);
  solidRect(w, 8, 14, 8, 18);
  w.rebuildSpatial();
  return w;
}

describe('enemy routing around walls', () => {
  it('no waypoint when the straight line is clear; a visible waypoint toward the gap when a wall blocks it', () => {
    const w = walled();
    const out = { x: 0, y: 0 };
    expect(routeWaypoint(w, { x: 20.5, y: 5.5 }, { x: 25.5, y: 9.5 }, out)).toBeNull();
    const from = { x: 24.5, y: 11.5 }, goal = { x: 24.5, y: 20.5 };
    expect(hasLineOfSight(w, from, goal)).toBe(false);
    const wp = routeWaypoint(w, from, goal, out);
    expect(wp).not.toBeNull();
    expect(hasLineOfSight(w, from, wp!)).toBe(true);
    // Heads west toward the end of the wall (x < 8), not into it.
    expect(wp!.x).toBeLessThan(from.x - 3);
    expect(wp!.y).toBeLessThan(14);
  });

  it('a husk behind a long wall reaches the player on the other side', () => {
    const w = walled();
    const p = spawnPlayer(w, { pos: { x: 24.5, y: 20.5 }, life: 100000, poise: 100000 });
    const h = createEnemy(w, 'husk', { x: 24.5, y: 11.5 });
    let closest = Infinity;
    for (let i = 0; i < Math.round(25 / DT); i++) {
      step(w);
      closest = Math.min(closest, Math.hypot(h.pos.x - p.pos.x, h.pos.y - p.pos.y));
      if (closest < 2) break;
    }
    expect(closest).toBeLessThan(2);
  });

  it('the arena deadlock from the sim (Ascendant reactive seed 20): a husk north of the SE inner wall with a stale steering commitment still reaches the player', () => {
    // Without routing the husk stayed at (24.45, 16.71) forever, 6.5 u away (the lab timed out).
    const w = new World(createArenaMap(), 3);
    const p = spawnPlayer(w, { pos: { x: 24.4, y: 23.5 }, life: 1e6, poise: 1e6 });
    const h = createEnemy(w, 'husk', { x: 24.4, y: 16.7 });
    // The steering already committed to the west side and used its one flip (physics.steerToward).
    h.data['physics.steerSide'] = -1;
    h.data['physics.steerRef'] = Math.PI / 2;
    h.data['physics.steerFlipped'] = 1;
    let closest = Infinity;
    for (let i = 0; i < Math.round(25 / DT); i++) {
      step(w);
      closest = Math.min(closest, Math.hypot(h.pos.x - p.pos.x, h.pos.y - p.pos.y));
      if (closest < 2) break;
    }
    expect(closest).toBeLessThan(2);
  });

  it('is deterministic: the same world gives the same path', () => {
    const run = (): string => {
      const w = walled();
      spawnPlayer(w, { pos: { x: 24.5, y: 20.5 }, life: 100000, poise: 100000 });
      const h = createEnemy(w, 'husk', { x: 24.5, y: 11.5 });
      const trace: string[] = [];
      for (let i = 0; i < Math.round(6 / DT); i++) { step(w); if (i % 30 === 0) trace.push(`${h.pos.x.toFixed(4)},${h.pos.y.toFixed(4)}`); }
      return trace.join(' ');
    };
    expect(run()).toBe(run());
  });
});
