/**
 * Ossuary drop keys (SPEC §2.7, §4.2 DropRef.key). Owner: stream B. Pure. FINAL at the Inc 2 W0 delta.
 *
 * A key names a source once per run and never carries the death attempt (`ledger.attempt` seeds only world.rng), so a
 * re-armed spawn, a resumed room or a re-killed foe rolls against `ledger.rolledKeys` and drops nothing twice. B's
 * director registers / drops with these, A's harness and loot-ci roll the same strings, C's persist tests assert them.
 * The courtyard's keys stay in sim/dungeon/courtyard.ts ('cy:<run>:…').
 *
 * `spawn` is the PLAN SPAWN INDEX (0-based over the room's EncounterPlan defs in pack order, sim/dungeon/types.ts).
 */

const base = (run: number, descent: number, floor: number): string => `o:${run}:d${descent}:f${floor}`;

/** A spawn of an encounter: 'o:<run>:d<d>:f<f>:r<room>:s<spawn>'. */
export function ossuarySpawnKey(run: number, descent: number, floor: number, roomId: number, spawn: number): string {
  return `${base(run, descent, floor)}:r${roomId}:s${spawn}`;
}

/** A treasure chest: 'o:<run>:d<d>:f<f>:r<room>:chest<chestId>' (chest ids are unique per floor). */
export function ossuaryChestKey(run: number, descent: number, floor: number, roomId: number, chestId: number): string {
  return `${base(run, descent, floor)}:r${roomId}:chest${chestId}`;
}

/**
 * The expedition's opening urn: 'o:<run>:d<d>:f1:urn' (SPEC §1.3). It breaks on the first sealed-encounter clear of
 * the expedition, which is always on floor 1 (every main path seals at least its elite room before the stairs).
 */
export function ossuaryUrnKey(run: number, descent: number): string {
  return `${base(run, descent, 1)}:urn`;
}

/** The secret reliquary's reward (source kind 'secret'): 'o:<run>:d<d>:f<f>:secret'. */
export function ossuarySecretKey(run: number, descent: number, floor: number): string {
  return `${base(run, descent, floor)}:secret`;
}

/** The Vigil (Inc 3; source kind 'boss'): 'o:<run>:d<d>:f3:vigil'. */
export function ossuaryVigilKey(run: number, descent: number): string {
  return `${base(run, descent, 3)}:vigil`;
}
