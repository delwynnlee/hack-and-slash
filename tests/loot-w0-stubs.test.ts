/**
 * W0 stub expectations of stream A's loot runtime (M2_PLAN §2.4; SPEC §2.9, §4.2). Seeded by the lead at W0;
 * OWNER: stream A. When the runtime, `rollDrops` or `createLedger` become real, replace these with the real
 * suites (`loot-runtime`, `loot-roll`, …).
 */
import { describe, expect, it } from 'vitest';
import { createArenaMap } from '../src/sim/arena';
import { rollDrops } from '../src/sim/loot/drops';
import { createLedger } from '../src/sim/loot/ledger';
import { installLoot, lootLedger, lootView, updateLoot } from '../src/sim/loot/runtime';
import type { Drop } from '../src/sim/loot/types';
import { emptyIntent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { FakeLootSink } from './helpers/fakeLootSink';

describe('sim/loot W0 stubs (A)', () => {
  it('no runtime, no rolls, ledger untouched', () => {
    const w = new World(createArenaMap(), 1);
    const ledger = createLedger(42);
    const before = JSON.stringify(ledger);
    installLoot(w, { ledger, ctx: { areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: true }, sink: new FakeLootSink(), filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup: true });
    updateLoot(w, emptyIntent());
    expect(lootView(w)).toBeNull();
    expect(lootLedger(w)).toBeNull();
    const out: Drop[] = [];
    rollDrops({ kind: 'kill', key: 'cy:1:p1:e1', pos: { x: 1, y: 1 }, roomId: 0 }, { areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: true, playSec: 10, heroLevel: 1, tf: 0, loadout: { weaponHands: 2, offhand: null, slotsEmpty: [] } }, ledger, out);
    expect(out).toEqual([]);
    expect(JSON.stringify(ledger)).toBe(before);
  });

  it('createLedger stub: run 0, anchors never reached (finite, survives JSON)', () => {
    const ledger = createLedger(42);
    expect(ledger).toMatchObject({ seed: 42, run: 0, attempt: 0, rolledKeys: [] });
    expect(ledger.rareAnchorAtSec).toBe(1e9);
    expect(JSON.parse(JSON.stringify(ledger)).rareAnchorAtSec).toBe(1e9);
  });
});
