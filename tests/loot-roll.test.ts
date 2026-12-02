/**
 * Rarity cascade χ² (SPEC §4.3, §12.3; M2_PLAN §2.7 C2 part): 100 k rolls per source on the real keyed loot
 * streams, pinned seeds, fixed tolerances (deterministic). Area 40 with the explicit pool override
 * (pool 'inc3', every gate open, Set folded into Common) against GAME_BALANCE §8.2's per-item table; M2 areas
 * against the M2 rules (area, played-time and Ossuary gates; source floors). Plus: `rollDrops` makes exactly the
 * decision the cascade makes, keys roll once, and the gates hold end to end.
 */
import { describe, expect, it } from 'vitest';
import { Rng, hash32, hashString } from '../src/core/rng';
import { LEGENDARY_MIN_PLAY_SEC } from '../src/content/loot/rules';
import { SOURCES } from '../src/content/loot/sources';
import type { RollingSource } from '../src/content/loot/sources';
import { cascadeProbabilities, namedPool, rarityChances, rareMinArea, rollRarity } from '../src/sim/loot/cascade';
import type { CascadeOpts } from '../src/sim/loot/cascade';
import { pickNamed, rollDrops } from '../src/sim/loot/drops';
import { createLedger } from '../src/sim/loot/ledger';
import { baseDef } from '../src/sim/items/catalog';
import type { Drop, LootRollCtx } from '../src/sim/loot/types';
import type { Rarity } from '../src/sim/items/types';

const N = 100_000;
const SEED = 20261128;
const RARITIES = ['common', 'magic', 'rare', 'legendary', 'mythic'] as const;
type R5 = (typeof RARITIES)[number];

const ctxOf = (o: Partial<LootRollCtx> = {}): LootRollCtx => ({
  areaId: 'ossuary', areaLevel: 40, descent: 5, floor: 3, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
  playSec: 3 * 3600, heroLevel: 20, tf: 0, loadout: { weaponHands: 2, offhand: null, slotsEmpty: [], slotsCommon: [] }, ...o,
});

/** Counts of N cascade decisions on the real per-item streams (rollIndex 0 of N distinct source keys). */
function sample(kind: RollingSource, ctx: LootRollCtx, opts: CascadeOpts): Record<R5, number> {
  const ledger = createLedger(SEED);
  const chances = rarityChances(ctx, SOURCES[kind], ledger, opts);
  const out: Record<R5, number> = { common: 0, magic: 0, rare: 0, legendary: 0, mythic: 0 };
  for (let k = 0; k < N; k++) {
    const rng = new Rng(hash32(ledger.seed, ledger.run, hashString(`o:0:${kind}:s${k}`), 0));
    out[rollRarity(rng, chances) as R5]++;
  }
  return out;
}

/** Pearson χ² over the categories with expected count ≥ 5 (others must be 0 when expected is 0). */
function chi2(obs: Record<R5, number>, p: Record<R5, number>): { chi2: number; df: number } {
  let c = 0, df = -1;
  for (const r of RARITIES) {
    const e = p[r] * N;
    if (e === 0) { expect(obs[r], `${r} expected 0`).toBe(0); continue; }
    c += (obs[r] - e) ** 2 / e;
    df++;
  }
  return { chi2: c, df };
}
/** χ² critical values at p = 0.001. */
const CRIT: Record<number, number> = { 1: 10.83, 2: 13.82, 3: 16.27, 4: 18.47 };

/** GAME_BALANCE §8.2 "Resulting per-item probabilities, area 40, TF 0" (percent), Set folded into Common. */
const DOC_TABLE: Record<'kill' | 'elite' | 'chest', Record<R5, number>> = {
  kill: { common: 68.9 + 0.26, magic: 25.5, rare: 4.97, legendary: 0.32, mythic: 0.045 },
  elite: { common: 51.1 + 0.77, magic: 34.8, rare: 12.3, legendary: 0.96, mythic: 0.135 },
  chest: { common: 66.9 + 0.39, magic: 24.7, rare: 7.43, legendary: 0.48, mythic: 0.068 },
};
/** Rounding of the doc table (one decimal for Common / Magic / Rare ≥ 10 %, else 2–3 decimals). */
const DOC_TOL: Record<R5, number> = { common: 0.07, magic: 0.06, rare: 0.06, legendary: 0.006, mythic: 0.0006 };

const AREA40: CascadeOpts = { pool: 'inc3', gatesOpen: true, foldSet: true };

describe('area 40, explicit pool override: GAME_BALANCE §8.2 per-item probabilities', () => {
  for (const kind of ['kill', 'elite', 'chest'] as const) {
    it(`${kind}: analytic cascade = the doc table; χ² of 100 k rolls`, () => {
      const ctx = ctxOf();
      const p = cascadeProbabilities(rarityChances(ctx, SOURCES[kind], createLedger(SEED), AREA40)) as Record<R5, number>;
      for (const r of RARITIES) expect(Math.abs(p[r] * 100 - DOC_TABLE[kind][r]), `${kind} ${r}: ${(p[r] * 100).toFixed(4)} vs ${DOC_TABLE[kind][r]}`).toBeLessThanOrEqual(DOC_TOL[r]);
      const { chi2: c, df } = chi2(sample(kind, ctx, AREA40), p);
      expect(df).toBe(4);
      expect(c).toBeLessThan(CRIT[df]);
    });
  }

  it('the Vigil (M2 mini-boss multipliers 1 / 2.5 / 8 / 10, SPEC §4.1): χ² against the M2 cascade', () => {
    const ctx = ctxOf({ descent: 5 });
    const p = cascadeProbabilities(rarityChances(ctx, SOURCES.boss, createLedger(SEED), { pool: 'inc3', gatesOpen: true })) as Record<R5, number>;
    expect(p.legendary).toBeCloseTo((1 - 0.0045) * 0.0256, 6);
    const { chi2: c, df } = chi2(sample('boss', ctx, { pool: 'inc3', gatesOpen: true }), p);
    expect(c).toBeLessThan(CRIT[df]);
  });
});

describe('M2 areas (SPEC §4.3 gates; default pool inc1)', () => {
  it('courtyard area 2: Common / Magic only (no Rare below area 4, never Legendary or Mythic)', () => {
    const ctx = ctxOf({ areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, playSec: 3600 });
    for (const kind of ['kill', 'elite', 'chest', 'urn'] as const) {
      const p = cascadeProbabilities(rarityChances(ctx, SOURCES[kind], createLedger(SEED))) as Record<R5, number>;
      expect(p.rare + p.legendary + p.mythic).toBe(0);
      const { chi2: c, df } = chi2(sample(kind, ctx, {}), p);
      expect(df).toBe(1);
      expect(c).toBeLessThan(CRIT[df]);
    }
  });

  it('courtyard area 4 ("the ash ripens"): Rares appear; still no Legendary', () => {
    const ctx = ctxOf({ areaId: 'courtyard', areaLevel: 4, descent: 0, floor: 1, playSec: 5 * 3600 });
    const p = cascadeProbabilities(rarityChances(ctx, SOURCES.elite, createLedger(SEED))) as Record<R5, number>;
    expect(p.rare).toBeCloseTo(0.125, 10);
    expect(p.legendary + p.mythic).toBe(0);
    const { chi2: c, df } = chi2(sample('elite', ctx, {}), p);
    expect(df).toBe(2);
    expect(c).toBeLessThan(CRIT[df]);
  });

  it('Ossuary area 6 with pool inc3: no Legendary before LEGENDARY_MIN_PLAY_SEC (25 min since the Inc 3 tuning), then the Legendary check runs; no Mythic below 16', () => {
    expect(LEGENDARY_MIN_PLAY_SEC).toBe(25 * 60);
    const early = rarityChances(ctxOf({ areaLevel: 6, playSec: LEGENDARY_MIN_PLAY_SEC - 60 }), SOURCES.chest, createLedger(SEED), { pool: 'inc3' });
    expect(early.legendary).toBe(0);
    const late = ctxOf({ areaLevel: 6, playSec: LEGENDARY_MIN_PLAY_SEC + 60 });
    const ch = rarityChances(late, SOURCES.chest, createLedger(SEED), { pool: 'inc3' });
    expect(ch.legendary).toBeCloseTo(0.0032 * 1.5, 12);
    expect(ch.mythic).toBe(0);
    const p = cascadeProbabilities(ch) as Record<R5, number>;
    const { chi2: c, df } = chi2(sample('chest', late, { pool: 'inc3' }), p);
    expect(df).toBe(3);
    expect(c).toBeLessThan(CRIT[df]);
  });

  it('the inc1 pool has no named item: the Legendary and Mythic checks are skipped even at area 40', () => {
    const ch = rarityChances(ctxOf(), SOURCES.boss, createLedger(SEED), { pool: 'inc1' });
    expect(ch.legendary).toBe(0);
    expect(ch.mythic).toBe(0);
  });

  it('caps: Magic ≤ 0.7, others ≤ 0.5 (with a large TF)', () => {
    const ch = rarityChances(ctxOf({ tf: 50 }), SOURCES.boss, createLedger(SEED), { pool: 'inc3', gatesOpen: true });
    expect(ch.magic).toBeLessThanOrEqual(0.7);
    expect(ch.rare).toBeLessThanOrEqual(0.5);
  });
});

describe('rollDrops end to end', () => {
  const kill = (k: number) => ({ kind: 'kill' as const, key: `cy:1:p1:e${k}`, pos: { x: 0, y: 0 }, roomId: 0 });

  it('makes exactly the cascade decision of its keyed stream (rollIndex 0)', () => {
    const ctx = ctxOf({ areaId: 'courtyard', areaLevel: 4, descent: 0, floor: 1 });
    const ledger = createLedger(SEED);
    const chances = rarityChances(ctx, SOURCES.elite, ledger);
    for (let k = 0; k < 2000; k++) {
      const ref = { kind: 'elite' as const, key: `cy:1:p${k}:e0`, pos: { x: 0, y: 0 }, roomId: 0 };
      const out: Drop[] = [];
      const expected = rollRarity(new Rng(hash32(ledger.seed, ledger.run, hashString(ref.key), 0)), chances);
      rollDrops(ref, ctx, ledger, out);
      const first = out.find((d) => d.kind === 'item');
      expect(first && first.kind === 'item' ? first.item.rarity : null).toBe(expected);
    }
  });

  it('a key rolls once: the second call changes nothing', () => {
    const ctx = ctxOf({ areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1 });
    const ledger = createLedger(SEED);
    const a: Drop[] = [];
    rollDrops({ kind: 'elite', key: 'cy:1:p2:e4', pos: { x: 0, y: 0 }, roomId: 0 }, ctx, ledger, a);
    const snap = JSON.stringify(ledger);
    const b: Drop[] = [];
    rollDrops({ kind: 'elite', key: 'cy:1:p2:e4', pos: { x: 0, y: 0 }, roomId: 0 }, ctx, ledger, b);
    expect(b).toEqual([]);
    expect(JSON.stringify(ledger)).toBe(snap);
    expect(ledger.rolledKeys).toEqual(['cy:1:p2:e4']);
  });

  it('kills drop an item with 8 %, Ash with 25 % (U{1, 1 + floor(a/4)}); never a Rare at area 2', () => {
    const ctx = ctxOf({ areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1 });
    const ledger = createLedger(SEED);
    let items = 0, ash = 0, rares = 0;
    const M = 20_000;
    for (let k = 0; k < M; k++) {
      const out: Drop[] = [];
      rollDrops(kill(k), ctx, ledger, out);
      ledger.rolledKeys.length = 0;
      for (const d of out) {
        if (d.kind === 'item') { items++; if (d.item.rarity !== 'common' && d.item.rarity !== 'magic') rares++; }
        if (d.kind === 'currency') { ash++; expect(d.amount).toBe(1); }
      }
    }
    expect(Math.abs(items / M - 0.08)).toBeLessThan(0.006);
    expect(Math.abs(ash / M - 0.25)).toBeLessThan(0.01);
    expect(rares).toBe(0);
  });

  it('floors: the secret reliquary and the Vigil never drop a Common; the first-runs urn is Magic', () => {
    const ledger = createLedger(SEED);
    for (let k = 0; k < 300; k++) {
      const out: Drop[] = [];
      rollDrops({ kind: 'secret', key: `o:1:d1:f2:r${k}:secret`, pos: { x: 0, y: 0 }, roomId: k }, ctxOf({ areaLevel: 3 }), ledger, out);
      const urn: Drop[] = [];
      rollDrops({ kind: 'urn', key: `cy:${k}:urn`, pos: { x: 0, y: 0 }, roomId: 0 }, ctxOf({ areaId: 'courtyard', areaLevel: 2, firstRuns: true }), ledger, urn);
      for (const d of [...out, ...urn]) if (d.kind === 'item') expect(d.item.rarity).not.toBe('common');
    }
  });

  it('opening urn, first 5 runs (SPEC §1.3): always Magic or better, for a slot that is empty or holds a Common', () => {
    const ledger = createLedger(SEED);
    // Every slot holds a Magic except the helm (empty) and the gloves (a Common): the urn item is a helm or gloves.
    const loadout = { weaponHands: 1 as const, offhand: 'shield' as const, slotsEmpty: ['helm' as const], slotsCommon: ['gloves' as const] };
    const seen = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const out: Drop[] = [];
      rollDrops({ kind: 'urn', key: `cy:${k}:urn`, pos: { x: 0, y: 0 }, roomId: 0 }, ctxOf({ areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, firstRuns: true, loadout }), ledger, out);
      const items = out.filter((d) => d.kind === 'item');
      expect(items).toHaveLength(1);
      const it0 = items[0];
      if (it0.kind !== 'item') continue;
      expect(it0.item.rarity).toBe('magic');
      expect(it0.item.itemLevel).toBe(3);
      seen.add(baseDef(it0.item.baseId)!.slot);
    }
    expect([...seen].sort()).toEqual(['gloves', 'helm']);
    // The starter loadout (a Common two-hander, everything else empty): any slot but the off-hand.
    const starter = { weaponHands: 2 as const, offhand: null, slotsEmpty: ['offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'] as const, slotsCommon: ['weapon'] as const };
    const slots = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const out: Drop[] = [];
      rollDrops({ kind: 'urn', key: `cy:s${k}:urn`, pos: { x: 0, y: 0 }, roomId: 0 }, ctxOf({ areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, firstRuns: true, loadout: starter }), ledger, out);
      for (const d of out) if (d.kind === 'item') { expect(d.item.rarity).toBe('magic'); slots.add(baseDef(d.item.baseId)!.slot); }
    }
    expect(slots.has('offhand')).toBe(false);
    expect(slots.has('weapon') && slots.has('ring') && slots.has('helm')).toBe(true);
  });

  it('opening urn after the first 5 runs: an ordinary chest-row roll (Commons appear, any slot)', () => {
    const ledger = createLedger(SEED);
    const loadout = { weaponHands: 2 as const, offhand: null, slotsEmpty: ['helm' as const], slotsCommon: [] };
    let commons = 0;
    const slots = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const out: Drop[] = [];
      rollDrops({ kind: 'urn', key: `cy:${k}:urn`, pos: { x: 0, y: 0 }, roomId: 0 }, ctxOf({ areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, firstRuns: false, loadout }), ledger, out);
      for (const d of out) if (d.kind === 'item') { if (d.item.rarity === 'common') commons++; slots.add(baseDef(d.item.baseId)!.slot); }
    }
    expect(commons).toBeGreaterThan(200);
    expect(slots.size).toBeGreaterThan(5);
  });

  it('the Vigil: 4 rolls + 1 first-kill bonus per Descent, Tears only on the first Vigil kill ever', () => {
    const ledger = createLedger(SEED);
    const ctx = ctxOf({ areaLevel: 5, descent: 1, floor: 3, playSec: 900 });
    const first: Drop[] = [];
    rollDrops({ kind: 'boss', key: 'o:1:d1:f3:vigil', pos: { x: 0, y: 0 }, roomId: 1, descent: 1 }, ctx, ledger, first);
    expect(first.filter((d) => d.kind === 'item')).toHaveLength(5);
    expect(first.filter((d) => d.kind === 'currency' && d.id === 'tears')).toEqual([{ kind: 'currency', id: 'tears', amount: 2 }]);
    expect(first).toContainEqual({ kind: 'currency', id: 'ash', amount: 20 });
    const again: Drop[] = [];
    rollDrops({ kind: 'boss', key: 'o:2:d1:f3:vigil', pos: { x: 0, y: 0 }, roomId: 1, descent: 1 }, ctx, ledger, again);
    expect(again.filter((d) => d.kind === 'item')).toHaveLength(4);
    expect(again.some((d) => d.kind === 'currency' && d.id === 'tears')).toBe(false);
    const d2: Drop[] = [];
    rollDrops({ kind: 'boss', key: 'o:3:d2:f3:vigil', pos: { x: 0, y: 0 }, roomId: 1, descent: 2 }, ctxOf({ areaLevel: 8, descent: 2 }), ledger, d2);
    const items = d2.filter((d) => d.kind === 'item');
    expect(items).toHaveLength(5);
    const last = items[4];
    expect(last.kind === 'item' && ['rare', 'legendary', 'mythic'].includes(last.item.rarity)).toBe(true);
    expect(d2).toContainEqual({ kind: 'currency', id: 'ash', amount: 24 });
    expect(d2).toContainEqual({ kind: 'currency', id: 'embers', amount: 2 });
    expect(ledger.vigilFirstKills).toEqual([1, 2]);
  });

  it('debugForce: the source rolls at least one item of that rarity, gates ignored, source "debug"', () => {
    const ledger = createLedger(SEED);
    for (const r of ['rare', 'legendary', 'mythic'] as Rarity[]) {
      const out: Drop[] = [];
      rollDrops(kill(900 + r.length), ctxOf({ areaId: 'courtyard', areaLevel: 2, debugForce: r }), ledger, out);
      const it0 = out.find((d) => d.kind === 'item');
      expect(it0 && it0.kind === 'item' && it0.item.rarity).toBe(r);
      expect(it0 && it0.kind === 'item' && it0.item.acquired.source).toBe('debug');
    }
  });
});

describe('named-item selection (SPEC §3.7, §4.3; Inc 3 A-lead, pool inc3)', () => {
  it('eligibility: a Legendary only where its M2 minArea ≤ the area; the Mythic from area 16; both only in pool inc3+', () => {
    expect(namedPool('legendary', 3, { pool: 'inc3' }).map((n) => n.id).sort()).toEqual(['gravewalkers_treads', 'last_bastion', 'penitents_coil']);
    expect(namedPool('legendary', 15, { pool: 'inc3' })).toHaveLength(14);
    expect(namedPool('legendary', 15, { pool: 'inc2' })).toHaveLength(0);
    expect(namedPool('mythic', 15, { pool: 'inc3' })).toHaveLength(0);
    expect(namedPool('mythic', 16, { pool: 'inc3' }).map((n) => n.id)).toEqual(['last_martyr']);
    expect([rareMinArea('ossuary'), rareMinArea('courtyard')]).toEqual([5, 4]);
  });

  it('pick weights: the Vigil weighs The Last Bastion × 4; other bosses\' sources are inert in M2; × 1.5 while not yet found', () => {
    const pool = namedPool('legendary', 3, { pool: 'inc3' });
    const freq = (kind: 'boss' | 'elite', found: string[]): Record<string, number> => {
      const rng = new Rng(hash32(7, hashString(kind), found.length));
      const n: Record<string, number> = {};
      for (let k = 0; k < 20_000; k++) { const p = pickNamed(rng, pool, { kind, key: 'k', pos: { x: 0, y: 0 }, roomId: 0 }, found); n[p.id] = (n[p.id] ?? 0) + 1; }
      for (const id of Object.keys(n)) n[id] /= 20_000;
      return n;
    };
    // The Vigil: Bastion 4 × 1.5 against Coil and Treads 1 × 1.5 → 4 / 6.
    expect(freq('boss', []).last_bastion).toBeCloseTo(4 / 6, 1);
    // An elite: equal weights.
    expect(freq('elite', []).last_bastion).toBeCloseTo(1 / 3, 1);
    // Discovery: Coil found → 1 against 1.5 + 1.5.
    expect(freq('elite', ['penitents_coil']).penitents_coil).toBeCloseTo(1 / 4, 1);
    // A Legendary whose only boss source is not the Vigil (Toll: the Bellkeeper × 6) weighs its world 1 on a Vigil roll.
    const all = namedPool('legendary', 15, { pool: 'inc3' });
    const rng = new Rng(11);
    let toll = 0;
    for (let k = 0; k < 20_000; k++) if (pickNamed(rng, all, { kind: 'boss', key: 'k', pos: { x: 0, y: 0 }, roomId: 0 }, []).id === 'last_vespers') toll++;
    expect(toll / 20_000).toBeCloseTo(1 / 17, 1); // 13 × 1 + Bastion 4 = 17
  });
});
