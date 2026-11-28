/**
 * Room label text (SPEC §7.3; pure, tests/ui-hud-dungeon.test.ts). In dungeon mode the top-centre wave counter is
 * replaced by the room label: "Ashen Courtyard · 3/6" (courtyard: encounters cleared / 6) or
 * "Ossuary · II · Floor 2 · 7/13" (Inc 2). While an encounter is sealed the sub line shows the seal and
 * "5 remain"; between encounters it shows the area level; once the run has its exit, "Cleared".
 */
import type { DungeonHudState } from '../../sim/types';

export interface RoomView {
  /** "Ashen Courtyard · 3/6". */
  label: string;
  /** "5 remain" (sealed) · "Area 3" · "Cleared". */
  sub: string;
  sealed: boolean;
  tone: 'sealed' | 'open' | 'cleared';
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'] as const;

export function roman(n: number): string {
  return ROMAN[n] ?? String(n);
}

/** The room label for a dungeon HUD state. `out` is reused (no allocation per frame). */
export function roomView(d: DungeonHudState, out: RoomView = { label: '', sub: '', sealed: false, tone: 'open' }): RoomView {
  const progress = `${d.roomsCleared}/${d.roomsTotal}`;
  out.label = d.areaId === 'courtyard'
    ? `Ashen Courtyard · ${progress}`
    : `Ossuary · ${roman(d.descent)} · Floor ${d.floor} · ${progress}`;
  out.sealed = d.sealed;
  if (d.exit && d.exit.kind === 'runEnd') {
    out.tone = 'cleared';
    out.sub = 'Cleared';
  } else if (d.sealed) {
    out.tone = 'sealed';
    out.sub = d.remaining > 0 ? `${d.remaining} remain` : 'Sealed';
  } else {
    out.tone = 'open';
    out.sub = `Area ${d.areaLevel}`;
  }
  return out;
}

/** Cache key of a state: the label is rebuilt only when one of these fields changes. */
export function roomKey(d: DungeonHudState): string {
  return `${d.areaId}|${d.descent}|${d.floor}|${d.roomsCleared}|${d.roomsTotal}|${d.sealed}|${d.remaining}|${d.areaLevel}|${d.exit ? d.exit.kind : ''}`;
}
