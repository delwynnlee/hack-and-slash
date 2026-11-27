import { describe, expect, it } from 'vitest';
import { floorBakeKey } from '../src/render/map/bakeKey';
import { createArenaMap } from '../src/sim/arena';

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
});
