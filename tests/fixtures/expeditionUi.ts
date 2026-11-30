/**
 * Expedition UI inputs (M2_PLAN §1.3 day-2 fixtures; SPEC §1.4, §7.2, §7.11): what F's ExpeditionSession builds and E's
 * Chapel / stairs / floor map / results screens draw, so both code against the same shapes from day 2. Seeded by the lead
 * at the Inc 2 W0 delta; OWNER AFTER W0: stream E (F's session must produce values that match these shapes).
 *
 *  - `sampleStairsSummary({ leftBehind, floor })`: the stairs of floor 1 (default) or 2; `leftBehind` Rare+ items left on
 *    the floor (default 0; > 0 → "Leave it?" first).
 *  - `sampleFloorMapInput(floor, { visited, secretRevealed })`: the floor map inputs on the authored floors
 *    (tests/fixtures/layouts); defaults: floor 2 mid-floor as in tests/fixtures/runDoc.ts sampleRunDoc.
 *  - `expeditionRunSummary(end)`: an expedition results summary ('gate' = floor 3 cleared at the sealed Vigil gate).
 */
import { OSSUARY_FLOORS, SEALED_GATE_TEXT } from '../../src/content/dungeons/ossuary/descents';
import type { ExpeditionStats } from '../../src/meta/types';
import type { ExpeditionResultView, FloorMapInput, RunSummary, StairsSummary } from '../../src/ui/types';
import { fixtureLayout, type FixtureFloor } from './layouts';
import { sampleInc2Item } from './items/sampleInc2';

function stats(o: Partial<ExpeditionStats>): ExpeditionStats {
  return {
    kills: 0, elites: 0, roomsCleared: 0, encountersCleared: 0, floorsCleared: 0, secretsFound: 0, chestsOpened: 0, deaths: 0,
    damageDealt: 0, damageTaken: 0, itemsByRarity: { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 },
    ash: 0, embers: 0, tears: 0, xp: 0, levels: 0, bestFindUid: null, floorSec: [], ...o,
  };
}

/** The stairs summary of floor 1 or 2 of Descent I (see module doc). */
export function sampleStairsSummary(o: { leftBehind?: number; floor?: 1 | 2 } = {}): StairsSummary {
  const floor = o.floor ?? 1;
  const best = sampleInc2Item('armingSword');
  const rare = sampleInc2Item('heater');
  const left = Array.from({ length: o.leftBehind ?? 0 }, (_, k) => ({ uid: `${rare.uid.slice(0, 12)}l${k}`, rarity: 'rare' as const, name: 'Heater', roomId: 10 + k }));
  return {
    descent: 1, floor, floors: 3, floorName: OSSUARY_FLOORS[floor - 1].name, timeSec: floor === 1 ? 281.5 : 296,
    stats: stats({
      kills: 26, elites: 1, roomsCleared: 13, encountersCleared: 5, chestsOpened: 2, damageDealt: 3100, damageTaken: 370,
      itemsByRarity: { common: 4, magic: 3, rare: 0, legendary: 0, set: 0, mythic: 0 }, ash: 42, xp: 570, levels: 1,
      bestFindUid: best.uid, floorSec: [281.5],
    }),
    spoils: {
      items: [{ uid: best.uid, rarity: 'magic', name: 'Smouldering Arming Sword of the Flurry', upgrade: true }],
      currency: { ash: 42 }, xp: 570, levelsGained: 1, bestFindUid: best.uid,
    },
    leftBehind: left,
  };
}

/** Floor map inputs on an authored floor (see module doc). */
export function sampleFloorMapInput(floor: FixtureFloor = 2, o: { visited?: number[]; secretRevealed?: boolean } = {}): FloorMapInput {
  const layout = fixtureLayout(floor);
  const visited = o.visited ?? (floor === 2 ? [0, 1, 8, 12, 2, 9, 10, 3] : [layout.entry]);
  const current = visited[visited.length - 1];
  return {
    layout, floorName: OSSUARY_FLOORS[floor - 1].name, currentRoomId: current, visited,
    cleared: visited.filter((id) => id !== current && id !== layout.secret.roomId),
    secretRevealed: o.secretRevealed ?? floor === 2,
    groundRare: floor === 2 ? [{ roomId: 10, rarity: 'rare' }] : [],
  };
}

/** An expedition's results summary (SPEC §7.11): 'gate' (floor 3 at the sealed Vigil gate), 'victory' (Inc 3) or 'abandoned'. */
export function expeditionRunSummary(end: ExpeditionResultView['end'] = 'gate'): RunSummary {
  const floors = end === 'abandoned' ? 2 : 3;
  const expedition: ExpeditionResultView = {
    descent: 1, floorReached: floors, floors: 3, roomsCleared: end === 'abandoned' ? 19 : 37, encountersCleared: end === 'abandoned' ? 8 : 16,
    deaths: 1, end, unlockedDescent: end === 'gate' ? 2 : null, gateText: end === 'gate' ? SEALED_GATE_TEXT : null,
    floorSec: end === 'abandoned' ? [281.5, 162] : [281.5, 296, 334],
  };
  return {
    outcome: end === 'abandoned' ? 'defeat' : 'victory', wave: floors, totalWaves: 3, timeSec: expedition.floorSec.reduce((a, b) => a + b, 0),
    kills: end === 'abandoned' ? 41 : 92, damageDealt: 11800, damageTaken: 1450, highestHit: 96, potionsUsed: 5, dodges: 31,
    tier: 'hollow', newRecord: false, kind: 'expedition', runId: 'expedition-w0-fixture', areaLevel: 4, encountersCleared: expedition.encountersCleared,
    spoils: { items: [], currency: { ash: 131, embers: 2 }, xp: 1720, levelsGained: 2, bestFindUid: null },
    expedition,
  };
}
