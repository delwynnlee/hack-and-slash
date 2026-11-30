/**
 * Ossuary art theme constants (SPEC §6.10 "Theme", §6.2 unlit rooms; ART §4.4). Owner: stream B (data); D reads them
 * for lighting, the rock plan and the clear colour, B's stamp for `MapData.ambientColor`. Pure data.
 *
 * Unlit rule (W0 ruling): `roomMap` / `floorMap` set `ambientColor = OSSUARY_THEME.ambient` for EVERY room; the
 * renderer applies `× unlitAmbientMult` itself from the room's tags (`UNLIT_TAG` in `RoomInstance.tags`), so the floor
 * view can dim one room of a floor world and the −30 % is never applied twice. B never pre-dims a map.
 */

export const OSSUARY_THEME = {
  /** Ambient light colour of every Ossuary room (#2A2224). */
  ambient: 0x2a2224,
  /** Unlit rooms: ambient × 0.7 (−30 %, SPEC §6.2), applied by the renderer from the room tag. */
  unlitAmbientMult: 0.7,
  /** Palette (ART §4.4): soot is also the fade and the renderer's clear colour in the Ossuary (SPEC §6.10). */
  soot: 0x1c1a1b,
  ash: 0x5c5450,
  rust: 0x6b3a22,
  ember: 0xff7a2a,
} as const;

/** `RoomInstance.tags` value of the one unlit combat room per floor (SPEC §6.2: ambient −30 %, bell on entry, budget + 2). */
export const UNLIT_TAG = 'unlit';
