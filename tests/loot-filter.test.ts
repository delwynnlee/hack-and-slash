/**
 * Loot filter (SPEC §4.11, ITEM_DESIGN §9; M2_PLAN §2.7 "Filter hides below-threshold Commons / Magics and never a
 * max-socket Common; the steppers act on it"). Commons with itemLevel < lootHideCommonBelow and Magics with
 * itemLevel < lootHideMagicBelow are hidden: no beam / label (GroundItem.hidden), no drop or landing FX, not
 * gathered, not walked over, not tappable, not taken by G, not collected at run end. 0 = off. A max-socket Common
 * is never hidden; Rares and better never are. `setLootFilter` (the Settings steppers mid-run) re-applies it at once.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance, Rarity } from '../src/sim/items/types';
import { isFilteredOut } from '../src/sim/loot/ground';
import { createLedger } from '../src/sim/loot/ledger';
import { collectGround, dropFrom, installLoot, lootStats, lootView, setLootFilter, updateLoot } from '../src/sim/loot/runtime';
import type { GroundSnapshot, LootFilterRule } from '../src/sim/loot/types';
import { emptyIntent } from '../src/sim/types';
import type { Entity, FxEvent, InputIntent } from '../src/sim/types';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';
import { sampleItem } from './fixtures/items/sample';

function item(uid: string, rarity: Rarity, itemLevel: number, baseId = 'kettle_hat', sockets?: number): ItemInstance {
  return rollItem(new Rng(2), {
    uid, rarity, itemLevel, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 4, playSec: 0, baseId,
    ...(sockets !== undefined ? { sockets } : {}),
  });
}

describe('isFilteredOut (the rule)', () => {
  const rule: LootFilterRule = { commonBelow: 5, magicBelow: 4 };

  it('hides Commons below commonBelow and Magics below magicBelow', () => {
    expect(isFilteredOut(item('f1', 'common', 4, 'kettle_hat', 0), rule)).toBe(true);
    expect(isFilteredOut(item('f2', 'common', 5, 'kettle_hat', 0), rule)).toBe(false);
    expect(isFilteredOut(item('f3', 'magic', 3), rule)).toBe(true);
    expect(isFilteredOut(item('f4', 'magic', 4), rule)).toBe(false);
  });

  it('never hides a max-socket Common (a base with sockets), a Rare, or anything when the steppers are 0', () => {
    expect(isFilteredOut(item('f5', 'common', 1, 'kettle_hat', 1), rule)).toBe(false); // Kettle Hat max 1
    expect(isFilteredOut(item('f6', 'common', 1, 'greatsword', 3), rule)).toBe(false); // Greatsword max 3
    expect(isFilteredOut(item('f7', 'common', 1, 'greatsword', 2), rule)).toBe(true);
    // A base whose maximum is 0 (Leather Girdle) has no "max-socket" Commons.
    expect(isFilteredOut(item('f8', 'common', 1, 'girdle', 0), rule)).toBe(true);
    expect(isFilteredOut(item('f9', 'rare', 1), { commonBelow: 99, magicBelow: 99 })).toBe(false);
    expect(isFilteredOut(sampleItem('veiledTreads'), { commonBelow: 99, magicBelow: 99 })).toBe(false);
    expect(isFilteredOut(item('f10', 'common', 1, 'kettle_hat', 0), { commonBelow: 0, magicBelow: 0 })).toBe(false);
    expect(isFilteredOut(item('f11', 'magic', 1), { commonBelow: 0, magicBelow: 0 })).toBe(false);
  });

  it('the shipped sample max-socket Common stays visible at any threshold', () => {
    expect(isFilteredOut(sampleItem('maxSocketHelm'), { commonBelow: 99, magicBelow: 99 })).toBe(false);
  });
});

describe('the runtime honours the filter', () => {
  function world(filter: LootFilterRule, ground: (hero: Entity) => GroundSnapshot[]) {
    const { w, hero } = makeDungeonWorld({ seed: 3 });
    const sink = new FakeLootSink(40);
    const h = hero!;
    installLoot(w, {
      ledger: createLedger(3), sink, filter, gather: true, autoPickup: true, ground: ground(h),
      ctx: { areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false },
    });
    const fx: FxEvent[] = [];
    const step = (intent: Partial<InputIntent> = {}, n = 1): void => {
      for (let i = 0; i < n; i++) { updateLoot(w, { ...emptyIntent(), ...intent }); w.time += 1 / 60; fx.push(...w.drainFx()); }
    };
    return { w, hero: h, sink, fx, step };
  }

  it('a hidden Common is not walked over, gathered, tapped, taken by G or collected at run end', () => {
    const low = item('lowcommon00001', 'common', 2, 'kettle_hat', 0);
    const s = world({ commonBelow: 5, magicBelow: 0 }, (h) => [{ item: low, x: h.pos.x + 0.3, y: h.pos.y, roomId: 0 }]);
    const g = lootView(s.w)!.ground[0];
    expect(g.hidden).toBe(true);
    s.step({ pickupNearest: true }, 2);
    s.step({ pickupId: g.gid });
    s.w.events.emit('roomCleared', { roomId: 0 });
    s.step({}, 20);
    expect(collectGround(s.w).taken).toBe(0);
    expect(s.sink.bag).toEqual([]);
  });

  it('the steppers act at once: raising one hides, lowering it shows and the item is taken', () => {
    const magic = item('magicfilter001', 'magic', 3);
    const s = world({ commonBelow: 0, magicBelow: 0 }, (h) => [{ item: magic, x: h.pos.x + 5, y: h.pos.y, roomId: 0 }]);
    const v0 = lootView(s.w)!.version;
    setLootFilter(s.w, { commonBelow: 0, magicBelow: 4 });
    expect(lootView(s.w)!.ground[0].hidden).toBe(true);
    expect(lootView(s.w)!.version).toBeGreaterThan(v0);
    s.hero.pos.x += 5;
    s.step({}, 3);
    expect(s.sink.bag).toEqual([]);
    setLootFilter(s.w, { commonBelow: 0, magicBelow: 3 });
    expect(lootView(s.w)!.ground[0].hidden).toBe(false);
    s.step();
    expect(s.sink.uids()).toEqual([magic.uid]);
  });

  it('a filtered drop has no drop or landing FX; it is counted in the stats and still fires itemDropped', () => {
    const s = world({ commonBelow: 19, magicBelow: 19 }, () => []);
    const dropped: string[] = [];
    s.w.events.on('itemDropped', (ev) => dropped.push(ev.rarity));
    const far = { x: s.hero.pos.x + 8, y: s.hero.pos.y };
    for (let k = 1; k <= 12; k++) dropFrom(s.w, { kind: 'chest', key: `cy:1:chest${k}`, pos: far, roomId: 0 });
    s.step({}, 30);
    const ground = lootView(s.w)!.ground;
    const visible = ground.filter((g) => !g.hidden);
    const hidden = ground.filter((g) => g.hidden);
    expect(hidden.length).toBeGreaterThan(0);
    expect(visible.length).toBeGreaterThan(0);
    // Every visible item (max-socket Commons) got its drop and land FX; no hidden one did.
    const fxUids = (phase: string): Set<string> => new Set(s.fx.filter((f) => f.type === 'loot' && f.phase === phase).map((f) => (f as Extract<FxEvent, { type: 'loot' }>).uid));
    for (const g of hidden) { expect(fxUids('drop').has(g.item.uid)).toBe(false); expect(fxUids('land').has(g.item.uid)).toBe(false); }
    for (const g of visible) { expect(fxUids('drop').has(g.item.uid)).toBe(true); expect(fxUids('land').has(g.item.uid)).toBe(true); }
    expect(lootStats(s.w)!.filtered).toBeGreaterThanOrEqual(hidden.length);
    expect(dropped.length).toBeGreaterThanOrEqual(ground.length);
  });
});
