/**
 * Content key for the baked floor (pure; unit-tested in tests/render-mapkey.test.ts).
 *
 * Every run builds a fresh MapData object with identical content, so the floor bake (~80 ms) is
 * cached by what it actually draws: size, theme, the floor and static wall (`staticSolid`: a sealed door is no wall) arrays, the props that leave
 * flat marks or static shadows in the floor, the bake resolution and the outer-zone version (the
 * painted world beyond the walls is baked into the same chunks).
 */
import type { MapData } from '../../sim/types';
import { OUTER_ZONE_VERSION } from './outerPlan';
import { staticSolid } from './staticSolid';

function fnv(h: number, v: number): number {
  h ^= v & 0xff; h = Math.imul(h, 16777619);
  h ^= (v >>> 8) & 0xff; h = Math.imul(h, 16777619);
  h ^= (v >>> 16) & 0xff; h = Math.imul(h, 16777619);
  h ^= (v >>> 24) & 0xff; h = Math.imul(h, 16777619);
  return h;
}

export function floorBakeKey(m: MapData, resolution: number): string {
  let h = 0x811c9dc5 | 0;
  h = fnv(h, m.width);
  h = fnv(h, m.height);
  for (let i = 0; i < m.floor.length; i++) { h ^= m.floor[i]; h = Math.imul(h, 16777619); }
  h = fnv(h, 0x5011d);
  const walls = staticSolid(m);
  for (let i = 0; i < walls.length; i++) { h ^= walls[i]; h = Math.imul(h, 16777619); }
  for (const p of m.props) {
    for (let i = 0; i < p.kind.length; i++) { h ^= p.kind.charCodeAt(i); h = Math.imul(h, 16777619); }
    h = fnv(h, Math.round(p.pos.x * 256));
    h = fnv(h, Math.round(p.pos.y * 256));
    h = fnv(h, p.variant);
    h = fnv(h, Math.round(p.rot * 4096));
  }
  return `${m.theme}:${m.width}x${m.height}:${m.props.length}:o${OUTER_ZONE_VERSION}:${resolution}:${(h >>> 0).toString(36)}`;
}
