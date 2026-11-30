/**
 * The unlit-room treatment (SPEC §6.2 "dread: ambient −30 %", §6.10; Inc 2 ruling R11: the stamp sets the Ossuary ambient
 * for every room and never pre-dims, the renderer dims an unlit room from its tag). Pure; tests/render-ossuary-art.test.ts.
 *
 *  - `roomAmbient`: the ambient light of a room, × `OSSUARY_THEME.unlitAmbientMult` (0.7) per channel when unlit;
 *  - `lightScaleAt`: an unlit room's own map lights (the stamp's / template's lamps inside its footprint) burn at
 *    `UNLIT_LIGHT_SCALE`, so the hero's carried light, braziers and candles carry the room.
 */
import { OSSUARY_THEME, UNLIT_TAG } from '../../content/dungeons/ossuary/theme';
import { mapDungeonInfo, roomIdAt } from '../../sim/dungeon/layout';
import type { MapData } from '../../sim/types';

/** Map-light intensity inside an unlit room. */
export const UNLIT_LIGHT_SCALE = 0.5;

/** A room's ambient light: × `unlitAmbientMult` per channel for a room tagged unlit. */
export function roomAmbient(ambient: number, tags: readonly string[]): number {
  if (!tags.includes(UNLIT_TAG)) return ambient;
  const k = OSSUARY_THEME.unlitAmbientMult;
  const r = Math.round(((ambient >> 16) & 255) * k), g = Math.round(((ambient >> 8) & 255) * k), b = Math.round((ambient & 255) * k);
  return (r << 16) | (g << 8) | b;
}

/** Intensity scale of a map light at map point (x, y): UNLIT_LIGHT_SCALE inside an unlit room's footprint, else 1. */
export function lightScaleAt(map: MapData, x: number, y: number): number {
  const info = mapDungeonInfo(map);
  if (!info) return 1;
  const id = roomIdAt(map, x, y);
  if (id < 0) return 1;
  const room = info.layout.rooms.find((r) => r.id === id);
  return room?.tags.includes(UNLIT_TAG) ? UNLIT_LIGHT_SCALE : 1;
}
