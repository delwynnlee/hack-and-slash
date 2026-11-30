/**
 * Hand-written DungeonHudState fixtures (M2_PLAN §1.3, §2.6) for E's HUD (RoomLabel "Ashen Courtyard · 3/6", the
 * seal icon and "5 remain", ui-hud-dungeon), D and F, before B's room director lands. Seeded by the lead at W0;
 * OWNER AFTER W0: stream B (`tests/fixtures/dungeonHud.ts`).
 *
 * Semantics follow the DungeonHudState JSDoc in src/sim/types.ts: in the courtyard `roomsCleared / roomsTotal` are
 * encounters cleared / 6 (the label's "3/6"), `sealed` = an encounter is active, `remaining` = its foes left
 * including queued arrivals, `checkpointSeq` = one per clear. Every function returns a fresh object.
 * Since Inc 1 the 3/6-sealed and cleared states are checked against the real room director
 * (tests/dungeon-courtyard.test.ts "the encounter sequence"): same keys, same semantics.
 */
import type { DungeonExit, DungeonHudState, RoomRole } from '../../src/sim/types';

/** A Courtyard Spoils HUD state; `cleared` encounters done (0..6). */
export function courtyardHud(o: { cleared?: number; sealed?: boolean; remaining?: number; areaLevel?: number } = {}): DungeonHudState {
  const cleared = o.cleared ?? 0;
  const sealed = o.sealed ?? false;
  return {
    areaId: 'courtyard', descent: 0, floor: 1, floors: 1, roomId: 0, roomRole: 'courtyard',
    roomsCleared: cleared, roomsTotal: 6, sealed, remaining: sealed ? (o.remaining ?? 0) : 0,
    areaLevel: o.areaLevel ?? 2, checkpointSeq: cleared,
    exit: cleared >= 6 ? { kind: 'runEnd', result: 'cleared' } : null,
  };
}

/** 3/6 cleared, the fourth encounter (the elite pack) active with 5 foes left, area 3. */
export const courtyardHud3of6 = (): DungeonHudState => courtyardHud({ cleared: 3, sealed: true, remaining: 5, areaLevel: 3 });

/** 3/6 cleared, between encounters ("The ash stirs"; nothing sealed). */
export const courtyardHudBetween = (): DungeonHudState => courtyardHud({ cleared: 3, areaLevel: 3 });

/** All six cleared: the director has set the run-end exit (the reliquary chest is open; results follow). */
export const courtyardHudCleared = (): DungeonHudState => courtyardHud({ cleared: 6, areaLevel: 3 });

// ───────────────────────────── Ossuary (Inc 2 W0, lead; owner after W0: stream B) ─────────────────────────────
//
// Semantics (sim/dungeon/director.ts; SPEC §7.3): `roomsTotal` = the floor's REGULAR rooms R (12–13; the secret is
// not counted), `roomsCleared` = regular rooms cleared on this floor (a room without an encounter counts as cleared
// on its first visit — B's director rule), `floors` = 3, `descent` 1..5, `areaLevel` = ossuaryArea(descent, floor).
// The room label reads "Ossuary · II · Floor 2 · 7/13" (ui/hud/roomText.ts).

/** An Ossuary HUD state (defaults: Descent I, floor 1, the entry room, 0/13, area 2, nothing sealed, no exit). */
export function ossuaryHud(o: {
  descent?: number; floor?: number; roomId?: number; roomRole?: RoomRole; cleared?: number; total?: number;
  sealed?: boolean; remaining?: number; areaLevel?: number; checkpointSeq?: number; exit?: DungeonExit | null;
} = {}): DungeonHudState {
  const descent = o.descent ?? 1, floor = o.floor ?? 1;
  const sealed = o.sealed ?? false;
  return {
    areaId: 'ossuary', descent, floor, floors: 3, roomId: o.roomId ?? 0, roomRole: o.roomRole ?? 'entry',
    roomsCleared: o.cleared ?? 0, roomsTotal: o.total ?? 13, sealed, remaining: sealed ? (o.remaining ?? 0) : 0,
    areaLevel: o.areaLevel ?? 3 * (descent - 1) + floor + 1, checkpointSeq: o.checkpointSeq ?? o.cleared ?? 0,
    exit: o.exit ?? null,
  };
}

/** "Ossuary · II · Floor 2 · 7/13": an elite room sealed with 5 foes left, area 6. */
export const ossuaryHudSealed = (): DungeonHudState =>
  ossuaryHud({ descent: 2, floor: 2, roomId: 4, roomRole: 'elite', cleared: 7, total: 13, sealed: true, remaining: 5 });

/** Floor 1 done: the hero stepped onto the stairs (the session shows the stairs summary). */
export const ossuaryHudStairs = (): DungeonHudState =>
  ossuaryHud({ floor: 1, roomId: 7, roomRole: 'exit', cleared: 13, total: 13, exit: { kind: 'stairs' } });

/** Floor 3 done at the sealed Vigil gate (GEN_VERSION 1): exit runEnd 'cleared' (expedition results follow). */
export const ossuaryHudGate = (): DungeonHudState =>
  ossuaryHud({ floor: 3, roomId: 8, roomRole: 'exit', cleared: 12, total: 12, exit: { kind: 'runEnd', result: 'cleared' } });
