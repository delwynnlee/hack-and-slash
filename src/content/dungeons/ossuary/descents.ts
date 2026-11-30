/**
 * Ossuary Descents, floors and area levels (SPEC §1.4, §5.5, §6.1). Owner: stream B. Pure data + pure helpers.
 *
 * The single source of the area table: B's generator and director, C's RunDoc.areaLevels and Descent progress, E's
 * Descent picker and stairs summary, F's LootContext / RoomStart / beginRun all read it here (meta, ui, render and
 * sim may all import content). Final at the Inc 2 W0 delta (the formula and the names are fixed by the SPEC).
 *
 * Strings are ASCII (FONT_LABEL; tests/content-names.test.ts checks `name` and `whisper`).
 */

/** Descents I–V (SPEC §5.5). */
export const DESCENT_COUNT = 5;
/** Floors per Descent before the Vigil (SPEC §6.1). */
export const FLOORS_PER_DESCENT = 3;

/** Area level of Descent `descent` (1..5), floor `floor` (1..3): 3 (d − 1) + f + 1 (SPEC §5.5). Clamped to the table. */
export function ossuaryArea(descent: number, floor: number): number {
  const d = Math.min(DESCENT_COUNT, Math.max(1, Math.floor(descent)));
  const f = Math.min(FLOORS_PER_DESCENT, Math.max(1, Math.floor(floor)));
  return 3 * (d - 1) + f + 1;
}

/** Area level of the Vigil chamber of Descent `descent` (Inc 3): min(16, area(d, 3) + 1) (SPEC §5.5). */
export function vigilArea(descent: number): number {
  return Math.min(16, ossuaryArea(descent, FLOORS_PER_DESCENT) + 1);
}

/** One floor of every Descent: its name (whisper banner, floor map title, stairs summary) and whisper (SPEC §1.4). */
export interface OssuaryFloorDef { floor: 1 | 2 | 3; name: string; whisper: string }

export const OSSUARY_FLOORS: readonly OssuaryFloorDef[] = [
  { floor: 1, name: 'The Charnel Stair', whisper: 'The ash remembers every step.' },
  { floor: 2, name: 'The Niche Galleries', whisper: 'The dead keep their places here.' },
  { floor: 3, name: 'The Ember Nave', whisper: 'Something below still keeps watch.' },
];

/** A Descent as the Chapel's picker shows it (SPEC §5.5, §7.2): roman numeral, the floor areas, the Vigil's area. */
export interface DescentDef { descent: 1 | 2 | 3 | 4 | 5; roman: string; areas: readonly [number, number, number]; vigilArea: number }

const ROMAN = ['I', 'II', 'III', 'IV', 'V'] as const;

export const OSSUARY_DESCENTS: readonly DescentDef[] = ROMAN.map((roman, i) => {
  const d = (i + 1) as DescentDef['descent'];
  return { descent: d, roman, areas: [ossuaryArea(d, 1), ossuaryArea(d, 2), ossuaryArea(d, 3)] as const, vigilArea: vigilArea(d) };
});

/** Results / gate text of floor 3 until the Vigil ships (SPEC §6.1, GEN_VERSION 1). */
export const SEALED_GATE_TEXT = 'The Vigil sleeps. Its door opens in a later build.';

/** Shown when a saved floor no longer matches this build's generator (SPEC §8.5, genVersion / contentHash). */
export const SHIFTED_NOTICE = 'The Ossuary shifted while you were away';
