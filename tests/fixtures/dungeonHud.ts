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

// ───────────────────────────── The Ashen Vigil (Inc 3 W0, lead; owner after W0: stream B) ─────────────────────────────
//
// For E's BossBar (it replaces the room label while `boss` is set; life / poise / the kneel come from the boss ENTITY,
// `w.get(boss.entityId)`), D's boss presentation and F's boss flow, before B's script lands (M2_PLAN §4.6 days 2–3).
// Floor 3 under GEN_VERSION 2 (sim/dungeon/types.ts header): the antechamber is a regular room (role 'antechamber', the
// main path's end); the arena (role 'boss') is not counted in roomsTotal / roomsCleared. The arena's area is
// vigilArea(descent): 5 on Descent I, 16 on Descent V (content/dungeons/ossuary/descents.ts). Room ids follow the
// authored Vigil floor (tests/fixtures/layouts/floor3-vigil.json: antechamber 7, arena 13).

/** The fixture boss's entity id (a test world spawning a stand-in gives it this id or reads `boss.entityId`). */
export const VIGIL_FIXTURE_ENTITY_ID = 900;

/** The Vigil arena HUD state (defaults: Descent I, phase 1 of 2, the arena room 13, 12/12 regular rooms cleared, sealed). */
export function vigilHud(o: { descent?: number; phase?: 1 | 2; sealed?: boolean; remaining?: number; roomId?: number; entityId?: number; exit?: DungeonExit | null } = {}): DungeonHudState {
  const descent = o.descent ?? 1;
  const sealed = o.sealed ?? true;
  const hud = ossuaryHud({
    descent, floor: 3, roomId: o.roomId ?? 13, roomRole: 'boss', cleared: 12, total: 12, sealed, remaining: sealed ? (o.remaining ?? 1) : 0,
    areaLevel: Math.min(16, 3 * (descent - 1) + 5), checkpointSeq: 12, exit: o.exit ?? null,
  });
  hud.boss = { entityId: o.entityId ?? VIGIL_FIXTURE_ENTITY_ID, name: 'The Ashen Vigil', phase: o.phase ?? 1, phases: 2 };
  return hud;
}

/** Phase 1: the Vigil and 3 choir husks (remaining 4), Descent I, area 5. */
export const vigilHudPhase1 = (): DungeonHudState => vigilHud({ phase: 1, remaining: 4 });

/** Phase 2 on Descent V (area 16): the Vigil alone (remaining 1). */
export const vigilHudPhase2 = (): DungeonHudState => vigilHud({ descent: 5, phase: 2, remaining: 1 });

/** The antechamber before the arena (Descent I, floor 3, area 4): a regular room, no boss bar, nothing sealed. */
export const antechamberHud = (): DungeonHudState =>
  ossuaryHud({ floor: 3, roomId: 7, roomRole: 'antechamber', cleared: 12, total: 12 });

/** After the kill and the defeat presentation: no boss bar; the hero used the arena's open gate (results follow). */
export function vigilHudVictory(): DungeonHudState {
  const hud = vigilHud({ sealed: false, exit: { kind: 'runEnd', result: 'victory' } });
  delete hud.boss;
  return hud;
}
