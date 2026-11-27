/**
 * Outer zone beyond the courtyard walls (creative decision D1, polish round 2): the plan is pure and
 * deterministic, never puts anything inside the map, keeps standing things off the camera side (they
 * are baked into the floor and must not cover a body at a short wall), keeps gate passages open and
 * paved, and is part of the floor bake key.
 */
import { describe, expect, it } from 'vitest';
import { floorBakeKey } from '../src/render/map/bakeKey';
import { isoRectHitsWorldRect } from '../src/render/map/MapView';
import {
  groundShade, lowClearance, mapRect, OUTER_FAR_COLOR, OUTER_HEIGHT, OUTER_RING, OUTER_ZONE_VERSION, outerDistance,
  planOuterZone, tallAllowed,
} from '../src/render/map/outerPlan';
import { falloffAt, outerTint, ringIsoBounds } from '../src/render/map/outerZone';
import { createArenaMap } from '../src/sim/arena';

const map = createArenaMap();
const plan = planOuterZone(map);
const rect = plan.rect;
const insideRect = (x: number, y: number): boolean => x > rect.x0 && x < rect.x1 && y > rect.y0 && y < rect.y1;

describe('outer zone plan', () => {
  it('covers the arena rectangle exactly and is deterministic for the map content', () => {
    expect(mapRect(map)).toEqual({ x0: 0, y0: 0, x1: 26, y1: 26 });
    const again = planOuterZone(createArenaMap());
    expect(JSON.stringify(again)).toBe(JSON.stringify(plan));
  });

  it('paints ground on every outer tile out to the ring and nothing inside the map', () => {
    const earth = new Set(plan.ground.filter((g) => g.kind === 'earth').map((g) => `${Math.floor(g.x)},${Math.floor(g.y)}`));
    for (let ty = -OUTER_RING; ty < 26 + OUTER_RING; ty++) {
      for (let tx = -OUTER_RING; tx < 26 + OUTER_RING; tx++) {
        if (tx >= 0 && tx < 26 && ty >= 0 && ty < 26) continue;
        if (outerDistance(rect, tx + 0.5, ty + 0.5) > OUTER_RING) continue;
        expect(earth.has(`${tx},${ty}`), `earth at ${tx},${ty}`).toBe(true);
      }
    }
    for (const it of [...plan.ground, ...plan.decals, ...plan.objects]) expect(insideRect(it.x, it.y), `${it.kind} at ${it.x},${it.y}`).toBe(false);
    // The arena has no chasm; a map with one gets a near-black pit on exactly its void tiles.
    expect(plan.ground.some((g) => g.kind === 'abyss')).toBe(false);
    const pit = createArenaMap();
    for (const [x, y] of [[5, 5], [6, 5]]) { pit.floor[y * pit.width + x] = 0; pit.solid[y * pit.width + x] = 0; }
    expect(planOuterZone(pit).ground.filter((g) => g.kind === 'abyss').map((g) => [g.x, g.y])).toEqual([[5.5, 5.5], [6.5, 5.5]]);
  });

  it('thins the paving out with distance and darkens it', () => {
    const flags = plan.ground.filter((g) => g.kind === 'flag' && !plan.paths.some((p) => Math.hypot(p.x - g.x, p.y - g.y) < 0.1));
    const near = flags.filter((g) => outerDistance(rect, g.x, g.y) < 2).length;
    const far = flags.filter((g) => outerDistance(rect, g.x, g.y) > 6).length;
    const tilesNear = plan.ground.filter((g) => g.kind === 'earth' && outerDistance(rect, g.x, g.y) < 2).length;
    const tilesFar = plan.ground.filter((g) => g.kind === 'earth' && outerDistance(rect, g.x, g.y) > 6).length;
    expect(near / tilesNear).toBeGreaterThan(0.45);
    expect(far / tilesFar).toBeLessThan(0.15);
    expect(groundShade(8)).toBeLessThan(groundShade(0));
    expect(groundShade(100)).toBeGreaterThanOrEqual(0.5);
  });

  it('keeps standing things off the camera side unless they are low and far enough out', () => {
    expect(plan.objects.length).toBeGreaterThan(60);
    for (const o of plan.objects) {
      const d = outerDistance(rect, o.x, o.y);
      expect(d, `${o.kind} at ${o.x.toFixed(1)},${o.y.toFixed(1)}`).toBeGreaterThanOrEqual(0.6);
      if (tallAllowed(rect, o.x, o.y)) continue;
      const h = o.kind === 'ruin' ? 0.8 : OUTER_HEIGHT[o.kind] ?? 1;
      expect(o.kind === 'ruin' ? o.variant : 3, 'only the lowest broken wall variant on the camera side').toBe(3);
      expect(d, `${o.kind} too close to a camera-side wall`).toBeGreaterThanOrEqual(lowClearance(h) - 1e-9);
    }
    // Something tall stands behind both back walls (silhouetted depth).
    expect(plan.objects.some((o) => o.kind === 'ruin' && o.x < 0 && o.variant < 3)).toBe(true);
    expect(plan.objects.some((o) => o.kind === 'ruin' && o.y < 0 && o.variant < 3)).toBe(true);
    // Objects are drawn back to front.
    for (let i = 1; i < plan.objects.length; i++) expect(plan.objects[i].x + plan.objects[i].y).toBeGreaterThanOrEqual(plan.objects[i - 1].x + plan.objects[i - 1].y);
  });

  it('continues every gate as a paved passage kept clear of tall objects', () => {
    // North gate x 12-13 at y 0, west and east gates y 12-13.
    for (const [x, y] of [[12.5, -0.5], [13.5, -2.5], [-0.5, 12.5], [-3.5, 13.5], [26.5, 12.5], [28.5, 13.5]]) {
      expect(plan.paths.some((p) => p.x === x && p.y === y), `path at ${x},${y}`).toBe(true);
    }
    for (const o of plan.objects) {
      if (!tallAllowed(rect, o.x, o.y)) continue;
      for (const p of plan.paths) expect(Math.hypot(p.x - o.x, p.y - o.y), `${o.kind} on a gate passage`).toBeGreaterThan(1.5);
    }
    const pathFlags = plan.paths.filter((p) => plan.ground.some((g) => g.kind === 'flag' && g.x === p.x && g.y === p.y)).length;
    expect(pathFlags / plan.paths.length).toBeGreaterThan(0.6);
  });

  it('has smouldering spots and cool haze lights all around, outside the map', () => {
    expect(plan.smoulders.length).toBeGreaterThanOrEqual(1);
    for (const s of plan.smoulders) expect(tallAllowed(rect, s.x, s.y)).toBe(true);
    expect(plan.hazes.length).toBeGreaterThanOrEqual(8);
    for (const h of plan.hazes) expect(outerDistance(rect, h.x, h.y)).toBeGreaterThan(3);
    for (const side of [(h: { x: number; y: number }) => h.x < 0, (h: { x: number; y: number }) => h.y < 0, (h: { x: number; y: number }) => h.x > 26, (h: { x: number; y: number }) => h.y > 26]) {
      expect(plan.hazes.some(side)).toBe(true);
    }
  });
});

describe('outer zone build helpers', () => {
  it('falls off into the far colour at the ring, with a wall-foot shadow and none inside', () => {
    expect(falloffAt(0, OUTER_RING).ao).toBeGreaterThan(0.3);
    expect(falloffAt(1, OUTER_RING).ao).toBe(0);
    expect(falloffAt(1, OUTER_RING).far).toBe(0);
    expect(falloffAt(OUTER_RING, OUTER_RING).far).toBeCloseTo(1, 9);
    expect(falloffAt(OUTER_RING * 0.5, OUTER_RING).far).toBeGreaterThan(0.2);
    expect(falloffAt(OUTER_RING * 0.5, OUTER_RING).far).toBeLessThan(0.8);
    // The far colour stays visibly above dead black once the ambient light multiplies it (~0.235).
    const lum = 0.2126 * ((OUTER_FAR_COLOR >> 16) & 255) + 0.7152 * ((OUTER_FAR_COLOR >> 8) & 255) + 0.0722 * (OUTER_FAR_COLOR & 255);
    expect(lum * 0.235).toBeGreaterThan(9);
  });

  it('tints cool and darker with lower shade', () => {
    const t = outerTint(0.8), d = outerTint(0.5);
    expect(t & 255).toBeGreaterThan((t >> 16) & 255);
    expect((d >> 16) & 255).toBeLessThan((t >> 16) & 255);
  });

  it('bounds the ring in iso space and tests chunks against world rectangles', () => {
    const b = ringIsoBounds(rect, 2);
    expect(b.x0).toBe((-2 - 28) * 32);
    expect(b.y1).toBe((28 + 28) * 16);
    // A chunk over the middle of the map hits; one far above the top vertex does not.
    expect(isoRectHitsWorldRect(-256, 256, 256, 768, rect)).toBe(true);
    expect(isoRectHitsWorldRect(-1536, -1024, -1024, -512, { x0: -9, y0: -9, x1: 35, y1: 35 })).toBe(false);
    // The rhombus corners: just beyond the left vertex misses, just inside hits.
    expect(isoRectHitsWorldRect(-26 * 32 - 20, 400, -26 * 32 - 5, 430, rect)).toBe(false);
    expect(isoRectHitsWorldRect(-26 * 32 + 5, 410, -26 * 32 + 20, 422, rect)).toBe(true);
  });

  it('is part of the floor bake key', () => {
    expect(floorBakeKey(map, 1.5)).toContain(`o${OUTER_ZONE_VERSION}`);
  });
});
