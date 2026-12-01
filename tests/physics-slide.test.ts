/**
 * Player locomotion slides around round props (M1 polish round 2, critic: "the player stops dead
 * pushing head-on into a round prop"): the into-the-prop part of the move is turned along the
 * prop's surface keeping ≥ 80 % of the speed, so pushing into a pillar off-centre — or even dead
 * centre — rounds it. Enemies keep the plain collision response (their steering handles pillars).
 */
import { describe, expect, it } from 'vitest';
import { updatePhysics, PROP_SLIDE_MIN_SPEED } from '../src/sim/physics';
import type { Entity, PropDef } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, makeWorld, solidRect, spawnFighter, spawnPlayer } from './helpers/combatHarness';

const pillar = (x: number, y: number, radius = 0.8): PropDef => ({ id: 1, kind: 'pillar', pos: { x, y }, radius, solid: true, variant: 0, rot: 0 });

/** Push `e` along unit (dx, dy) at 5 u/s for `seconds`; returns the distance covered along +x per second at the end. */
function push(w: World, e: Entity, dx: number, dy: number, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y;
    e.vel.x = dx * 5; e.vel.y = dy * 5;
    updatePhysics(w, DT);
    w.time += DT;
  }
}

describe('player slides around round props', () => {
  it('pushing into a pillar slightly off-centre rounds it at ≥ 80 % speed instead of stopping', () => {
    const w = makeWorld(30, 30);
    w.map.props.push(pillar(15, 10));
    const p = spawnPlayer(w, { pos: { x: 12, y: 10.15 } });
    push(w, p, 1, 0, 2);
    // Past the pillar (it started 3 u in front of its centre).
    expect(p.pos.x).toBeGreaterThan(16);
    // While in contact the speed stayed ≥ 80 % (sampled through the contact).
    const w2 = makeWorld(30, 30);
    w2.map.props.push(pillar(15, 10));
    const q = spawnPlayer(w2, { pos: { x: 13.6, y: 10.15 } });
    let minSpeed = Infinity;
    for (let i = 0; i < 30; i++) {
      const x0 = q.pos.x, y0 = q.pos.y;
      push(w2, q, 1, 0, DT);
      minSpeed = Math.min(minSpeed, Math.hypot(q.pos.x - x0, q.pos.y - y0) / DT);
    }
    expect(minSpeed).toBeGreaterThanOrEqual(5 * PROP_SLIDE_MIN_SPEED - 1e-6);
  });

  it('even dead-centre the player rounds the pillar (deterministic side)', () => {
    const w = makeWorld(30, 30);
    w.map.props.push(pillar(15, 10));
    const p = spawnPlayer(w, { pos: { x: 12, y: 10 } });
    push(w, p, 1, 0, 2.5);
    expect(p.pos.x).toBeGreaterThan(16);
  });

  it('never enters the prop and never changes an enemy', () => {
    const w = makeWorld(30, 30);
    w.map.props.push(pillar(15, 10));
    const p = spawnPlayer(w, { pos: { x: 12, y: 10.2 } });
    for (let i = 0; i < 90; i++) {
      push(w, p, 1, 0, DT);
      expect(Math.hypot(p.pos.x - 15, p.pos.y - 10)).toBeGreaterThanOrEqual(0.8 + p.radius - 1e-6);
    }
    // An enemy pushed dead-centre into the same pillar is simply stopped (plain collision).
    const w2 = makeWorld(30, 30);
    w2.map.props.push(pillar(15, 10));
    const e = spawnFighter(w2, { pos: { x: 12, y: 10 } });
    push(w2, e, 1, 0, 2);
    expect(e.pos.x).toBeLessThan(15);
    expect(Math.abs(e.pos.y - 10)).toBeLessThan(1e-6);
  });

  it('a glancing push along the pillar is unaffected (no deflection away from the goal)', () => {
    const w = makeWorld(30, 30);
    w.map.props.push(pillar(15, 10));
    const p = spawnPlayer(w, { pos: { x: 12, y: 8.5 } });
    push(w, p, 1, 0, 1.5);
    expect(p.pos.y).toBeCloseTo(8.5, 6);
    expect(p.pos.x).toBeCloseTo(12 + 5 * 1.5, 1);
  });

  // QA Q4: a prop flush against a wall, approached along that wall. The plain tangent turns INTO the wall (the hero's
  // centre is nearer the face than the prop's), static collision cancels the step and the hero stopped dead.
  describe('a prop against a wall, approached along the wall (QA Q4)', () => {
    /** A wall whose face is x = 15 (tiles x ≥ 15), the prop at (15 - gap - r, 12.5), the hero hugging the face. */
    const setup = (radius: number, gap: number, startY: number, side?: 1 | -1): { w: World; p: Entity; prop: PropDef } => {
      const w = makeWorld(30, 30);
      solidRect(w, 15, 0, 29, 29);
      const prop = pillar(15 - gap - radius, 12.5, radius);
      w.map.props.push(prop);
      const p = spawnPlayer(w, { pos: { x: 15 - 0.42, y: startY } });
      if (side !== undefined) p.data['physics.slideSide'] = side;
      return { w, p, prop };
    };
    const cases = [
      { name: 'a niche r 0.5 flush to the face (QA probe geometry)', radius: 0.5, gap: 0 },
      { name: 'a crypt urn r 0.35, 0.2 u off the face', radius: 0.35, gap: 0.2 },
      { name: 'a reliquary plinth r 0.8, 0.7 u off the face (narrower than the hero)', radius: 0.8, gap: 0.7 },
    ];
    for (const c of cases) {
      for (const dir of [1, -1] as const) {
        for (const side of [undefined, 1, -1] as const) {
          it(`${c.name}: walking ${dir > 0 ? 'down' : 'up'} the wall (slide side ${side ?? 'unset'}) rounds it on the room side`, () => {
            const startY = 12.5 - dir * (c.radius + 0.42 + 1.5);
            const { w, p, prop } = setup(c.radius, c.gap, startY, side);
            for (let i = 0; i < Math.round(2 / DT); i++) {
              push(w, p, 0, dir, DT);
              expect(Math.hypot(p.pos.x - prop.pos.x, p.pos.y - prop.pos.y)).toBeGreaterThanOrEqual(prop.radius + p.radius - 1e-6);
              expect(p.pos.x).toBeLessThanOrEqual(15 - p.radius + 1e-6);
            }
            // Past the prop (was stopping dead at contact: 0.000 u for every slide side).
            expect((p.pos.y - 12.5) * dir).toBeGreaterThan(c.radius + 0.42 + 1);
          });
        }
      }
    }

    it('with room to pass between the prop and the wall, the hugging hero is not deflected', () => {
      const { w, p } = setup(0.5, 1.0, 9);
      push(w, p, 0, 1, 1.5);
      expect(p.pos.x).toBeCloseTo(15 - 0.42, 6);
      expect(p.pos.y).toBeCloseTo(9 + 5 * 1.5, 1);
    });

    // QA Q4 verifier: pushing diagonally INTO the wall at such a prop. The wall-forced rounding drifted off the prop's
    // surface (a tangent step leaves a round surface) and let go before it came round; the stick then carried the hero
    // straight back into the corner, and it shuttled ~1 u back and forth at full speed for as long as the stick was held
    // (the M1 slide stood still there). It must end past the prop or at rest, never shuttling.
    const diagonal = [
      { radius: 0.5, gap: 0, degs: [10, 15, 20] },
      { radius: 0.35, gap: 0.2, degs: [15] },
      { radius: 0.5, gap: 0.3, degs: [25, 30] },
      { radius: 0.6, gap: 0.1, degs: [20, 25] },
      { radius: 0.8, gap: 0.7, degs: [60, 65] },
    ];
    for (const c of diagonal) {
      for (const dir of [1, -1] as const) {
        it(`r ${c.radius}, ${c.gap} u off the face: pushing ${c.degs.join(' / ')}° into the wall while walking ${dir > 0 ? 'down' : 'up'} it never shuttles`, () => {
          for (const deg of c.degs) {
            const a = (deg * Math.PI) / 180;
            const { w, p, prop } = setup(c.radius, c.gap, 12.5 - dir * (c.radius + 0.42 + 0.6));
            let path = 0, flips = 0, lastSx = 0;
            for (let i = 0; i < Math.round(3 / DT); i++) {
              const x0 = p.pos.x, y0 = p.pos.y;
              push(w, p, Math.cos(a), dir * Math.sin(a), DT);
              expect(Math.hypot(p.pos.x - prop.pos.x, p.pos.y - prop.pos.y)).toBeGreaterThanOrEqual(prop.radius + p.radius - 1e-6);
              if (i < Math.round(2 / DT)) continue;
              path += Math.hypot(p.pos.x - x0, p.pos.y - y0);
              const sx = Math.sign(Math.round((p.pos.x - x0) * 1e4));
              if (sx !== 0 && lastSx !== 0 && sx !== lastSx) flips++;
              if (sx !== 0) lastSx = sx;
            }
            const past = (p.pos.y - prop.pos.y) * dir > prop.radius + p.radius;
            expect(past || path < 0.05, `${deg}°: last 1 s path ${path.toFixed(2)} u, end ${p.pos.x.toFixed(2)},${p.pos.y.toFixed(2)}`).toBe(true);
            expect(flips, `${deg}°: x reversals in the last 1 s`).toBeLessThan(2);
          }
        });
      }
    }

    // QA Q4 verifier: a prop wedged in a room corner (niche_gallery has one in each corner) is a dead end. Each wall on
    // the way round forced the other side, so the hero ran round and round it (~4 u/s) instead of coming to rest.
    for (const [name, mx, my, sx, sy] of [
      ['down the east wall', 0, 1, 15 - 0.42, 11],
      ['right along the south wall', 1, 0, 11, 14 - 0.42],
    ] as const) {
      it(`a prop in the corner, walking ${name} into it (stick along and 30° / 60° into the wall): the hero comes to rest`, () => {
        for (const deg of [0, 30, 60]) {
          const a = (deg * Math.PI) / 180;
          const w = makeWorld(30, 30);
          solidRect(w, 15, 0, 29, 29);
          solidRect(w, 0, 14, 29, 29);
          const prop = pillar(14.5, 13.5, 0.5);
          w.map.props.push(prop);
          const p = spawnPlayer(w, { pos: { x: sx, y: sy } });
          // The stick: along the wall, tilted `deg` toward it (the east wall is +x, the south wall +y).
          const ix = mx * Math.cos(a) + my * Math.sin(a), iy = my * Math.cos(a) + mx * Math.sin(a);
          let path = 0;
          for (let i = 0; i < Math.round(3 / DT); i++) {
            const x0 = p.pos.x, y0 = p.pos.y;
            push(w, p, ix, iy, DT);
            expect(Math.hypot(p.pos.x - prop.pos.x, p.pos.y - prop.pos.y)).toBeGreaterThanOrEqual(prop.radius + p.radius - 1e-6);
            if (i >= Math.round(2 / DT)) path += Math.hypot(p.pos.x - x0, p.pos.y - y0);
          }
          expect(path, `${deg}°: moved in the last 1 s, end ${p.pos.x.toFixed(2)},${p.pos.y.toFixed(2)}`).toBeLessThan(0.05);
        }
      });
    }
  });
});
