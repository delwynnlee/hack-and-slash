/**
 * Inc 1 fixer regressions for the pickup routes (QA findings, M2 Inc 1 review; SPEC §4.8, §4.10, §4.11):
 *  - the courtyard run-end collection fills the last bag cells with the best items (rarity, then newest), so the
 *    reliquary's Rare is not lost to an encounter-1 Common;
 *  - report v3 "pickups refused, bag full" counts each refused item once per full-bag episode, not every step;
 *  - an item queued for gather-on-clear that the loot filter then hides is not gathered.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createArenaMap } from '../src/sim/arena';
import { createHero } from '../src/sim/hero/create';
import { rollItem, starterWeapon } from '../src/sim/items/roll';
import { createLedger } from '../src/sim/loot/ledger';
import { collectGround, installLoot, lootStats, lootView, setLootFilter } from '../src/sim/loot/runtime';
import type { GroundItem } from '../src/sim/loot/types';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { FakeLootSink } from './helpers/fakeLootSink';

function setup(cap: number, gather: boolean, autoPickup: boolean) {
  const w = new World(createArenaMap(), 3);
  const sp = w.map.playerSpawn;
  const hero = createHero(w, { x: sp.x, y: sp.y }, { heroId: 'p', level: 5, xp: 0, equipped: { weapon: starterWeapon('pstarter000001') }, carry: null });
  const sink = new FakeLootSink(cap);
  installLoot(w, {
    ledger: createLedger(1), sink, filter: { commonBelow: 0, magicBelow: 0 }, gather, autoPickup,
    ctx: { areaId: 'courtyard', areaLevel: 4, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false },
  });
  const mk = (uid: string, rarity: 'common' | 'magic' | 'rare') => rollItem(new Rng(uid.length), { uid, rarity, itemLevel: 2, source: rarity === 'rare' ? 'chest' : 'kill', areaId: 'courtyard', areaLevel: 4, heroLevel: 5, playSec: 0, baseId: 'kettle_hat' });
  const put = (gid: number, item: ReturnType<typeof mk>, pos: { x: number; y: number }): GroundItem => {
    const g: GroundItem = { gid, item, pos: { ...pos }, from: { ...pos }, landAt: 0, roomId: 0, hidden: false, state: 'ground' };
    (lootView(w)!.ground as GroundItem[]).push(g);
    return g;
  };
  return { w, hero, sink, mk, put, sp };
}

describe('run-end collection order (SPEC §4.8)', () => {
  it('a 1-cell bag keeps the later Rare, not the encounter-1 Common', () => {
    const { w, sink, mk, put, sp } = setup(1, false, false);
    const far = { x: sp.x + 8, y: sp.y };
    put(1, mk('common0000001', 'common'), far);
    put(2, mk('rare000000001', 'rare'), far);
    expect(collectGround(w)).toEqual({ taken: 1, lost: 1, currency: 0 });
    expect(sink.bag.map((i) => i.rarity)).toEqual(['rare']);
  });

  it('same rarity: the newest drop wins; every rarity rank is respected', () => {
    const { w, sink, mk, put, sp } = setup(2, false, false);
    const far = { x: sp.x + 8, y: sp.y };
    put(1, mk('magicold00001', 'magic'), far);
    put(2, mk('common0000002', 'common'), far);
    put(3, mk('magicnew00001', 'magic'), far);
    put(4, mk('common0000003', 'common'), far);
    expect(collectGround(w)).toEqual({ taken: 2, lost: 2, currency: 0 });
    expect(sink.bag.map((i) => i.uid)).toEqual(['magicnew00001', 'magicold00001']);
  });
});

describe('bag-full refusals (report v3)', () => {
  it('standing on one item with a full bag for 1 s counts one refusal; a new episode counts again', () => {
    const { w, hero, sink, mk, put } = setup(0, false, true);
    put(1, mk('c000000000001', 'common'), hero.pos);
    for (let i = 0; i < 60; i++) { stepWorld(w, emptyIntent(), SIM_DT); w.drainFx(); }
    expect(lootStats(w)!.bagFull).toBe(1);
    // a second item under the hero: one more
    put(2, mk('c000000000002', 'common'), hero.pos);
    for (let i = 0; i < 60; i++) { stepWorld(w, emptyIntent(), SIM_DT); w.drainFx(); }
    expect(lootStats(w)!.bagFull).toBe(2);
    // a cell frees (salvage), the hero takes one, the bag is full again: the other item counts once more
    sink.capacity = 1;
    for (let i = 0; i < 60; i++) { stepWorld(w, emptyIntent(), SIM_DT); w.drainFx(); }
    expect(sink.bag).toHaveLength(1);
    expect(lootStats(w)!.bagFull).toBe(3);
  });
});

describe('gather vs the loot filter (SPEC §4.11)', () => {
  it('items queued by a clear and then hidden by Settings → Loot stay on the ground', () => {
    const { w, sink, mk, put, sp } = setup(40, true, false);
    const far = { x: sp.x + 6, y: sp.y };
    for (let k = 0; k < 4; k++) put(10 + k, mk(`g00000000000${k}`, 'common'), far);
    w.events.emit('roomCleared', { roomId: 0 });
    stepWorld(w, emptyIntent(), SIM_DT);
    setLootFilter(w, { commonBelow: 10, magicBelow: 0 });
    for (let i = 0; i < 30; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(sink.bag.length).toBeLessThanOrEqual(1);   // at most the one taken before the filter changed
    const left = lootView(w)!.ground.filter((g) => g.state !== 'taken');
    expect(left.length).toBe(4 - sink.bag.length);
    expect(left.every((g) => g.hidden && g.state === 'ground')).toBe(true);
  });
});

describe('gather hold (Inc 1 fixer, critic "the urn moment is invisible")', () => {
  it('a fresh drop stays on the ground GATHER_HOLD_SEC after landing before the gather takes it; old drops go at once', async () => {
    const { GATHER_HOLD_SEC, LAND_SEC } = await import('../src/content/loot/rules');
    const { w, sink, mk, put, sp } = setup(40, true, false);
    const far = { x: sp.x + 6, y: sp.y };
    const old = put(1, mk('old0000000001', 'common'), far);
    old.landAt = 0;
    const fresh = put(2, mk('fresh00000001', 'magic'), far);
    fresh.landAt = w.time + LAND_SEC;
    w.events.emit('roomCleared', { roomId: 0 });
    let freshTakenAt = -1;
    // Fix 2 (QA LOOT-V2-1): through the hold the fresh item stays state 'ground', so render labels it and a tap
    // can take it (LootLayer labels / hits only 'ground' items); it turns 'gathering' only when the hold ends.
    const heldStates = new Set<string>();
    for (let i = 0; i < 300 && freshTakenAt < 0; i++) {
      stepWorld(w, emptyIntent(), SIM_DT);
      if (sink.bag.some((it) => it.uid === 'fresh00000001')) freshTakenAt = w.time;
      else if (w.time >= fresh.landAt && w.time < fresh.landAt + GATHER_HOLD_SEC) heldStates.add(fresh.state);
    }
    expect(sink.bag[0].uid).toBe('old0000000001');
    expect(freshTakenAt).toBeGreaterThanOrEqual(fresh.landAt + GATHER_HOLD_SEC - 1e-9);
    expect(freshTakenAt).toBeLessThan(fresh.landAt + GATHER_HOLD_SEC + 0.2);
    expect([...heldStates]).toEqual(['ground']);
  });
});
