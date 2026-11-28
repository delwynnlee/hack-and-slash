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
import type { DungeonHudState } from '../../src/sim/types';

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
