/**
 * The unlit-room treatment (SPEC §6.2 "dread: ambient −30 %", §6.10; Inc 2 ruling R11: the stamp sets the Ossuary ambient
 * for every room and never pre-dims, the renderer dims an unlit room from its tag). Pure; tests/render-ossuary-art.test.ts.
 *
 *  - `roomAmbient`: the ambient light of a room, × `OSSUARY_THEME.unlitAmbientMult` (0.7) per channel when unlit;
 *  - `lightScaleAt`: an unlit room's own map lights (the stamp's / template's lamps inside its footprint) burn at
 *    `UNLIT_LIGHT_SCALE`, so the hero's carried light, braziers and candles carry the room;
 *  - `unlitPatches`: the floor view's per-room dimming (Lighting.setAmbientPatches): a chamber sets its room's ambient
 *    for the whole light map, the floor view keeps the lit ambient and darkens each unlit room's footprint only.
 */
import { OSSUARY_THEME, UNLIT_TAG } from '../../content/dungeons/ossuary/theme';
import { mapDungeonInfo, roomIdAt } from '../../sim/dungeon/layout';
import type { MapData } from '../../sim/types';
import { ISO_X, ISO_Y } from '../constants';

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

/** A darker ambient over one region of the light map (iso-plane polygon, points): an unlit room in the floor view. */
export interface AmbientPatch { pts: number[]; color: number }

/**
 * Floor view (R11 "so the floor view can dim one room"): the base ambient stays the map's (lit) ambient and every room
 * tagged unlit gets its own darker patch over its footprint rect (map frame → iso rhombus), so an unlit room on screen is
 * dimmed ×0.7 while its lit neighbours are not, whichever room the hero stands in. Empty for a chamber / non-Ossuary map.
 */
export function unlitPatches(map: MapData): AmbientPatch[] {
  const info = mapDungeonInfo(map);
  if (!info || info.presentation !== 'floor') return [];
  const out: AmbientPatch[] = [];
  for (const r of info.rooms) {
    const room = info.layout.rooms.find((q) => q.id === r.roomId);
    if (!room?.tags.includes(UNLIT_TAG)) continue;
    const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
    out.push({ pts: corners.flatMap(([x, y]) => [(x - y) * ISO_X, (x + y) * ISO_Y]), color: roomAmbient(map.ambientColor, room.tags) });
  }
  return out;
}
