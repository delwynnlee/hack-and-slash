/**
 * Item determinism and uid uniqueness (SPEC §2.7, §12.3 `item-determinism`): the same source key and ledger give
 * the same items byte for byte; 10⁶ distinct keys give 10⁶ distinct uids; the items of every multi-item drop
 * (elite, chest, secret, Vigil) have distinct uids; `ledger.attempt` never changes a drop; rolling never draws
 * any shared stream (Math.random untouched).
 */
import { describe, expect, it, vi } from 'vitest';
import { hashString64 } from '../src/core/rng';
import { itemUid, rollDrops } from '../src/sim/loot/drops';
import { createLedger } from '../src/sim/loot/ledger';
import type { Drop, DropRef, LootRollCtx } from '../src/sim/loot/types';

const ctx = (o: Partial<LootRollCtx> = {}): LootRollCtx => ({
  areaId: 'ossuary', areaLevel: 8, descent: 2, floor: 2, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
  playSec: 1800, heroLevel: 8, tf: 0.2, loadout: { weaponHands: 2, offhand: null, slotsEmpty: ['helm'], slotsCommon: ['weapon'] }, ...o,
});
const ref = (kind: DropRef['kind'], key: string): DropRef => ({ kind, key, pos: { x: 3, y: 4 }, roomId: 2, descent: 2 });

describe('same key → same JSON', () => {
  it('two fresh ledgers of one seed roll identical drops for every source kind', () => {
    for (const kind of ['kill', 'elite', 'chest', 'urn', 'secret', 'boss'] as const) {
      for (let k = 0; k < 50; k++) {
        const a: Drop[] = [], b: Drop[] = [];
        const la = createLedger(77), lb = createLedger(77);
        la.run = lb.run = 3;
        rollDrops(ref(kind, `o:3:d2:f2:r${k}:s${k}`), ctx(), la, a);
        rollDrops(ref(kind, `o:3:d2:f2:r${k}:s${k}`), ctx(), lb, b);
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        expect(JSON.stringify(la)).toBe(JSON.stringify(lb));
      }
    }
  });

  it('the death attempt never enters a loot key; the run and the seed do', () => {
    const roll = (seed: number, run: number, attempt: number): string => {
      const l = createLedger(seed); l.run = run; l.attempt = attempt;
      const out: Drop[] = [];
      for (let k = 0; k < 20; k++) rollDrops(ref('elite', `o:${run}:d2:f2:r${k}:s1`), ctx(), l, out);
      return JSON.stringify(out);
    };
    expect(roll(5, 1, 0)).toBe(roll(5, 1, 3));
    expect(roll(5, 1, 0)).not.toBe(roll(5, 2, 0));
    expect(roll(5, 1, 0)).not.toBe(roll(6, 1, 0));
  });

  it('rolling never calls Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    const out: Drop[] = [];
    const l = createLedger(1);
    for (let k = 0; k < 200; k++) rollDrops(ref('chest', `o:1:d2:f2:r${k}:chest1`), ctx(), l, out);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('uids (hashString64(ledger.seed + ":" + ref.key + ":" + rollIndex), SPEC §2.7 r2.3)', () => {
  it('10⁶ distinct keys give 10⁶ distinct uids, all 14 chars of [0-9a-z]', () => {
    const seen = new Set<string>();
    for (let r = 0; r < 1000; r++) {
      for (let s = 0; s < 1000; s++) {
        const uid = hashString64(`o:${r}:d1:f2:r9:s${s}:0`);
        seen.add(uid);
      }
    }
    expect(seen.size).toBe(1_000_000);
    expect(hashString64('cy:3:p2:e4:0')).toMatch(/^[0-9a-z]{14}$/);
  });

  it('the items of every multi-item drop have distinct uids, and uid = itemUid(seed, key, rollIndex)', () => {
    const l = createLedger(9);
    for (const kind of ['elite', 'chest', 'secret', 'boss'] as const) {
      for (let k = 0; k < 200; k++) {
        const key = `o:1:d${1 + (k % 5)}:f3:r${k}:${kind}`;
        const out: Drop[] = [];
        rollDrops({ ...ref(kind, key), descent: 1 + (k % 5) }, ctx({ descent: 1 + (k % 5) }), l, out);
        const uids = out.flatMap((d) => (d.kind === 'item' ? [d.item.uid] : []));
        expect(new Set(uids).size).toBe(uids.length);
        uids.forEach((u, i) => expect(u).toBe(itemUid(l.seed, key, i)));
        if (kind === 'secret') expect(uids).toHaveLength(2);
        if (kind === 'boss') expect(uids.length).toBeGreaterThanOrEqual(4);
      }
    }
  });
});
