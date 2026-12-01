/**
 * Ossuary drop sources and the swap settle (SPEC §4.1, §4.3, §4.8; stream A Inc 2):
 *  - the source table is SPEC §4.1 (kill, elite, chest, opening urn, secret reliquary, Vigil);
 *  - Ossuary keys (sim/dungeon/keys.ts) roll the rows as written: item counts, floors, item-level bonuses, Grave Ash and
 *    Oath Embers (elite 10 %: 1; secret: always 1), the Rare gate at area 4;
 *  - Embers reach the wallet through the runtime (magnet) like Ash;
 *  - `settleLoot` completes a gather in progress and banks the piles of cleared rooms before a swap (no RNG).
 */
import { describe, expect, it } from 'vitest';
import { SOURCES } from '../src/content/loot/sources';
import { ANCHORS_LIVE, RARE_MIN_AREA, RARE_MIN_AREA_BY_AREA } from '../src/content/loot/rules';
import { ossuaryChestKey, ossuarySecretKey, ossuarySpawnKey, ossuaryUrnKey } from '../src/sim/dungeon/keys';
import { emptyRollReport, rollDrops } from '../src/sim/loot/drops';
import { createLedger } from '../src/sim/loot/ledger';
import { dropFrom, groundSnapshots, installLoot, lootLedger, lootStats, lootView, settleLoot, updateLoot } from '../src/sim/loot/runtime';
import type { Drop, DropRef, LootContext, LootRollCtx } from '../src/sim/loot/types';
import type { DropSourceKind, Rarity } from '../src/sim/items/types';
import type { Entity, FxEvent } from '../src/sim/types';
import { emptyIntent } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';

const STARTER = { weaponHands: 2 as const, offhand: null, slotsEmpty: ['offhand', 'helm', 'chest', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'] as const, slotsCommon: ['weapon'] as const };

function ctx(area: number, over: Partial<LootRollCtx> = {}): LootRollCtx {
  return {
    areaId: 'ossuary', areaLevel: area, descent: 2, floor: 2, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
    playSec: 0, heroLevel: area, tf: 0, loadout: { ...STARTER, slotsEmpty: [...STARTER.slotsEmpty], slotsCommon: [...STARTER.slotsCommon] }, ...over,
  };
}

interface Tally { items: number[]; rarities: Rarity[]; ilvls: number[]; ash: number[]; embers: number[] }

function tally(kind: DropSourceKind, key: (k: number) => string, n: number, c: LootRollCtx): Tally {
  const t: Tally = { items: [], rarities: [], ilvls: [], ash: [], embers: [] };
  for (let k = 0; k < n; k++) {
    const ledger = createLedger(1000 + k);
    const out: Drop[] = [];
    rollDrops({ kind, key: key(k), pos: { x: 0, y: 0 }, roomId: 3 }, c, ledger, out);
    const items = out.filter((d): d is Extract<Drop, { kind: 'item' }> => d.kind === 'item');
    t.items.push(items.length);
    for (const d of items) { t.rarities.push(d.item.rarity); t.ilvls.push(d.item.itemLevel); }
    t.ash.push(out.filter((d) => d.kind === 'currency' && d.id === 'ash').reduce((a, d) => a + (d as { amount: number }).amount, 0));
    t.embers.push(out.filter((d) => d.kind === 'currency' && d.id === 'embers').reduce((a, d) => a + (d as { amount: number }).amount, 0));
  }
  return t;
}

const share = (xs: number[], pred: (x: number) => boolean): number => xs.filter(pred).length / xs.length;

describe('the source table is SPEC §4.1', () => {
  it('item counts, floors, multipliers, item-level bonuses and currency per row', () => {
    const row = (k: keyof typeof SOURCES) => SOURCES[k];
    expect([row('kill').chance, row('kill').ilvlBonus, row('kill').currency]).toEqual([0.08, 0, [{ id: 'ash', chance: 0.25, min: 1, max: 1, perArea: 4 }]]);
    expect([row('elite').fixed, row('elite').extraChance, row('elite').ilvlBonus, row('elite').mult]).toEqual([1, 0.5, 1, { magic: 1.5, rare: 2.5, legendary: 3, mythic: 3 }]);
    expect(row('elite').currency).toEqual([{ id: 'ash', chance: 1, min: 3, max: 6 }, { id: 'embers', chance: 0.1, min: 1, max: 1 }]);
    expect([row('chest').fixed, row('chest').extraChance, row('chest').ilvlBonus, row('chest').mult]).toEqual([1, 0.5, 1, { magic: 1, rare: 1.5, legendary: 1.5, mythic: 1.5 }]);
    expect(row('chest').currency).toEqual([{ id: 'ash', chance: 1, min: 4, max: 8 }]);
    expect([row('urn').fixed, row('urn').extraChance, row('urn').firstRunsFloor, row('urn').ilvlBonus]).toEqual([1, 0, 'magic', 1]);
    expect(row('urn').currency).toEqual([{ id: 'ash', chance: 1, min: 2, max: 4 }]);
    expect([row('secret').fixed, row('secret').floor, row('secret').ilvlBonus, row('secret').mult]).toEqual([2, 'magic', 2, row('chest').mult]);
    expect(row('secret').currency).toEqual([{ id: 'ash', chance: 1, min: 8, max: 14 }, { id: 'embers', chance: 1, min: 1, max: 1 }]);
    expect([row('boss').fixed, row('boss').floor, row('boss').ilvlBonus, row('boss').legendaryMultDescent1]).toEqual([4, 'magic', 2, 3]);
  });
});

describe('Ossuary sources roll their rows (keys from sim/dungeon/keys.ts)', () => {
  it('secret reliquary: always 2 items, Magic or better, item level area + 2, Ash 8–14 and exactly 1 Oath Ember', () => {
    const t = tally('secret', (k) => ossuarySecretKey(k + 1, 2, 2), 400, ctx(6));
    expect(new Set(t.items)).toEqual(new Set([2]));
    expect(t.rarities.every((r) => r !== 'common')).toBe(true);
    expect(new Set(t.ilvls)).toEqual(new Set([8]));
    expect(Math.min(...t.ash)).toBe(8);
    expect(Math.max(...t.ash)).toBe(14);
    expect(new Set(t.embers)).toEqual(new Set([1]));
  });

  it('elite: 1 item + 50 % a second, item level area + 1, Ash 3–6, an Oath Ember 10 % of the time', () => {
    const t = tally('elite', (k) => ossuarySpawnKey(k + 1, 2, 2, 7, 0), 3000, ctx(6));
    expect(new Set(t.items)).toEqual(new Set([1, 2]));
    expect(share(t.items, (n) => n === 2)).toBeGreaterThan(0.46);
    expect(share(t.items, (n) => n === 2)).toBeLessThan(0.54);
    expect(new Set(t.ilvls)).toEqual(new Set([7]));
    expect([Math.min(...t.ash), Math.max(...t.ash)]).toEqual([3, 6]);
    expect(share(t.embers, (n) => n === 1)).toBeGreaterThan(0.085);
    expect(share(t.embers, (n) => n === 1)).toBeLessThan(0.115);
    expect(Math.max(...t.embers)).toBe(1);
  });

  it('chest: 1 + 50 %, item level area + 1, Ash 4–8, never Embers; normal kill: 8 % one item, Ash 25 % U{1, 1 + ⌊a/4⌋}', () => {
    const c = tally('chest', (k) => ossuaryChestKey(k + 1, 2, 2, 9, 1), 2000, ctx(6));
    expect(share(c.items, (n) => n === 2)).toBeGreaterThan(0.45);
    expect(new Set(c.ilvls)).toEqual(new Set([7]));
    expect([Math.min(...c.ash), Math.max(...c.ash)]).toEqual([4, 8]);
    expect(Math.max(...c.embers)).toBe(0);
    const k = tally('kill', (j) => ossuarySpawnKey(j + 1, 2, 2, 4, j % 9), 4000, ctx(9));
    expect(share(k.items, (n) => n === 1)).toBeGreaterThan(0.065);
    expect(share(k.items, (n) => n === 1)).toBeLessThan(0.095);
    expect(share(k.ash, (n) => n > 0)).toBeGreaterThan(0.22);
    expect(share(k.ash, (n) => n > 0)).toBeLessThan(0.28);
    expect(Math.max(...k.ash)).toBe(1 + Math.floor(9 / 4));
  });

  it('opening urn (ossuaryUrnKey): 1 item at area + 1, Ash 2–4; Magic or better in the first runs', () => {
    const t = tally('urn', (k) => ossuaryUrnKey(k + 1, 1), 300, ctx(2, { descent: 1, floor: 1, firstRuns: true, heroLevel: 2 }));
    expect(new Set(t.items)).toEqual(new Set([1]));
    expect(new Set(t.ilvls)).toEqual(new Set([3]));
    expect(t.rarities.every((r) => r !== 'common')).toBe(true);
    expect([Math.min(...t.ash), Math.max(...t.ash)]).toEqual([2, 4]);
  });

  it(`the Ossuary Rare gate (Inc 3 tuning): no Rare below area ${RARE_MIN_AREA_BY_AREA.ossuary} (Descent I floors 1–3), Rares from area ${RARE_MIN_AREA_BY_AREA.ossuary} on`, () => {
    expect([RARE_MIN_AREA_BY_AREA.ossuary, RARE_MIN_AREA]).toEqual([5, 4]);
    const low = tally('chest', (k) => ossuaryChestKey(k + 1, 1, 3, 9, 1), 3000, ctx(4, { descent: 1, floor: 3 }));
    expect(low.rarities.filter((r) => r === 'rare')).toHaveLength(0);
    const high = tally('chest', (k) => ossuaryChestKey(k + 1, 2, 1, 9, 1), 3000, ctx(5, { descent: 2, floor: 1 }));
    expect(high.rarities.filter((r) => r === 'rare').length).toBeGreaterThan(100);
  });
});

describe('the anchors switch: LIVE from Inc 3 (ANCHORS_LIVE true; Inc 2 kept it off; M2_PLAN §0 puts anchors in Inc 3)', () => {
  const run = (anchors: boolean | undefined) => {
    const ledger = createLedger(77);
    const report = emptyRollReport();
    const out: Drop[] = [];
    rollDrops({ kind: 'elite', key: ossuarySpawnKey(1, 1, 2, 5, 0), pos: { x: 0, y: 0 }, roomId: 5 },
      ctx(3, { descent: 1, floor: 2, playSec: ledger.rareAnchorAtSec + 1 }), ledger, out, anchors === undefined ? { report } : { report, anchors });
    return { report, ledger, out };
  };

  it('ANCHORS_LIVE is true, and rollDrops without an `anchors` option follows it: the anchor Rare on a floor-2 elite past its time', () => {
    expect(ANCHORS_LIVE).toBe(true);
    const dflt = run(undefined);
    expect(dflt.report.anchorRare).toBe(1);
    expect(dflt.ledger.anchorFired.rare).toBe(true);
    expect(dflt.out.some((d) => d.kind === 'item' && d.item.rarity === 'rare')).toBe(true);
    // The explicit true is the same roll.
    expect(run(true).out).toEqual(dflt.out);
  });

  it('`anchors: false` (the harness anchors-off sensitivity) rolls no anchor: no Rare at all at area 3 (the Rare gate)', () => {
    const off = run(false);
    expect(off.report.anchorRare).toBe(0);
    expect(off.ledger.anchorFired.rare).toBe(false);
    expect(off.out.some((d) => d.kind === 'item' && d.item.rarity === 'rare')).toBe(false);
  });

  it('the runtime (dropFrom in an Ossuary world past rareAnchorAtSec) drops exactly one anchor Rare below the Rare gate (it bypasses it)', () => {
    const { w } = makeDungeonWorld({ seed: 5 });
    const ledger = createLedger(77);
    const at3: LootContext = { ...OSS, areaLevel: 3, descent: 1, floor: 2, playSecAtWorldStart: ledger.rareAnchorAtSec + 5 };
    installLoot(w, { ledger, ctx: at3, sink: new FakeLootSink(40), filter: { commonBelow: 0, magicBelow: 0 }, gather: false, autoPickup: false });
    for (let r = 0; r < 6; r++) dropFrom(w, { kind: 'elite', key: ossuarySpawnKey(1, 1, 2, 5, r), pos: { x: 6, y: 6 }, roomId: 5 });
    dropFrom(w, { kind: 'chest', key: ossuaryChestKey(1, 1, 2, 9, 1), pos: { x: 6, y: 6 }, roomId: 9 });
    const stats = lootStats(w)!;
    expect(stats.roll.rolls).toBeGreaterThan(0);
    expect(stats.roll.anchorRare).toBe(1);
    expect(stats.roll.anchorFallbacks).toBe(0);
    expect(lootLedger(w)!.anchorFired.rare).toBe(true);
    expect(lootView(w)!.ground.filter((g) => g.item.rarity === 'rare')).toHaveLength(1);
  });
});

// ───────────────────────────── runtime: Embers and the swap settle ─────────────────────────────

const OSS: LootContext = { areaId: 'ossuary', areaLevel: 6, descent: 2, floor: 2, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false };

function lootWorld(capacity = 40, gather = true) {
  const { w, hero } = makeDungeonWorld({ seed: 11 });
  const sink = new FakeLootSink(capacity);
  installLoot(w, { ledger: createLedger(42), ctx: OSS, sink, filter: { commonBelow: 0, magicBelow: 0 }, gather, autoPickup: false });
  const fx: FxEvent[] = [];
  const step = (n = 1): void => {
    for (let i = 0; i < n; i++) { updateLoot(w, emptyIntent()); w.time += 1 / 60; fx.push(...w.drainFx()); }
  };
  return { w, hero: hero as Entity, sink, fx, step };
}

const secretAt = (hero: Entity, dx: number): DropRef => ({ kind: 'secret', key: ossuarySecretKey(3, 2, 2), pos: { x: hero.pos.x + dx, y: hero.pos.y }, roomId: 0 });

describe('Oath Embers reach the wallet', () => {
  it('a secret reliquary\'s Ember lands as a pile and the magnet banks it (FX currency pickup "embers")', () => {
    const s = lootWorld();
    dropFrom(s.w, secretAt(s.hero, 0.5));
    expect(lootView(s.w)!.currency.map((c) => c.id).sort()).toEqual(['ash', 'embers']);
    s.step(60);
    expect(s.sink.wallet.embers).toBe(1);
    expect(s.sink.wallet.ash).toBeGreaterThanOrEqual(8);
    expect(s.fx.some((f) => f.type === 'currency' && f.phase === 'pickup' && f.id === 'embers')).toBe(true);
  });
});

describe('settleLoot (the swap settle)', () => {
  it('completes a gather in progress at once (items in their hold included) and banks the cleared room\'s piles', () => {
    const s = lootWorld();
    dropFrom(s.w, secretAt(s.hero, 8)); // far from the hero: the magnet cannot reach the piles
    s.w.events.emit('roomCleared', { roomId: 0 });
    s.step(3); // queued; still inside the 1 s hold, nothing gathered yet
    expect(s.sink.bag).toHaveLength(0);
    const rng = s.w.rng.state;
    const r = settleLoot(s.w);
    expect(r.taken).toBe(2);
    expect(r.returned).toBe(0);
    expect(r.currency).toBe(s.sink.wallet.ash + s.sink.wallet.embers);
    expect(s.sink.wallet.embers).toBe(1);
    expect(s.sink.bag).toHaveLength(2);
    expect(lootView(s.w)!.ground).toHaveLength(0);
    expect(lootView(s.w)!.currency).toHaveLength(0);
    expect(groundSnapshots(s.w)).toEqual([]);
    expect(s.w.rng.state).toBe(rng);
    expect(s.w.drainFx().filter((f) => f.type === 'loot' && f.phase === 'pickup')).toHaveLength(2);
  });

  it('regression: an item in flight (gathering) is in the RunDoc snapshot, so a crash mid-gather cannot lose it', () => {
    const s = lootWorld();
    dropFrom(s.w, secretAt(s.hero, 8));
    s.w.events.emit('roomCleared', { roomId: 0 });
    let k = 0;
    while (k++ < 600 && !lootView(s.w)!.ground.some((g) => g.state === 'gathering')) s.step();
    const inFlight = lootView(s.w)!.ground.filter((g) => g.state === 'gathering');
    expect(inFlight.length).toBeGreaterThan(0);
    const snap = groundSnapshots(s.w).map((g) => g.item.uid);
    for (const g of inFlight) expect(snap).toContain(g.item.uid);
    // Nothing already in the bag is snapshotted twice.
    for (const it of s.sink.bag) expect(snap).not.toContain(it.uid);
  });

  it('a full bag puts the queued items back on the ground, so the RunDoc snapshot keeps them', () => {
    const s = lootWorld(0);
    dropFrom(s.w, secretAt(s.hero, 8));
    s.w.events.emit('roomCleared', { roomId: 0 });
    s.step(90); // past the hold: the gather found the bag full
    const r = settleLoot(s.w);
    expect(r.taken).toBe(0);
    expect(lootView(s.w)!.ground.every((g) => g.state === 'ground')).toBe(true);
    expect(groundSnapshots(s.w)).toHaveLength(2);
    // An item still queued when the settle runs returns too.
    const t = lootWorld(0);
    dropFrom(t.w, secretAt(t.hero, 8));
    t.w.events.emit('roomCleared', { roomId: 0 });
    const r2 = settleLoot(t.w);
    expect([r2.taken, r2.returned]).toEqual([0, 2]);
    expect(groundSnapshots(t.w)).toHaveLength(2);
  });

  it('an uncleared room keeps its items on the ground; a sealed fight keeps its piles; the lab settles nothing', () => {
    const s = lootWorld();
    dropFrom(s.w, secretAt(s.hero, 8));
    s.w.director.phase = 'fighting';
    const r = settleLoot(s.w);
    expect(r).toEqual({ taken: 0, returned: 0, currency: 0 });
    expect(groundSnapshots(s.w)).toHaveLength(2);
    expect(lootView(s.w)!.currency.length).toBeGreaterThan(0);
    s.w.director.phase = 'intermission';
    expect(settleLoot(s.w).currency).toBeGreaterThan(0);
    expect(settleLoot(makeDungeonWorld().w)).toEqual({ taken: 0, returned: 0, currency: 0 });
  });

  it('regression (QA Q11): leaving banks the piles of a room still being fought (a transit room walked out of mid-fight)', () => {
    // A transit room's stragglers fight unsealed: the hero can leave through a door while the director is 'fighting'.
    // The kills stay checkpointed, and currency is not part of a ground snapshot: a pile kept on the ground is lost.
    const s = lootWorld();
    dropFrom(s.w, secretAt(s.hero, 8));
    s.w.director.phase = 'fighting';
    const piles = lootView(s.w)!.currency.reduce((a, c) => a + c.amount, 0);
    expect(piles).toBeGreaterThan(0);
    const rng = s.w.rng.state;
    const r = settleLoot(s.w, { leaving: true });
    expect(r.currency).toBe(piles);
    expect(s.sink.wallet.ash + s.sink.wallet.embers).toBe(piles);
    expect(lootView(s.w)!.currency).toHaveLength(0);
    expect(s.w.drainFx().filter((f) => f.type === 'currency' && f.phase === 'pickup')).toHaveLength(2);
    // The room is not cleared: its items stay on the ground for the snapshot (nothing gathered without a clear).
    expect([r.taken, r.returned]).toEqual([0, 0]);
    expect(groundSnapshots(s.w)).toHaveLength(2);
    expect(s.w.rng.state).toBe(rng);
    // A sealed fight left for good (end, the app hidden) banks its piles the same way.
    const t = lootWorld();
    dropFrom(t.w, secretAt(t.hero, 8));
    t.w.director.dungeon!.sealed = true;
    expect(settleLoot(t.w, { leaving: true }).currency).toBeGreaterThan(0);
    expect(lootView(t.w)!.currency).toHaveLength(0);
  });

  it('currencyOnly (a death) banks every pile and leaves the gather alone: nothing is picked up, the snapshot keeps it', () => {
    const s = lootWorld();
    dropFrom(s.w, secretAt(s.hero, 8));
    s.w.events.emit('roomCleared', { roomId: 0 });
    let k = 0;
    while (k++ < 600 && !lootView(s.w)!.ground.some((g) => g.state === 'gathering')) s.step(); // an item in flight
    const bag = s.sink.bag.length;
    const left = lootView(s.w)!.ground.filter((g) => g.state !== 'taken').map((g) => [g.item.uid, g.state]);
    expect(left.some(([, state]) => state === 'gathering')).toBe(true);
    s.w.director.phase = 'fighting';
    s.w.drainFx();
    const r = settleLoot(s.w, { leaving: true, currencyOnly: true });
    expect([r.taken, r.returned]).toEqual([0, 0]);
    expect(r.currency).toBeGreaterThan(0);
    expect(lootView(s.w)!.currency).toHaveLength(0);
    expect(s.sink.bag).toHaveLength(bag);
    expect(lootView(s.w)!.ground.filter((g) => g.state !== 'taken').map((g) => [g.item.uid, g.state])).toEqual(left);
    expect(groundSnapshots(s.w).map((g) => g.item.uid).sort()).toEqual(left.map(([uid]) => uid).sort());
    expect(s.w.drainFx().some((f) => f.type === 'loot')).toBe(false);
  });

  it('with gather off (Settings → Loot) nothing is queued: the items stay for the snapshot, the piles are banked', () => {
    const s = lootWorld(40, false);
    dropFrom(s.w, secretAt(s.hero, 8));
    s.w.events.emit('roomCleared', { roomId: 0 });
    s.step(3);
    const r = settleLoot(s.w);
    expect(r.taken).toBe(0);
    expect(groundSnapshots(s.w)).toHaveLength(2);
    expect(s.sink.wallet.embers).toBe(1);
  });
});
