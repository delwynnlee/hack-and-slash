/**
 * The three authored Ossuary floors as test fixtures (M2_PLAN §1.3, §3.4 last row; SPEC §6.2, §6.5). Seeded by the lead
 * at the Inc 2 W0 delta; OWNER AFTER W0: stream B (`tests/fixtures/layouts/**`).
 *
 * `floor1.json` … `floor3.json` are byte-equal JSON copies of `OSSUARY_FALLBACK_FLOORS` (src/content/dungeons/ossuary/
 * fallback.ts), which is what the W0 `generateFloor(0, 1, n)` stub returns; tests/dungeon-inc2-w0-stubs.test.ts pins
 * the equality, so tests (JSON) and the running app or render probe (src) never see different floors. Shapes: 5 × 4
 * grids, floor 1 R = 13, floors 2–3 R = 12, 5 / 6 / 5 sealed encounters with filled EncounterPlans (defId, socket,
 * elite), ≥ 1 chest, exactly 1 secret reachable only through its trapdoor, stairs on floors 1–2 and the sealed Vigil
 * gate at the end of floor 3 (marker 'gate'). FLOOR-frame positions, door id = edge id, plan spawn indices
 * (sim/dungeon/types.ts header).
 *
 * `fixtureLayout(n)` returns a fresh, mutable copy (tests may edit it); `FIXTURE_LAYOUTS` is frozen.
 *
 * Inc 3 W0 delta (lead): `floor3-vigil.json` = `OSSUARY_VIGIL_FALLBACK_FLOOR` (the authored GEN_VERSION 2 floor 3:
 * 5 × 5, main path ending at the antechamber 7, the 2 × 2 Vigil arena 13; drift-pinned in
 * tests/dungeon-inc3-w0-stubs.test.ts). `vigilFixtureLayout()` returns a fresh copy.
 */
import type { DungeonLayout } from '../../../src/sim/dungeon/types';
import floor1 from './floor1.json';
import floor2 from './floor2.json';
import floor3 from './floor3.json';
import floor3Vigil from './floor3-vigil.json';

export type FixtureFloor = 1 | 2 | 3;

const RAW: readonly unknown[] = [floor1, floor2, floor3];

/** The authored floors as stored (frozen; use `fixtureLayout` for a copy). */
export const FIXTURE_LAYOUTS: readonly DungeonLayout[] = Object.freeze(RAW.map((l) => Object.freeze(l as DungeonLayout)));

/** A fresh copy of authored floor `floor` (Descent I, runSeed 0). */
export function fixtureLayout(floor: FixtureFloor): DungeonLayout {
  return JSON.parse(JSON.stringify(RAW[floor - 1])) as DungeonLayout;
}

/** Inc 3 W0: the authored GEN_VERSION 2 floor 3 with the antechamber and the Vigil arena (Descent I, runSeed 0), frozen. */
export const VIGIL_FIXTURE_LAYOUT: DungeonLayout = Object.freeze(floor3Vigil as unknown as DungeonLayout);

/** Inc 3 W0: a fresh copy of the authored Vigil floor (antechamber 7, arena 13, secret 12 under room 8). */
export function vigilFixtureLayout(): DungeonLayout {
  return JSON.parse(JSON.stringify(floor3Vigil)) as DungeonLayout;
}
