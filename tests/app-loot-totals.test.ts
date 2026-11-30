/**
 * LootTotals (src/app/session/lootTotals.ts; QA Q9): report v3's Loot section over every world of a session. Every
 * LootStats counter adds up (nested records by key, keys missing on one side created), the drop→pickup samples are
 * appended and keep the most recent DROP_SAMPLES_MAX, a world is folded once, and the live world is read unless folded.
 * The session wiring (four chamber worlds, a death, the rise) is pinned in app-report-inc2.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { addLootStats, DROP_SAMPLES_MAX, LootTotals } from '../src/app/session/lootTotals';
import { ossuarySecretKey } from '../src/sim/dungeon/keys';
import { emptyRollReport } from '../src/sim/loot/drops';
import { createLedger } from '../src/sim/loot/ledger';
import { dropFrom, installLoot, lootStats } from '../src/sim/loot/runtime';
import { emptyLootStats, type LootStats } from '../src/sim/loot/state';
import type { LootContext } from '../src/sim/loot/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';

/** Every numeric leaf of `t` set to `n`, every array to `[n]` (a LootStats with no counter left at 0). */
function filled(n: number): LootStats {
  const st = emptyLootStats(emptyRollReport());
  st.bySource.kill = { sources: 0, items: { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 }, ash: 0, embers: 0, tears: 0 };
  const fill = (t: Record<string, unknown>): void => {
    for (const k of Object.keys(t)) {
      const v = t[k];
      if (typeof v === 'number') t[k] = n;
      else if (Array.isArray(v)) t[k] = [n];
      else if (v && typeof v === 'object') fill(v as Record<string, unknown>);
    }
  };
  fill(st as unknown as Record<string, unknown>);
  return st;
}

/** Every numeric leaf of `t` with its path. */
function leaves(t: unknown, path = ''): [string, number][] {
  if (typeof t === 'number') return [[path, t]];
  if (Array.isArray(t)) return [[`${path}.length`, t.length]];
  if (t && typeof t === 'object') return Object.entries(t).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  return [];
}

const OSS: LootContext = { areaId: 'ossuary', areaLevel: 4, descent: 1, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false };

function lootWorld(seed: number) {
  const { w, hero } = makeDungeonWorld({ seed });
  installLoot(w, { ledger: createLedger(42 + seed), ctx: OSS, sink: new FakeLootSink(40), filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup: false });
  const at = { x: hero!.pos.x + 8, y: hero!.pos.y };
  return { w, roll: (k: number) => dropFrom(w, { kind: 'secret', key: ossuarySecretKey(k, 1, 1), pos: at, roomId: 0 }) };
}

describe('addLootStats', () => {
  it('adds every counter of LootStats (none skipped), creates missing keys, never aliases the source', () => {
    const into = filled(1);
    const from = filled(2);
    from.bySource.chest = { sources: 5, items: { common: 1, magic: 2, rare: 3, legendary: 0, set: 0, mythic: 0 }, ash: 7, embers: 1, tears: 0 };
    addLootStats(into, from);
    for (const [path, v] of leaves(into)) {
      if (path.startsWith('bySource.chest')) continue;
      expect([path, v]).toEqual([path, path.endsWith('.length') ? 2 : 3]);
    }
    expect(into.bySource.chest).toEqual(from.bySource.chest);
    expect(into.bySource.chest).not.toBe(from.bySource.chest);
    expect(into.dropToPickupSec).toEqual([1, 2]);
    expect(leaves(from).filter(([p]) => !p.startsWith('bySource.chest')).every(([p, v]) => v === (p.endsWith('.length') ? 1 : 2))).toBe(true);
  });

  it('the drop→pickup samples keep the most recent DROP_SAMPLES_MAX', () => {
    const into = emptyLootStats(emptyRollReport());
    const a = emptyLootStats(emptyRollReport());
    a.dropToPickupSec = Array.from({ length: 200 }, (_, i) => i);
    const b = emptyLootStats(emptyRollReport());
    b.dropToPickupSec = Array.from({ length: 100 }, (_, i) => 1000 + i);
    addLootStats(into, a);
    addLootStats(into, b);
    expect(into.dropToPickupSec).toHaveLength(DROP_SAMPLES_MAX);
    expect(into.dropToPickupSec[0]).toBe(300 - DROP_SAMPLES_MAX);
    expect(into.dropToPickupSec.at(-1)).toBe(1099);
  });
});

describe('LootTotals', () => {
  it('folds each world once, reads the live world unless folded, and a folded world\'s later rolls do not count', () => {
    const t = new LootTotals();
    const a = lootWorld(1);
    const b = lootWorld(2);
    a.roll(1);
    a.roll(2);
    b.roll(3);
    expect(t.with(a.w).bySource.secret.sources).toBe(2);
    t.fold(a.w);
    t.fold(a.w);
    expect(t.with(null).bySource.secret.sources).toBe(2);
    expect(t.with(a.w).bySource.secret.sources).toBe(2);   // the live world folded already: counted once
    expect(t.with(b.w).bySource.secret.sources).toBe(3);
    a.roll(4);   // after its fold (a death's fall): not counted
    expect(lootStats(a.w)!.bySource.secret.sources).toBe(3);
    t.fold(b.w);
    const out = t.with(b.w);
    expect(out.bySource.secret.sources).toBe(3);
    expect(out.roll.rolls).toBe(lootStats(b.w)!.roll.rolls + 4);   // the secret row rolls 2 items per source
    // A fresh object each read: the report cannot change the totals.
    out.bySource.secret.sources = 99;
    expect(t.with(null).bySource.secret.sources).toBe(3);
    // A world without loot (the lab) adds nothing.
    t.fold(makeDungeonWorld({ seed: 3 }).w);
    expect(t.with(null).bySource.secret.sources).toBe(3);
  });
});
