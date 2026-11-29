/**
 * Room label text (SPEC §7.3; pure, tests/ui-hud-dungeon.test.ts). In dungeon mode the top-centre wave counter is
 * replaced by the room label: "Ashen Courtyard · 3/6" (courtyard: encounters cleared / 6) or
 * "Ossuary · II · Floor 2 · 7/13" (Inc 2). While an encounter is sealed the sub line shows the seal and
 * "5 remain"; between encounters it shows the area level; once every courtyard encounter is cleared and the
 * reliquary waits, "Open the reliquary" (the run waits for the hero to walk in: Inc 1 fixer, critic); once the
 * run has its exit, "Cleared".
 */
import type { DungeonHudState } from '../../sim/types';

export interface RoomView {
  /** "Ashen Courtyard · 3/6". */
  label: string;
  /** "5 remain" (sealed) · "Area 3" · "Open the reliquary" · "Cleared". */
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
  } else if (d.areaId === 'courtyard' && d.roomsTotal > 0 && d.roomsCleared >= d.roomsTotal) {
    out.tone = 'open';
    out.sub = 'Open the reliquary';
  } else {
    out.tone = 'open';
    out.sub = `Area ${d.areaLevel}`;
  }
  return out;
}

/** The fields the label depends on, as last seen (RoomLabel; compared field by field: no string per frame). */
export interface RoomKeyState {
  set: boolean; areaId: string; descent: number; floor: number; roomsCleared: number; roomsTotal: number;
  sealed: boolean; remaining: number; areaLevel: number; exit: string;
}

export function newRoomKeyState(): RoomKeyState {
  return { set: false, areaId: '', descent: 0, floor: 0, roomsCleared: 0, roomsTotal: 0, sealed: false, remaining: 0, areaLevel: 0, exit: '' };
}

/** True when a field of `d` the label depends on differs from `k` (then `k` takes them). Allocation-free. */
export function roomKeyChanged(d: DungeonHudState, k: RoomKeyState): boolean {
  const exit = d.exit ? d.exit.kind : '';
  if (k.set && k.areaId === d.areaId && k.descent === d.descent && k.floor === d.floor && k.roomsCleared === d.roomsCleared
    && k.roomsTotal === d.roomsTotal && k.sealed === d.sealed && k.remaining === d.remaining && k.areaLevel === d.areaLevel && k.exit === exit) return false;
  k.set = true; k.areaId = d.areaId; k.descent = d.descent; k.floor = d.floor; k.roomsCleared = d.roomsCleared;
  k.roomsTotal = d.roomsTotal; k.sealed = d.sealed; k.remaining = d.remaining; k.areaLevel = d.areaLevel; k.exit = exit;
  return true;
}

/** Cache key of a state as one string (tests, diagnostics; the HUD uses `roomKeyChanged`). */
export function roomKey(d: DungeonHudState): string {
  return `${d.areaId}|${d.descent}|${d.floor}|${d.roomsCleared}|${d.roomsTotal}|${d.sealed}|${d.remaining}|${d.areaLevel}|${d.exit ? d.exit.kind : ''}`;
}
