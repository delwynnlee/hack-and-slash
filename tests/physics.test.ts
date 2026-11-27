import { describe, expect, it } from 'vitest';
import { startAction } from '../src/sim/actions';
import { killEntity } from '../src/sim/combat';
import { WALL_CONTACT_KEY, applyKnockback, circleBlocked, hasLineOfSight, steerToward, sweepTo, updatePhysics } from '../src/sim/physics';
import { applyStatus } from '../src/sim/status';
import type { Entity } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, actionSpec, makeWorld, runFor, solidRect, solidTiles, spawnFighter, spawnPlayer, stepCore } from './helpers/combatHarness';

describe('locomotion', () => {
  it('moves by vel × dt', () => {
    const w = makeWorld();
    const e = spawnFighter(w, { pos: { x: 4, y: 8 } });
    e.vel.x = 3;
    runFor(w, 1);
    expect(e.pos.x).toBeCloseTo(7, 6);
    expect(e.pos.y).toBeCloseTo(8, 9);
  });

  it('scales by action moveMult and status slows', () => {
    const w = makeWorld();
    const e = spawnFighter(w, { pos: { x: 4, y: 8 } });
    e.vel.x = 4;
    startAction(w, e, actionSpec({ duration: 10, moveMult: 0.25 }));
    runFor(w, 1);
    expect(e.pos.x).toBeCloseTo(5, 6);
    applyStatus(w, e, null, 'chill', 10, 0);
    runFor(w, 1);
    expect(e.pos.x).toBeCloseTo(5 + 0.7, 6);
  });

  it('does not move while staggered, stunned or dead', () => {
    const w = makeWorld();
    const a = spawnFighter(w, { pos: { x: 3, y: 3 } });
    const b = spawnFighter(w, { pos: { x: 3, y: 6 } });
    const c = spawnFighter(w, { pos: { x: 3, y: 9 } });
    for (const e of [a, b, c]) e.vel.x = 5;
    a.poise!.staggeredUntil = 10;
    applyStatus(w, b, null, 'stun', 10, 0);
    killEntity(w, c, null, null);
    c.push.x = 0; c.push.y = 0;
    runFor(w, 0.5);
    expect(a.pos.x).toBe(3);
    expect(b.pos.x).toBe(3);
    expect(c.pos.x).toBe(3);
  });

  it('push decays at 10/s and dead bodies slide with push only', () => {
    const w = makeWorld(30, 30);
    const e = spawnFighter(w, { pos: { x: 5, y: 15 } });
    killEntity(w, e, null, null);
    e.push.x = 10; e.push.y = 0;
    e.vel.x = 5;
    runFor(w, 2);
    // ∫ 10·e^(−10t) dt = 1 unit (discrete Euler at 60 Hz ≈ 1.09)
    expect(e.pos.x - 5).toBeGreaterThan(0.95);
    expect(e.pos.x - 5).toBeLessThan(1.15);
    expect(e.push.x).toBe(0);
  });

  it('projectiles and props are not moved by physics', () => {
    const w = makeWorld();
    const p = spawnFighter(w, { kind: 'projectile', pos: { x: 5, y: 5 } });
    p.vel.x = 10;
    updatePhysics(w, DT);
    expect(p.pos.x).toBe(5);
  });
});

describe('applyKnockback', () => {
  it('adds impulse / mass along dir', () => {
    const w = makeWorld();
    const e = spawnFighter(w, { mass: 2 });
    applyKnockback(e, { x: 0, y: 3 }, 8);
    expect(e.push.x).toBeCloseTo(0, 9);
    expect(e.push.y).toBeCloseTo(4, 9);
  });

  it('is ignored during superArmor, for zero dirs and for immovable masses', () => {
    const w = makeWorld();
    const e = spawnFighter(w);
    startAction(w, e, actionSpec({ superArmor: true }));
    applyKnockback(e, { x: 1, y: 0 }, 10);
    expect(e.push.x).toBe(0);
    const f = spawnFighter(w);
    applyKnockback(f, { x: 0, y: 0 }, 10);
    expect(f.push.x).toBe(0);
    const g = spawnFighter(w, { mass: Infinity });
    applyKnockback(g, { x: 1, y: 0 }, 10);
    expect(g.push.x).toBe(0);
  });
});

describe('wall collision', () => {
  it('never tunnels through a one-tile wall at 30 u/s', () => {
    const w = makeWorld(20, 20);
    solidRect(w, 10, 0, 10, 19);
    const e = spawnFighter(w, { pos: { x: 6, y: 10 }, radius: 0.35 });
    e.vel.x = 30;
    for (let i = 0; i < 60; i++) {
      stepCore(w);
      expect(e.pos.x).toBeLessThanOrEqual(10 - 0.35 + 1e-6);
    }
    expect(e.pos.x).toBeCloseTo(10 - 0.35, 3);
    expect(e.data[WALL_CONTACT_KEY]).toBeDefined();
  });

  it('knockback at 40 u/s into a wall does not tunnel and slides along it', () => {
    const w = makeWorld(20, 20);
    solidRect(w, 0, 12, 19, 12);
    const e = spawnFighter(w, { pos: { x: 8, y: 10 }, radius: 0.4 });
    e.push.x = 10; e.push.y = 40;
    for (let i = 0; i < 30; i++) {
      stepCore(w);
      expect(e.pos.y).toBeLessThanOrEqual(12 - 0.4 + 1e-6);
    }
    expect(e.pos.x).toBeGreaterThan(8.5);
  });

  it('a diagonal run into a corner stays out of both walls', () => {
    const w = makeWorld(20, 20);
    solidRect(w, 12, 0, 12, 19);
    solidRect(w, 0, 12, 19, 12);
    const e = spawnFighter(w, { pos: { x: 8, y: 8 }, radius: 0.4 });
    e.vel.x = 20; e.vel.y = 20;
    runFor(w, 1);
    expect(e.pos.x).toBeCloseTo(11.6, 3);
    expect(e.pos.y).toBeCloseTo(11.6, 3);
  });

  it('collides with solid props but not decorative ones', () => {
    const w = makeWorld(20, 20);
    w.map.props.push({ id: 1, kind: 'pillar', pos: { x: 10, y: 10 }, radius: 0.8, solid: true, variant: 0, rot: 0 });
    w.map.props.push({ id: 2, kind: 'candles', pos: { x: 10, y: 14 }, radius: 0.5, solid: false, variant: 0, rot: 0 });
    const a = spawnFighter(w, { pos: { x: 6, y: 10 }, radius: 0.4 });
    const b = spawnFighter(w, { pos: { x: 6, y: 14 }, radius: 0.4 });
    a.vel.x = 25; b.vel.x = 5;
    runFor(w, 0.5);
    expect(a.pos.x).toBeLessThanOrEqual(10 - 1.2 + 1e-6);
    expect(b.pos.x).toBeCloseTo(8.5, 3);
  });

  it('stays inside map bounds (out of bounds counts as wall)', () => {
    const w = makeWorld(10, 10);
    const e = spawnFighter(w, { pos: { x: 1, y: 5 }, radius: 0.4 });
    e.vel.x = -30;
    runFor(w, 0.5);
    expect(e.pos.x).toBeCloseTo(0.4, 3);
  });

  it('pops entities spawned inside a wall out to open space', () => {
    const w = makeWorld(20, 20);
    solidTiles(w, [[10, 10]]);
    const e = spawnFighter(w, { pos: { x: 10.2, y: 10.5 }, radius: 0.4 });
    stepCore(w);
    e.vel.x = 0.0001;
    stepCore(w);
    expect(circleBlocked(w, e.pos.x, e.pos.y, 0.39)).toBe(false);
  });
});

describe('entity separation', () => {
  it('pushes overlapping solid bodies apart weighted by inverse mass', () => {
    const w = makeWorld();
    const light = spawnFighter(w, { pos: { x: 8, y: 8 }, radius: 0.5, mass: 1 });
    const heavy = spawnFighter(w, { pos: { x: 8.6, y: 8 }, radius: 0.5, mass: 3 });
    updatePhysics(w, DT);
    expect(heavy.pos.x - light.pos.x).toBeCloseTo(1, 6);
    expect(8 - light.pos.x).toBeCloseTo(0.3, 6);
    expect(heavy.pos.x - 8.6).toBeCloseTo(0.1, 6);
  });

  it('separates exactly coincident bodies deterministically', () => {
    const w = makeWorld();
    const a = spawnFighter(w, { pos: { x: 8, y: 8 } });
    const b = spawnFighter(w, { pos: { x: 8, y: 8 } });
    updatePhysics(w, DT);
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)).toBeCloseTo(0.8, 6);
  });

  it('ignores non-solid and dead bodies; dodging bodies pass through', () => {
    const w = makeWorld();
    const a = spawnFighter(w, { pos: { x: 8, y: 8 } });
    const ghost = spawnFighter(w, { pos: { x: 8.2, y: 8 }, solid: false });
    const corpse = spawnFighter(w, { pos: { x: 7.8, y: 8 } });
    killEntity(w, corpse, null, null);
    corpse.push.x = 0;
    updatePhysics(w, DT);
    expect(a.pos.x).toBe(8);
    expect(ghost.pos.x).toBe(8.2);

    const p = spawnPlayer(w, { pos: { x: 3, y: 4 } });
    const husk = spawnFighter(w, { pos: { x: 4.5, y: 4 } });
    startAction(w, p, actionSpec({ id: 'dodge', anim: 'dodge', duration: 0.36, moveMult: 1, iframes: [0, 0.75] }));
    p.vel.x = 4.2 / 0.36;
    for (let i = 0; i < 21; i++) stepCore(w);
    expect(p.pos.x).toBeGreaterThan(husk.pos.x);
  });
});

describe('line of sight', () => {
  it('is clear in open space and blocked by walls', () => {
    const w = makeWorld(20, 20);
    expect(hasLineOfSight(w, { x: 2.5, y: 2.5 }, { x: 17.5, y: 14.2 })).toBe(true);
    solidTiles(w, [[10, 8]]);
    expect(hasLineOfSight(w, { x: 2.5, y: 8.5 }, { x: 17.5, y: 8.5 })).toBe(false);
    expect(hasLineOfSight(w, { x: 2.5, y: 9.5 }, { x: 17.5, y: 9.5 })).toBe(true);
  });

  it('does not leak diagonally between two corner-touching walls', () => {
    const w = makeWorld(20, 20);
    solidTiles(w, [[5, 6], [6, 5]]);
    // Exactly through the pinch point (6, 6) shared by the two solid tiles: blocked.
    expect(hasLineOfSight(w, { x: 5.5, y: 5.5 }, { x: 6.5, y: 6.5 })).toBe(false);
    expect(hasLineOfSight(w, { x: 4.5, y: 4.5 }, { x: 7.5, y: 7.5 })).toBe(false);
    // Along the diagonal wall itself: blocked.
    expect(hasLineOfSight(w, { x: 4.5, y: 7.5 }, { x: 7.5, y: 4.5 })).toBe(false);
    // Exact corner crossings in open space are fine.
    expect(hasLineOfSight(w, { x: 1.5, y: 1.5 }, { x: 4.5, y: 4.5 })).toBe(true);
  });

  it('endpoints inside walls are not visible', () => {
    const w = makeWorld(20, 20);
    solidTiles(w, [[10, 10]]);
    expect(hasLineOfSight(w, { x: 2, y: 2 }, { x: 10.5, y: 10.5 })).toBe(false);
  });
});

describe('sweepTo', () => {
  it('returns the destination when the way is clear', () => {
    const w = makeWorld(20, 20);
    expect(sweepTo(w, { x: 3, y: 3 }, { x: 10, y: 7 }, 0.4)).toEqual({ x: 10, y: 7 });
  });

  it('stops before a wall keeping radius clearance', () => {
    const w = makeWorld(20, 20);
    solidRect(w, 12, 0, 12, 19);
    const p = sweepTo(w, { x: 5, y: 10 }, { x: 18, y: 10 }, 0.4);
    expect(p.x).toBeCloseTo(11.6, 2);
    expect(p.x).toBeLessThanOrEqual(11.6);
    expect(circleBlocked(w, p.x, p.y, 0.4)).toBe(false);
  });

  it('stops before solid props', () => {
    const w = makeWorld(20, 20);
    w.map.props.push({ id: 1, kind: 'pillar', pos: { x: 10, y: 10 }, radius: 1, solid: true, variant: 0, rot: 0 });
    const p = sweepTo(w, { x: 4, y: 10 }, { x: 16, y: 10 }, 0.5);
    expect(p.x).toBeCloseTo(8.5, 2);
  });
});

function chase(w: World, e: Entity, goal: { x: number; y: number }, speed: number, seconds: number): number {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const d = steerToward(w, e, goal);
    e.vel.x = d.x * speed;
    e.vel.y = d.y * speed;
    stepCore(w);
    if (Math.hypot(goal.x - e.pos.x, goal.y - e.pos.y) < 0.2) return i * DT;
  }
  return Infinity;
}

describe('steerToward', () => {
  it('heads straight for the goal in open space', () => {
    const w = makeWorld(20, 20);
    const e = spawnFighter(w, { pos: { x: 3, y: 3 } });
    const d = steerToward(w, e, { x: 6, y: 7 });
    expect(d.x).toBeCloseTo(0.6, 9);
    expect(d.y).toBeCloseTo(0.8, 9);
    expect(steerToward(w, e, { x: 3, y: 3 })).toEqual({ x: 0, y: 0 });
  });

  it('gets around a 2×2 tile pillar directly in the way', () => {
    const w = makeWorld(24, 24);
    solidRect(w, 11, 11, 12, 12);
    const e = spawnFighter(w, { pos: { x: 5, y: 12 }, radius: 0.4 });
    const t = chase(w, e, { x: 19, y: 12 }, 3, 15);
    expect(t).toBeLessThan(8);
  });

  it('gets around a round prop pillar', () => {
    const w = makeWorld(24, 24);
    w.map.props.push({ id: 1, kind: 'pillar', pos: { x: 12, y: 12 }, radius: 1.1, solid: true, variant: 0, rot: 0 });
    const e = spawnFighter(w, { pos: { x: 5, y: 12.05 }, radius: 0.45 });
    const t = chase(w, e, { x: 19, y: 12 }, 3, 15);
    expect(t).toBeLessThan(8);
  });

  it('slides along a wall segment and around its end', () => {
    const w = makeWorld(24, 24);
    solidRect(w, 6, 12, 14, 12);
    const e = spawnFighter(w, { pos: { x: 10.5, y: 6 }, radius: 0.4 });
    const t = chase(w, e, { x: 10.5, y: 18 }, 3, 20);
    expect(t).toBeLessThan(12);
  });

  it('flips side once when the committed detour runs into a corner pocket', () => {
    const w = makeWorld(24, 24);
    solidRect(w, 2, 12, 14, 12); // wall between agent and goal
    solidRect(w, 2, 6, 2, 12); // side wall closing the left end: a pocket
    // First entity (odd id) breaks the symmetric tie toward the left, i.e. into the pocket.
    const e = spawnFighter(w, { pos: { x: 8.5, y: 7 }, radius: 0.4 });
    expect(e.id % 2).toBe(1);
    const t = chase(w, e, { x: 8.5, y: 17 }, 3, 30);
    expect(t).toBeLessThan(20);
  });

  it('escapes a shallow alcove next to the boundary wall', () => {
    const w = makeWorld(24, 24);
    // Wall segment from the map edge, goal straight behind it.
    solidRect(w, 0, 10, 8, 10);
    const e = spawnFighter(w, { pos: { x: 3, y: 5 }, radius: 0.4 });
    const t = chase(w, e, { x: 3, y: 16 }, 3, 25);
    expect(t).toBeLessThan(15);
  });
});
