/**
 * Treasure Find (SPEC §4.4; GAME_BALANCE §8.3): TF_eff(r) = K_r (1 − e^(−TF/K_r)) matches the doc table; TF
 * raises only the rarity checks — never item quantity, the pity counter, the anchors, the first-kill
 * guarantees or currency (one test each). Glyph drops arrive in Inc 4 (their TF test lands with them).
 */
import { describe, expect, it } from 'vitest';
import { SOURCES } from '../src/content/loot/sources';
import { rarityChances, tfEff } from '../src/sim/loot/cascade';
import { rollDrops } from '../src/sim/loot/drops';
import { createLedger, drawAnchorTimes } from '../src/sim/loot/ledger';
import type { Drop, DropRef, LootRollCtx } from '../src/sim/loot/types';

const ctx = (tf: number, o: Partial<LootRollCtx> = {}): LootRollCtx => ({
  areaId: 'ossuary', areaLevel: 8, descent: 2, floor: 2, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
  playSec: 3600, heroLevel: 8, tf, loadout: { weaponHands: 1, offhand: null, slotsEmpty: [], slotsCommon: [] }, ...o,
});

/** GAME_BALANCE §8.3 table (percent bonus; Legendary/Set share a column). */
const TABLE: [number, number, number, number, number][] = [
  [0.25, 24, 24, 23, 21], [0.5, 47, 45, 43, 36], [1, 88, 82, 73, 55], [2, 157, 138, 110, 70], [3, 211, 175, 130, 74],
];

describe('TF_eff (GAME_BALANCE §8.3 table, ±1 %)', () => {
  for (const [tf, magic, rare, leg, myth] of TABLE) {
    it(`raw TF ${tf * 100} %`, () => {
      expect(Math.abs(tfEff('magic', tf) * 100 - magic)).toBeLessThanOrEqual(1);
      expect(Math.abs(tfEff('rare', tf) * 100 - rare)).toBeLessThanOrEqual(1);
      expect(Math.abs(tfEff('legendary', tf) * 100 - leg)).toBeLessThanOrEqual(1);
      expect(Math.abs(tfEff('set', tf) * 100 - leg)).toBeLessThanOrEqual(1);
      expect(Math.abs(tfEff('mythic', tf) * 100 - myth)).toBeLessThanOrEqual(1);
    });
  }
  it('asymptotic caps +400 / +250 / +150 / +75 %; TF 0 or negative adds nothing', () => {
    expect(tfEff('magic', 1e6)).toBeCloseTo(4, 6);
    expect(tfEff('rare', 1e6)).toBeCloseTo(2.5, 6);
    expect(tfEff('legendary', 1e6)).toBeCloseTo(1.5, 6);
    expect(tfEff('mythic', 1e6)).toBeCloseTo(0.75, 6);
    expect(tfEff('rare', 0)).toBe(0);
    expect(tfEff('rare', -1)).toBe(0);
  });
  it('the cascade uses it: Rare chance × (1 + TF_eff)', () => {
    const l = createLedger(1);
    expect(rarityChances(ctx(1), SOURCES.elite, l).rare).toBeCloseTo(0.05 * 2.5 * (1 + tfEff('rare', 1)), 12);
  });
});

/** Roll many keys with two TF values; return the per-key structure that TF must not change. */
function compare(kind: DropRef['kind'], extra: Partial<LootRollCtx> = {}, n = 400): { a: Drop[][]; b: Drop[][]; la: ReturnType<typeof createLedger>; lb: ReturnType<typeof createLedger> } {
  const la = createLedger(31), lb = createLedger(31);
  const a: Drop[][] = [], b: Drop[][] = [];
  for (let k = 0; k < n; k++) {
    const r: DropRef = { kind, key: `o:1:d2:f2:r${k}:${kind}${k}`, pos: { x: 0, y: 0 }, roomId: k, descent: 2 };
    const oa: Drop[] = [], ob: Drop[] = [];
    rollDrops(r, ctx(0, extra), la, oa);
    rollDrops(r, ctx(3, extra), lb, ob);
    a.push(oa); b.push(ob);
  }
  return { a, b, la, lb };
}

describe('TF touches nothing else (SPEC §4.4)', () => {
  it('quantity: identical item counts per source with TF 0 and TF 300 %', () => {
    for (const kind of ['kill', 'elite', 'chest', 'secret'] as const) {
      const { a, b } = compare(kind);
      expect(a.map((d) => d.filter((x) => x.kind === 'item').length)).toEqual(b.map((d) => d.filter((x) => x.kind === 'item').length));
    }
  });

  it('pity: rollsSinceLegendary advances by the same item count below the Legendary area gate', () => {
    const { la, lb } = compare('elite', { areaLevel: 2, playSec: 0 });
    expect(la.rollsSinceLegendary).toBe(lb.rollsSinceLegendary);
    expect(la.rollsSinceLegendary).toBeGreaterThan(0);
  });

  it('anchors: the anchor times come from the seed only; the Legendary anchor fires on the same roll', () => {
    expect(drawAnchorTimes(31)).toEqual({ rareAnchorAtSec: createLedger(31).rareAnchorAtSec, legendaryAnchorAtSec: createLedger(31).legendaryAnchorAtSec });
    const run = (tf: number): string => {
      const l = createLedger(31);
      l.legendaryAnchorAtSec = 100;
      const out: Drop[] = [];
      rollDrops({ kind: 'elite', key: 'o:1:d1:f2:r3:s1', pos: { x: 0, y: 0 }, roomId: 3 }, ctx(tf, { playSec: 200, areaLevel: 3, descent: 1 }), l, out, { pool: 'inc3', anchors: true });
      const first = out[0];
      return first.kind === 'item' ? `${first.item.rarity}:${first.item.namedId}` : '';
    };
    expect(run(0)).toBe(run(3));
    expect(run(0).startsWith('legendary:')).toBe(true);
  });

  it('first-kill guarantee: the Vigil bonus roll count and Tears are the same with TF', () => {
    const { a, b } = compare('boss', { areaLevel: 8 }, 3);
    expect(a.map((d) => d.filter((x) => x.kind === 'item').length)).toEqual(b.map((d) => d.filter((x) => x.kind === 'item').length));
    expect(a[0].filter((x) => x.kind === 'currency')).toEqual(b[0].filter((x) => x.kind === 'currency'));
  });

  it('currency: identical Ash and Embers per source', () => {
    for (const kind of ['kill', 'elite', 'chest', 'urn', 'secret'] as const) {
      const { a, b } = compare(kind);
      expect(a.map((d) => d.filter((x) => x.kind === 'currency'))).toEqual(b.map((d) => d.filter((x) => x.kind === 'currency')));
    }
  });
});
