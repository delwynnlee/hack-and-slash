/**
 * Hand-written RunDoc checkpoints (M2_PLAN §1.3 day-2 fixtures; SPEC §8.2 final v1 shape). Seeded by the lead at the
 * Inc 2 W0 delta; OWNER AFTER W0: stream C (`tests/fixtures/runDoc.ts`, beside profileView.ts).
 *
 * Built on the authored floor 2 (`fixtureLayout(2)`, Descent I, runSeed 0), for E's floor map and Chapel Continue card and
 * F's resume / transition / death tests. Lead ruling (after W0): B's real generator replaces the authored floors in
 * `generateFloor`, so `generateFloor(0, 1, 2)` no longer reproduces this floor — a test that resumes these fixtures through
 * a ProfileService passes `dungeon: fixtureDungeon()` (below), and a test that needs the layout uses `fixtureLayout(2)`:
 *  - `sampleRunDoc()`: mid floor 2 after floor 1. Visited 0 → 1 → 8 (the trapdoor revealed) → 12 (the reliquary, its
 *    chest 1 opened) → 8 (ladder) → 1 → 2 → 9 → 10 (the branch elite) → 3 through the loop door (edge 11), the current,
 *    uncleared, unlit combat room with plan spawns 0 and 2 dead. Ground: a Rare heater left in room 10, a Common bow in
 *    room 8 (FLOOR frame). `deathInRoom`: the hero then died in room 3 — its kills kept in `rooms.killed`, the checkpoint
 *    at the entry with arrival 'respawn' and full vitals, one death counted.
 *  - `restRunDoc()`: Rest at the stairs of floor 1 → the checkpoint at floor 2's entry (nothing on it visited beyond).
 * Numbers in `stats` are illustrative but consistent (floor 1 fully cleared: 13 rooms, 5 encounters).
 */
import type { DungeonVersions, ExpeditionStats, HeroCarry, RunDoc } from '../../src/meta/types';
import type { DungeonLayout } from '../../src/sim/dungeon/types';
import { sampleInc2Item } from './items/sampleInc2';
import { fixtureLayout, type FixtureFloor } from './layouts';

/** Fixed `startedAt` (2026-12-03 18:00 UTC). */
export const RUN_DOC_STARTED_AT = Date.UTC(2026, 11, 3, 18, 0, 0);

/** The versions every fixture RunDoc is stamped with (the W0 generator's; B's real contentHash replaces 'w0' in src). */
export const FIXTURE_VERSIONS: Readonly<DungeonVersions> = Object.freeze({ genVersion: 1, contentHash: 'w0', encounterVersion: 1 });

/**
 * A ProfileService `dungeon` option (app/profile/ProfileService.ts ExpeditionDungeon) over the authored fixture floors:
 * every seed and Descent gets authored floor `floor` (clamped to 1..3) with the inputs substituted, and the versions are
 * FIXTURE_VERSIONS (or `v`). C's profile tests use it so they do not move when B's generator lands.
 */
export function fixtureDungeon(v: DungeonVersions = FIXTURE_VERSIONS): { versions(): DungeonVersions; layout(runSeed: number, descent: number, floor: number): DungeonLayout } {
  return {
    versions: () => ({ ...v }),
    layout: (runSeed, descent, floor) => {
      const l = fixtureLayout(Math.max(1, Math.min(3, Math.floor(floor))) as FixtureFloor);
      return { ...l, runSeed: runSeed >>> 0, descent, genVersion: v.genVersion, contentHash: v.contentHash };
    },
  };
}

const carryMid: HeroCarry = { lifeFrac: 0.72, rage: 18, potions: 2, potionFill: 0.25, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 2.5, 0], powerCooldowns: {} };
const carryFull: HeroCarry = { lifeFrac: 1, rage: 0, potions: 3, potionFill: 0, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} };

function stats(o: Partial<ExpeditionStats>): ExpeditionStats {
  return {
    kills: 0, elites: 0, roomsCleared: 0, encountersCleared: 0, floorsCleared: 0, secretsFound: 0, chestsOpened: 0, deaths: 0,
    damageDealt: 0, damageTaken: 0, itemsByRarity: { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 },
    ash: 0, embers: 0, tears: 0, xp: 0, levels: 0, bestFindUid: null, floorSec: [], ...o,
  };
}

/** Mid floor 2 (see module doc); `deathInRoom`: the hero died in room 3 and rises at the entry. */
export function sampleRunDoc(o: { deathInRoom?: boolean } = {}): RunDoc {
  const heater = sampleInc2Item('heater');
  const bow = sampleInc2Item('huntingBow');
  const doc: RunDoc = {
    dungeonId: 'ossuary', genVersion: 1, contentHash: 'w0', encounterVersion: 1, presentation: 'chamber',
    runSeed: 0, run: 5, descent: 1, floor: 2, areaLevels: [2, 3, 4],
    rooms: {
      cleared: [0, 1, 8, 2, 9, 10], visited: [0, 1, 8, 12, 2, 9, 10, 3], chestsOpened: [1], fontsUsed: [], secretRevealed: true,
      killed: [], visits: [1, 2, 1, 1, 0, 0, 0, 0, 2, 1, 1, 0, 1],
    },
    current: { roomId: 3, fromDoor: 11, arrival: 'door', visit: 1, killedSpawns: [0, 2] },
    ground: [{ item: heater, x: 57.5, y: 9.5, roomId: 10 }, { item: bow, x: 20.5, y: 9.5, roomId: 8 }],
    carry: { ...carryMid, slotCooldowns: [...carryMid.slotCooldowns] as HeroCarry['slotCooldowns'], powerCooldowns: {} },
    stats: stats({
      kills: 41, elites: 2, roomsCleared: 19, encountersCleared: 8, floorsCleared: 1, secretsFound: 1, chestsOpened: 3,
      damageDealt: 5200, damageTaken: 610, itemsByRarity: { common: 6, magic: 4, rare: 1, legendary: 0, set: 0, mythic: 0 },
      ash: 64, embers: 1, xp: 980, levels: 1, bestFindUid: heater.uid, floorSec: [281.5, 162],
    }),
    floorStats: stats({
      kills: 15, elites: 1, roomsCleared: 6, encountersCleared: 3, secretsFound: 1, chestsOpened: 1, damageDealt: 2100,
      damageTaken: 240, itemsByRarity: { common: 2, magic: 1, rare: 1, legendary: 0, set: 0, mythic: 0 }, ash: 22, embers: 1,
      xp: 410, bestFindUid: heater.uid, floorSec: [0, 162],
    }),
    playSec: 443.5, startedAt: RUN_DOC_STARTED_AT,
  };
  if (!o.deathInRoom) return doc;
  doc.rooms.killed = [{ roomId: 3, spawns: [0, 2] }];
  doc.rooms.visits[0] = 2;
  doc.current = { roomId: 0, fromDoor: null, arrival: 'respawn', visit: 2, killedSpawns: [] };
  doc.carry = { ...carryFull, slotCooldowns: [0, 0, 0], powerCooldowns: {} };
  doc.stats.deaths = 1;
  doc.floorStats.deaths = 1;
  return doc;
}

/** Rest at floor 1's stairs: the checkpoint at floor 2's entry (Continue starts there). */
export function restRunDoc(): RunDoc {
  return {
    dungeonId: 'ossuary', genVersion: 1, contentHash: 'w0', encounterVersion: 1, presentation: 'chamber',
    runSeed: 0, run: 5, descent: 1, floor: 2, areaLevels: [2, 3, 4],
    rooms: { cleared: [], visited: [0], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [], visits: [1] },
    current: { roomId: 0, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] },
    ground: [],
    carry: { ...carryMid, slotCooldowns: [...carryMid.slotCooldowns] as HeroCarry['slotCooldowns'], powerCooldowns: {} },
    stats: stats({
      kills: 26, elites: 1, roomsCleared: 13, encountersCleared: 5, floorsCleared: 1, chestsOpened: 2, damageDealt: 3100,
      damageTaken: 370, itemsByRarity: { common: 4, magic: 3, rare: 0, legendary: 0, set: 0, mythic: 0 }, ash: 42, xp: 570,
      levels: 1, floorSec: [281.5],
    }),
    floorStats: stats({}),
    playSec: 281.5, startedAt: RUN_DOC_STARTED_AT,
  };
}
