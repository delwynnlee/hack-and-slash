/**
 * The ONE render read of wall tiles (SPEC §6.10; M2_PLAN §3.4). Owner: stream D. Inc 2 W0 delta (lead): FINAL.
 *
 * Ossuary doors toggle `map.solid` on their tiles when they seal and open (physics, LOS and projectiles read it live);
 * `map.wallMask` is the static wall layout (door tiles are floor). Rendering must never see a sealed door as a wall:
 * a context-loss rebake during a sealed fight has to bake the same floor, walls, outer plan and camera bounds as before
 * the seal. So every render read of walls — MapView (walls, chunk bounds, the floor Rng seed), `floorBakeKey`, decal
 * seeds, `buildWalls`, `outerPlan.ts` (its seed loop and walkable tests) and `Renderer.mapBounds` — goes through
 * `staticSolid(map)` (D migrates them in Inc 2; `render-mapkey` then forbids reading a MapData's `.solid` anywhere else
 * in src/render). Maps without a `wallMask` (the lab, the courtyard, the probe) return `solid`: unchanged behaviour.
 */
import type { MapData } from '../../sim/types';

/** The static wall layout: `map.wallMask ?? map.solid` (1 = wall / rock). Never copy it per frame. */
export function staticSolid(map: Pick<MapData, 'solid' | 'wallMask'>): Uint8Array {
  return map.wallMask ?? map.solid;
}
