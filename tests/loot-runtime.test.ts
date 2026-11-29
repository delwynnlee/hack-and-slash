/**
 * Loot runtime (SPEC §4.2 steps 1–5, §4.8, §4.10; M2_PLAN §2.8 A `loot-runtime`): pickup radius, landing, gather
 * order, magnet, bag full, veiled never gathered, summons and dummies drop nothing, the step-6a sweep (a
 * procDepth-1 kill, a dropped `killed` emit), `rolledKeys`, `knownUid` suppression, `debugForce`, tap and nearest
 * pickup, the ground cap, the run-end collect, and the no-op lab world. Loot is driven through the real
 * `updateLoot` (step 6a) on a courtyard test world with the FakeLootSink; most cases place restored ground items
 * (already landed) at exact offsets from the hero.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { itemUid } from '../src/sim/loot/drops';
import { GATHER_EVERY_STEPS, GATHER_HOLD_SEC, GROUND_CAP, GROUND_CONVERT_ASH, LAND_SEC, MAGNET_RADIUS, WALK_PICKUP_RADIUS } from '../src/content/loot/rules';
import { createArenaMap } from '../src/sim/arena';
import { courtyardChestKey, courtyardUrnKey } from '../src/sim/dungeon/courtyard';
import { startCourtyard } from '../src/sim/dungeon/director';
import { createHero } from '../src/sim/hero/create';
import { REGISTRY } from '../src/sim/loot/state';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { makeBot, withRoomNav } from './balance/bots';
import { dealDamage, killEntity } from '../src/sim/combat';
import { createEnemy } from '../src/sim/enemies/factory';
import { SUMMONER_KEY } from '../src/sim/enemies/kit';
import { rollItem, starterWeapon } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { createLedger } from '../src/sim/loot/ledger';
import {
  collectGround, dropFrom, installLoot, killXp, lootLedger, lootStats, lootView, registerLootSource, updateLoot,
} from '../src/sim/loot/runtime';
import type { GroundSnapshot, LootContext, LootFilterRule, LootLedger } from '../src/sim/loot/types';
import { emptyIntent } from '../src/sim/types';
import type { DamageSpec, Entity, FxEvent, InputIntent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';
import { sampleItem } from './fixtures/items/sample';

const STEP = 1 / 60;

const CTX: LootContext = {
  areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false,
};

interface Setup {
  w: World; hero: Entity; sink: FakeLootSink; fx: FxEvent[];
  step(intent?: Partial<InputIntent>, n?: number): void;
}

function setup(o: {
  ground?: GroundSnapshot[]; capacity?: number; filter?: LootFilterRule; gather?: boolean; autoPickup?: boolean;
  ledger?: LootLedger; ctx?: Partial<LootContext>;
} = {}): Setup {
  const { w, hero } = makeDungeonWorld({ seed: 7 });
  const sink = new FakeLootSink(o.capacity ?? 40);
  installLoot(w, {
    ledger: o.ledger ?? createLedger(99), ctx: { ...CTX, ...o.ctx }, sink, filter: o.filter ?? { commonBelow: 0, magicBelow: 0 },
    gather: o.gather ?? true, autoPickup: o.autoPickup ?? true, ...(o.ground ? { ground: o.ground } : {}),
  });
  const fx: FxEvent[] = [];
  const step = (intent: Partial<InputIntent> = {}, n = 1): void => {
    for (let i = 0; i < n; i++) {
      updateLoot(w, { ...emptyIntent(), ...intent });
      w.time += STEP;
      fx.push(...w.drainFx());
    }
  };
  return { w, hero: hero!, sink, fx, step };
}

/** A Common of a base at an item level (deterministic). */
function common(uid: string, itemLevel = 3, baseId = 'riding_boots'): ItemInstance {
  return rollItem(new Rng(1), { uid, rarity: 'common', itemLevel, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 2, playSec: 0, baseId, sockets: 0 });
}

const at = (item: ItemInstance, hero: Entity, dx: number, dy = 0, roomId = 0): GroundSnapshot => ({ item, x: hero.pos.x + dx, y: hero.pos.y + dy, roomId });

/** A hero position probe: the courtyard test world's hero spawn. */
function heroSpawn(): { x: number; y: number } {
  const m = createArenaMap();
  return { x: m.playerSpawn.x, y: m.playerSpawn.y };
}

const lootFx = (fx: FxEvent[], phase: string): Extract<FxEvent, { type: 'loot' }>[] =>
  fx.filter((f): f is Extract<FxEvent, { type: 'loot' }> => f.type === 'loot' && f.phase === phase);

const KILL: DamageSpec = { base: { physical: 1e6 }, tags: ['attack', 'melee'], canCrit: false, stagger: 0, knockback: 0, unscaled: true };

function enemy(w: World, key: string, kind: 'kill' | 'elite' = 'kill', defId = 'husk'): Entity {
  const sp = w.map.playerSpawn;
  const e = createEnemy(w, defId, { x: sp.x + 4, y: sp.y }, { spawnStyle: 'none' });
  registerLootSource(e, { kind, key, pos: { x: e.pos.x, y: e.pos.y }, roomId: 0 });
  return e;
}

describe('the lab is a no-op world', () => {
  it('without installLoot nothing is registered, swept, dropped or viewable', () => {
    const w = new World(createArenaMap(), 1);
    const e = createEnemy(w, 'husk', { x: 10, y: 10 });
    registerLootSource(e, { kind: 'kill', key: 'cy:1:p1:e1', pos: { x: 10, y: 10 }, roomId: 0 });
    killEntity(w, e, null, null);
    const rngBefore = w.rng.state;
    updateLoot(w, emptyIntent());
    dropFrom(w, { kind: 'chest', key: 'cy:1:chest', pos: { x: 10, y: 10 }, roomId: 0 });
    expect(lootView(w)).toBeNull();
    expect(lootLedger(w)).toBeNull();
    expect(lootStats(w)).toBeNull();
    expect(collectGround(w)).toEqual({ taken: 0, lost: 0, currency: 0 });
    expect(w.drainFx().filter((f) => f.type === 'loot' || f.type === 'currency')).toEqual([]);
    expect(w.rng.state).toBe(rngBefore);
  });
});

describe('walk-over pickup (SPEC §4.10)', () => {
  it(`takes a landed item within ${WALK_PICKUP_RADIUS} u of the hero, not one just outside`, () => {
    const p = heroSpawn();
    const hero = { pos: p } as Entity;
    const near = common('walknear000001'), far = common('walkfar0000001');
    const s = setup({ ground: [at(near, hero, WALK_PICKUP_RADIUS - 0.05), at(far, hero, 0, WALK_PICKUP_RADIUS + 0.05)] });
    const picked: string[] = [];
    s.w.events.on('itemPickedUp', (ev) => picked.push(`${ev.uid}:${ev.method}`));
    s.step();
    expect(s.sink.uids()).toEqual([near.uid]);
    expect(picked).toEqual([`${near.uid}:walk`]);
    expect(lootFx(s.fx, 'pickup').map((f) => [f.uid, f.method])).toEqual([[near.uid, 'walk']]);
    expect(lootView(s.w)!.ground.map((g) => g.item.uid)).toEqual([far.uid]);
    expect(lootStats(s.w)!.pickups.walk).toBe(1);
  });

  it('autoPickup off: nothing is walked over', () => {
    const p = heroSpawn();
    const s = setup({ autoPickup: false, ground: [at(common('walkoff0000001'), { pos: p } as Entity, 0.2)] });
    s.step({}, 10);
    expect(s.sink.bag).toEqual([]);
  });

  it(`a dropped item lands after ${LAND_SEC} s (FX 'land' once) and cannot be taken before`, () => {
    const s = setup({ autoPickup: false });
    dropFrom(s.w, { kind: 'chest', key: 'cy:1:chest', pos: { x: s.hero.pos.x, y: s.hero.pos.y }, roomId: 0 });
    s.fx.push(...s.w.drainFx());
    const ground = [...lootView(s.w)!.ground];
    expect(ground.length).toBeGreaterThanOrEqual(1);
    expect(lootFx(s.fx, 'drop').length).toBe(ground.length);
    // Before landing: even G (nearest, 2.5 u) takes nothing.
    s.step({ pickupNearest: true }, Math.floor(LAND_SEC / STEP) - 2);
    expect(s.sink.bag).toEqual([]);
    expect(lootFx(s.fx, 'land')).toEqual([]);
    s.step({}, 4);
    expect(lootFx(s.fx, 'land').length).toBe(ground.length);
    s.step({ pickupNearest: true });
    expect(s.sink.bag.length).toBe(1);
    s.step({}, 30);
    expect(lootFx(s.fx, 'land').length).toBe(ground.length + 0); // never twice
  });
});

/** Steps until a just-restored item has landed and sat out the gather hold. */
const HOLD_STEPS = Math.ceil((LAND_SEC + GATHER_HOLD_SEC) * 60) + 1;

describe('gather on clear (SPEC §4.10)', () => {
  it(`roomCleared queues every visible, non-veiled item of that room and moves one per ${GATHER_EVERY_STEPS} steps in drop order`, () => {
    const p = heroSpawn();
    const h = { pos: p } as Entity;
    const items = [common('gather00000001'), common('gather00000002'), common('gather00000003')];
    const veiled = sampleItem('veiledTreads');
    const otherRoom = common('gatherroom0005');
    const filtered = common('gatherhide0006', 1);
    const s = setup({
      autoPickup: false, filter: { commonBelow: 2, magicBelow: 0 },
      ground: [at(items[0], h, 5), at(veiled, h, 5.5), at(items[1], h, 6), at(otherRoom, h, 6.5, 0, 3), at(items[2], h, 7), at(filtered, h, 7.5)],
    });
    s.step({}, HOLD_STEPS); // restored items land, then sit GATHER_HOLD_SEC on the ground (Inc 1 fixer)
    s.w.events.emit('roomCleared', { roomId: 0 });
    const seen: number[] = [];
    for (let n = 0; n < 12; n++) { s.step(); seen.push(s.sink.bag.length); }
    expect(seen).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3, 3]);
    expect(s.sink.uids()).toEqual(items.map((i) => i.uid));
    expect(lootFx(s.fx, 'gather').map((f) => f.uid)).toEqual(items.map((i) => i.uid));
    expect(lootFx(s.fx, 'pickup').every((f) => f.method === 'gather')).toBe(true);
    // Veiled, filtered and other-room items stay.
    expect(lootView(s.w)!.ground.map((g) => g.item.uid).sort()).toEqual([veiled.uid, otherRoom.uid, filtered.uid].sort());
    expect(lootStats(s.w)!.pickups.gather).toBe(3);
  });

  it('gather off: roomCleared moves nothing', () => {
    const p = heroSpawn();
    const s = setup({ gather: false, autoPickup: false, ground: [at(common('gatheroff00001'), { pos: p } as Entity, 5)] });
    s.w.events.emit('roomCleared', { roomId: 0 });
    s.step({}, 20);
    expect(s.sink.bag).toEqual([]);
  });

  it('a full bag stops the gather: the rest stays on the ground, FX bagFull', () => {
    const p = heroSpawn();
    const h = { pos: p } as Entity;
    const items = [1, 2, 3, 4].map((k) => common(`gatherfull000${k}`));
    const s = setup({ capacity: 2, autoPickup: false, ground: items.map((it, k) => at(it, h, 4 + k)) });
    s.step({}, HOLD_STEPS);
    s.w.events.emit('roomCleared', { roomId: 0 });
    s.step({}, 30);
    expect(s.sink.uids()).toEqual([items[0].uid, items[1].uid]);
    expect(lootView(s.w)!.ground.map((g) => [g.item.uid, g.state])).toEqual([[items[2].uid, 'ground'], [items[3].uid, 'ground']]);
    expect(lootFx(s.fx, 'bagFull').length).toBe(1);
  });
});

describe('currency magnet (always, 2.5 u)', () => {
  it('takes a landed pile within 2.5 u into the wallet, not one beyond', () => {
    const s = setup({ autoPickup: false });
    const far = { x: s.hero.pos.x + 8, y: s.hero.pos.y };
    dropFrom(s.w, { kind: 'urn', key: 'cy:1:urn', pos: far, roomId: 0 }); // the urn always drops Ash U{2, 4}
    s.step({}, Math.ceil(LAND_SEC / STEP) + 1);
    const piles = lootView(s.w)!.currency;
    expect(piles.length).toBe(1);
    const pile = piles[0];
    s.hero.pos.x = pile.pos.x + MAGNET_RADIUS + 0.05; s.hero.pos.y = pile.pos.y;
    s.step({}, 3);
    expect(s.sink.wallet.ash).toBe(0);
    s.hero.pos.x = pile.pos.x + MAGNET_RADIUS - 0.05;
    s.step();
    expect(s.sink.wallet.ash).toBe(pile.amount);
    expect(pile.amount).toBeGreaterThanOrEqual(2);
    expect(lootView(s.w)!.currency).toEqual([]);
    expect(s.fx.filter((f) => f.type === 'currency' && f.phase === 'pickup').length).toBe(1);
  });
});

describe('bag full (SPEC §4.10)', () => {
  it('the item stays; FX bagFull at most every 5 s', () => {
    const p = heroSpawn();
    const s = setup({ capacity: 0, ground: [at(common('bagfull0000001'), { pos: p } as Entity, 0.3)] });
    s.step({}, 60 * 4);
    expect(lootFx(s.fx, 'bagFull').length).toBe(1);
    s.step({}, 60 * 2);
    expect(lootFx(s.fx, 'bagFull').length).toBe(2);
    expect(lootView(s.w)!.ground.length).toBe(1);
    expect(s.sink.bag).toEqual([]);
  });
});

describe('veiled relics', () => {
  it('walk-over reveals: FX reveal then pickup, the bag never holds a veiled item, namedFound and firstLegendary set', () => {
    const p = heroSpawn();
    const v = sampleItem('veiledTreads');
    const s = setup({ ground: [at(v, { pos: p } as Entity, 0.3)] });
    s.step();
    expect(s.sink.bag.length).toBe(1);
    expect(s.sink.bag[0].veiled).toBe(false);
    expect(s.sink.bag[0].uid).toBe(v.uid);
    const phases = s.fx.filter((f) => f.type === 'loot').map((f) => (f as Extract<FxEvent, { type: 'loot' }>).phase);
    expect(phases.indexOf('reveal')).toBeGreaterThanOrEqual(0);
    expect(phases.indexOf('reveal')).toBeLessThan(phases.indexOf('pickup'));
    const L = lootLedger(s.w)!;
    expect(L.namedFound).toEqual(['gravewalkers_treads']);
    expect(L.anchors.firstLegendary).toBe(true);
    expect(L.anchorFired.legendary).toBe(true);
    expect(lootStats(s.w)!.reveals).toBe(1);
  });
});

describe('tap and nearest pickup', () => {
  it('pickupId: exists, landed, not hidden, same room; during an encounter only within 3 u', () => {
    const p = heroSpawn();
    const h = { pos: p } as Entity;
    const near = common('tapnear0000001'), far = common('tapfar00000001'), room = common('taproom0000001'), hidden = common('taphide0000001', 1);
    const s = setup({ autoPickup: false, filter: { commonBelow: 2, magicBelow: 0 }, ground: [at(near, h, 2), at(far, h, 5), at(room, h, 0, 2, 4), at(hidden, h, -2)] });
    const gid = (uid: string): number => lootView(s.w)!.ground.find((g) => g.item.uid === uid)!.gid;
    const gHidden = gid(hidden.uid), gRoom = gid(room.uid), gFar = gid(far.uid), gNear = gid(near.uid);
    s.step({ pickupId: gHidden });
    s.step({ pickupId: gRoom });
    s.step({ pickupId: 9999 });
    expect(s.sink.bag).toEqual([]);
    // Sealed encounter: the far item (5 u) is refused, the near one (2 u) taken.
    s.w.director.dungeon!.sealed = true;
    s.step({ pickupId: gFar });
    expect(s.sink.bag).toEqual([]);
    s.step({ pickupId: gNear });
    expect(s.sink.uids()).toEqual([near.uid]);
    s.w.director.dungeon!.sealed = false;
    s.step({ pickupId: gFar });
    expect(s.sink.uids()).toEqual([near.uid, far.uid]);
    expect(lootFx(s.fx, 'pickup').map((f) => f.method)).toEqual(['tap', 'tap']);
    expect(lootStats(s.w)!.pickups.tap).toBe(2);
  });

  it('pickupNearest (keyboard G): the nearest visible item within 2.5 u', () => {
    const p = heroSpawn();
    const h = { pos: p } as Entity;
    const a = common('nearest0000001'), b = common('nearest0000002'), c = common('nearest0000003');
    const s = setup({ autoPickup: false, ground: [at(a, h, 2.2), at(b, h, -1.5), at(c, h, 0, 2.7)] });
    s.step({ pickupNearest: true });
    expect(s.sink.uids()).toEqual([b.uid]);
    s.step({ pickupNearest: true });
    expect(s.sink.uids()).toEqual([b.uid, a.uid]);
    s.step({ pickupNearest: true });
    expect(s.sink.uids()).toEqual([b.uid, a.uid]);
    expect(lootStats(s.w)!.pickups.nearest).toBe(2);
  });
});

describe('the step-6a sweep and the killed listener (SPEC §4.2 step 2)', () => {
  it('a kill by a procDepth 1 hit drops at once and grants XP, exactly once', () => {
    const s = setup({ ctx: { debugForce: 'magic' } });
    const e = enemy(s.w, 'cy:1:p1:e1');
    e.invulnerableUntil = 0;
    dealDamage(s.w, s.hero, e, { ...KILL, procDepth: 1 });
    expect(e.alive).toBe(false);
    expect(lootView(s.w)!.ground.length).toBe(1); // rolled inside the killed handler
    s.step({}, 5);
    const st = lootStats(s.w)!;
    expect(st.bySource.kill.sources).toBe(1);
    expect(st.xp).toBeCloseTo(killXp(3, 1, 2), 10);
    expect(lootLedger(s.w)!.rolledKeys).toEqual(['cy:1:p1:e1']);
  });

  it('with the killed emit dropped by the EventBus, the sweep still drops exactly once', () => {
    const s = setup({ ctx: { debugForce: 'magic' } });
    const e = enemy(s.w, 'cy:1:p1:e2');
    s.w.events.maxDepth = 0; // every emit is dropped (as at nesting 8)
    killEntity(s.w, e, s.hero, KILL);
    expect(s.w.events.droppedEvents).toBeGreaterThan(0);
    s.w.events.maxDepth = 8;
    expect(lootView(s.w)!.ground.length).toBe(0);
    s.step();
    expect(lootView(s.w)!.ground.length).toBe(1);
    s.w.events.emit('killed', { target: e, killer: s.hero, spec: KILL }); // a late emit changes nothing
    s.step({}, 5);
    expect(lootStats(s.w)!.bySource.kill.sources).toBe(1);
    expect(lootStats(s.w)!.xp).toBeCloseTo(killXp(3, 1, 2), 10);
  });

  it('a key already in ledger.rolledKeys drops nothing and grants no XP (resume, re-kill)', () => {
    const ledger = createLedger(99);
    ledger.rolledKeys.push('cy:1:p1:e3');
    const s = setup({ ledger, ctx: { debugForce: 'rare' } });
    const e = enemy(s.w, 'cy:1:p1:e3', 'elite');
    killEntity(s.w, e, s.hero, KILL);
    s.step({}, 3);
    const st = lootStats(s.w)!;
    expect(lootView(s.w)!.ground).toEqual([]);
    expect(lootView(s.w)!.currency).toEqual([]);
    expect(st.skippedKeys).toBe(1);
    expect(st.xp).toBe(0);
    expect(st.bySource.elite).toBeUndefined();
  });

  it('summons and dummies are never sources: no drop, no XP', () => {
    const s = setup();
    const sp = s.w.map.playerSpawn;
    const caller = enemy(s.w, 'cy:1:p1:e4', 'kill', 'bone_caller');
    const summon = createEnemy(s.w, 'husk', { x: sp.x + 3, y: sp.y + 1 }, { summonerId: caller.id });
    expect(summon.data[SUMMONER_KEY]).toBe(caller.id);
    const dummy = createEnemy(s.w, 'training_dummy', { x: sp.x - 3, y: sp.y });
    killEntity(s.w, summon, s.hero, KILL);
    dealDamage(s.w, s.hero, dummy, KILL);
    s.step({}, 3);
    expect(dummy.alive).toBe(true);
    expect(lootStats(s.w)!.bySource).toEqual({});
    expect(lootStats(s.w)!.xp).toBe(0);
    expect(lootLedger(s.w)!.rolledKeys).toEqual([]);
  });

  it('the runtime owns a copy of the ledger: the given ledger is never mutated', () => {
    const ledger = createLedger(5);
    const before = JSON.stringify(ledger);
    const s = setup({ ledger });
    dropFrom(s.w, { kind: 'chest', key: 'cy:1:chest', pos: { x: s.hero.pos.x + 6, y: s.hero.pos.y }, roomId: 0 });
    expect(JSON.stringify(ledger)).toBe(before);
    expect(lootLedger(s.w)!.rolledKeys).toEqual(['cy:1:chest']);
    expect(lootLedger(s.w)!.rollsSinceLegendary).toBeGreaterThan(0);
  });
});

describe('suppression, debugForce, cap, run end', () => {
  it('an item whose uid the sink already knows is dropped and counted ("suppressed duplicate")', () => {
    const s = setup();
    s.sink.knownElsewhere.add(itemUid(99, 'cy:1:chest', 0));
    dropFrom(s.w, { kind: 'chest', key: 'cy:1:chest', pos: { x: s.hero.pos.x + 6, y: s.hero.pos.y }, roomId: 0 });
    expect(lootStats(s.w)!.suppressedDuplicates).toBe(1);
    expect(lootView(s.w)!.ground.some((g) => g.item.uid === itemUid(99, 'cy:1:chest', 0))).toBe(false);
  });

  it('debugForce: the next rolled source\'s first item is that rarity (source "debug"), then it is cleared', () => {
    const s = setup({ ctx: { debugForce: 'rare' } });
    dropFrom(s.w, { kind: 'chest', key: 'cy:1:chest', pos: { x: s.hero.pos.x + 6, y: s.hero.pos.y }, roomId: 0 });
    const first = lootView(s.w)!.ground[0].item;
    expect(first.rarity).toBe('rare');
    expect(first.acquired.source).toBe('debug');
    expect(lootStats(s.w)!.roll.debugForced).toBe(1);
    for (let k = 1; k <= 20; k++) dropFrom(s.w, { kind: 'kill', key: `cy:1:p2:e${k}`, pos: { x: s.hero.pos.x + 6, y: s.hero.pos.y }, roomId: 0 });
    expect(lootStats(s.w)!.roll.debugForced).toBe(1);
    expect(lootView(s.w)!.ground.slice(1).every((g) => g.item.rarity !== 'rare' && g.item.acquired.source !== 'debug')).toBe(true);
  });

  it(`more than ${GROUND_CAP} live items: the oldest Common becomes ${GROUND_CONVERT_ASH} Grave Ash (no RNG)`, () => {
    const p = heroSpawn();
    const h = { pos: p } as Entity;
    const items = Array.from({ length: GROUND_CAP }, (_, k) => common(`groundcap${String(k).padStart(5, '0')}`));
    const s = setup({ autoPickup: false, ground: items.map((it, k) => at(it, h, 6 + (k % 6) * 0.5, (Math.floor(k / 6) - 2) * 0.5)) });
    const rng = s.w.rng.state;
    s.step();
    dropFrom(s.w, { kind: 'chest', key: 'cy:1:chest', pos: { x: p.x - 6, y: p.y }, roomId: 0 });
    const g = lootView(s.w)!.ground;
    const added = lootStats(s.w)!.bySource.chest.items;
    const n = added.common + added.magic + added.rare;
    expect(g.length).toBe(GROUND_CAP);
    expect(lootStats(s.w)!.converted).toBe(n);
    expect(s.sink.wallet.ash).toBe(GROUND_CONVERT_ASH * n);
    expect(g.some((x) => x.item.uid === items[0].uid)).toBe(false);
    expect(s.w.drainFx().filter((f) => f.type === 'currency' && f.phase === 'convert').length).toBe(n);
    expect(s.w.rng.state).toBe(rng);
  });

  it('courtyard run end: every visible item goes into the bag while space remains, the rest is lost; piles go to the wallet', () => {
    const p = heroSpawn();
    const h = { pos: p } as Entity;
    const items = [1, 2, 3].map((k) => common(`runend000000${k}`));
    const hidden = common('runendhidden01', 1);
    const s = setup({ capacity: 2, autoPickup: false, filter: { commonBelow: 2, magicBelow: 0 }, ground: [...items.map((it, k) => at(it, h, 6 + k)), at(hidden, h, -6)] });
    dropFrom(s.w, { kind: 'urn', key: 'cy:1:urn', pos: { x: p.x, y: p.y + 6 }, roomId: 0 });
    const ash = lootView(s.w)!.currency.reduce((a, c) => a + c.amount, 0);
    // The best items take the last cells (Inc 1 fixer): highest rarity first, then the newest drop.
    const rank: Record<string, number> = { mythic: 5, legendary: 4, set: 3, rare: 2, magic: 1, common: 0 };
    const expected = lootView(s.w)!.ground.filter((g) => !g.hidden && g.state !== 'taken')
      .sort((a, b) => rank[b.item.rarity] - rank[a.item.rarity] || b.gid - a.gid).slice(0, 2).map((g) => g.item.uid);
    s.w.drainFx();
    const r = collectGround(s.w);
    expect(r.taken).toBe(2);
    expect(r.lost).toBeGreaterThanOrEqual(2); // two of the three restored Commons and the urn item
    expect(r.currency).toBe(ash);
    expect(s.sink.wallet.ash).toBe(ash);
    expect(s.sink.uids()).toEqual(expected);
    expect(expected).not.toContain(items[0].uid); // the oldest Common is the one lost
    expect(lootStats(s.w)!.pickups.runEnd).toBe(2);
    // Fix 2 (QA LIFE-2): every banked pile emits the magnet path's currency pickup FX (report v3 counts currency
    // from it), so the run-end Ash reaches the report's "currency +N" as it reaches the wallet.
    expect(ash).toBeGreaterThan(0);
    const fxAsh = s.w.drainFx().filter((f) => f.type === 'currency' && f.phase === 'pickup').reduce((a, f) => a + (f as { amount: number }).amount, 0);
    expect(fxAsh).toBe(r.currency);
  });
});

describe('XP formula (SPEC §5.2)', () => {
  it('baseXp × (1 + 0.12 (a − 1)) × gap, gap = max(0.25, 1 − 0.08 × max(0, |L − a| − 3))', () => {
    expect(killXp(3, 1, 2)).toBeCloseTo(3 * 1.12, 10);
    expect(killXp(10, 4, 4)).toBeCloseTo(10 * 1.36, 10);
    expect(killXp(10, 10, 4)).toBeCloseTo(10 * 1.36 * (1 - 0.08 * 3), 10);
    expect(killXp(10, 20, 2)).toBeCloseTo(10 * 1.12 * 0.25, 10);
    expect(killXp(0, 1, 2)).toBe(0);
  });
});

describe('a full Courtyard Spoils run (stream B director, skilled bot, immortal)', () => {
  it('every registered spawn rolls exactly once, plus the urn and the reliquary; no summon is a source; the pickup routes work', () => {
    const seed = 11;
    const w = new World(createArenaMap(), seed);
    const sp = w.map.playerSpawn;
    const hero = createHero(w, { x: sp.x, y: sp.y }, { heroId: 'loot-run', level: 1, xp: 0, equipped: { weapon: starterWeapon('starterweapon1') }, carry: null });
    startCourtyard(w, { runSeed: seed, run: 1, heroLevel: 1, areaLevel: 2 });
    const sink = new FakeLootSink(40);
    installLoot(w, { ledger: createLedger(seed), ctx: { ...CTX, firstRuns: true }, sink, filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup: true });
    const killed: Entity[] = [];
    const drops: string[] = [];
    w.events.on('killed', ({ target }) => { killed.push(target); });
    w.events.on('itemDropped', ({ uid }) => { drops.push(uid); });
    const bot = withRoomNav(makeBot('skilled', seed), { loot: true });
    for (let n = 0; n < 600 * 60 && !w.director.dungeon?.exit; n++) {
      if (hero.health) hero.health.hp = hero.health.max;
      stepWorld(w, bot.intent(w), SIM_DT);
      w.drainFx();
      w.hitstop = 0;
    }
    expect(w.director.dungeon?.exit?.kind).toBe('runEnd');
    const L = lootLedger(w)!;
    const registered = killed.filter((e) => REGISTRY.has(e));
    const summons = killed.filter((e) => e.data[SUMMONER_KEY] !== undefined);
    for (const e of summons) expect(REGISTRY.has(e)).toBe(false);
    const keys = registered.map((e) => REGISTRY.get(e)!.key);
    expect(new Set(L.rolledKeys).size).toBe(L.rolledKeys.length);
    expect([...L.rolledKeys].sort()).toEqual([...keys, courtyardUrnKey(1), courtyardChestKey(1)].sort());
    const st = lootStats(w)!;
    expect((st.bySource.kill?.sources ?? 0) + (st.bySource.elite?.sources ?? 0)).toBe(registered.length);
    expect(st.bySource.urn.sources).toBe(1);
    expect(st.bySource.chest.sources).toBe(1);
    expect(st.bySource.urn.items.common).toBe(0); // the first-runs urn: Magic or better
    expect(new Set(drops).size).toBe(drops.length);
    expect(st.suppressedDuplicates).toBe(0);
    expect(drops.length).toBeGreaterThanOrEqual(3);
    collectGround(w);
    expect(sink.bag.length).toBe(drops.length);
    expect(new Set(sink.uids()).size).toBe(sink.bag.length);
    expect(sink.wallet.ash).toBeGreaterThan(0);
    expect(st.xp).toBeGreaterThan(0);
  });
});
