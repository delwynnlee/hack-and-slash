/**
 * Fix 2 regressions for the gather hold (QA LOOT-V2-1; SPEC §4.10 r2.3, §4.11). A fresh drop at a clear (the
 * opening urn's item, the last kill's drop) "waits on the ground first, so it is seen with its beam, ring and
 * label": through GATHER_HOLD_SEC after landing it stays state 'ground' (render labels and hit-tests only 'ground'
 * items), so it can be read and tapped; only then does it turn 'gathering' and fly to the bag.
 *  - real courtyard runs: every fresh item of clear 1 spends landed steps in 'ground' and is gathered after the hold;
 *  - walk-over and a label tap can take a held item, and the gather queue never takes it twice;
 *  - an item hidden by the loot filter during its hold and then shown again is never gathered (§4.11);
 *  - the ground cap never converts a held, queued Common (an item is never both Ash and in the bag).
 */
import { describe, expect, it } from 'vitest';
import { GATHER_HOLD_SEC, GROUND_CAP, LAND_SEC } from '../src/content/loot/rules';
import { Rng } from '../src/core/rng';
import { createArenaMap } from '../src/sim/arena';
import { killEntity } from '../src/sim/combat';
import { createHero } from '../src/sim/hero/create';
import { rollItem, starterWeapon } from '../src/sim/items/roll';
import { spawnDrops } from '../src/sim/loot/ground';
import { beginRun, createLedger } from '../src/sim/loot/ledger';
import { installLoot, lootView, setLootFilter } from '../src/sim/loot/runtime';
import { WORLDS } from '../src/sim/loot/state';
import type { GroundItem } from '../src/sim/loot/types';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { makeDungeonWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';

function setup(cap = 40, autoPickup = false) {
  const w = new World(createArenaMap(), 3);
  const sp = w.map.playerSpawn;
  const hero = createHero(w, { x: sp.x, y: sp.y }, { heroId: 'p', level: 5, xp: 0, equipped: { weapon: starterWeapon('pstarter000001') }, carry: null });
  const sink = new FakeLootSink(cap);
  installLoot(w, {
    ledger: createLedger(1), sink, filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup,
    ctx: { areaId: 'courtyard', areaLevel: 4, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: false },
  });
  const mk = (uid: string, rarity: 'common' | 'magic' | 'rare') => rollItem(new Rng(uid.length), { uid, rarity, itemLevel: 2, source: 'kill', areaId: 'courtyard', areaLevel: 4, heroLevel: 5, playSec: 0, baseId: 'kettle_hat' });
  const put = (gid: number, item: ReturnType<typeof mk>, pos: { x: number; y: number }, landAt: number, roomId = 0): GroundItem => {
    const g: GroundItem = { gid, item, pos: { ...pos }, from: { ...pos }, landAt, roomId, hidden: false, state: 'ground' };
    (lootView(w)!.ground as GroundItem[]).push(g);
    return g;
  };
  return { w, hero, sink, mk, put, sp };
}

describe('gather hold: fresh drops stay labelled and tappable (QA LOOT-V2-1)', () => {
  it.each([1, 2, 3])('courtyard seed %i: the clear-1 fresh items are state ground through the hold, then gathered', (seed) => {
    const { w, hero } = makeDungeonWorld({ seed, heroLevel: 1, areaLevel: 2 });
    const sink = new FakeLootSink(40);
    installLoot(w, {
      ledger: beginRun(createLedger(seed)), sink, filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup: true,
      ctx: { areaId: 'courtyard', areaLevel: 2, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: true, debugForce: 'magic' },
    });
    let clears = 0, clearT = -1;
    w.events.on('roomCleared', () => { clears++; if (clears === 1) clearT = w.time; });
    const fresh = new Map<number, { landAt: number; ground: number; gathering: number; takenAt: number | null }>();
    for (let n = 0; n < 60 * 150 && clears < 2; n++) {
      if (hero!.health) hero!.health.hp = hero!.health.max;
      if (w.director.phase === 'fighting') for (const e of w.entities) if (e.kind === 'enemy' && e.alive && !e.remove) killEntity(w, e, hero!, null);
      const before = clears;
      stepWorld(w, emptyIntent(), SIM_DT);
      w.hitstop = 0;
      for (const f of w.drainFx()) {
        if (f.type !== 'loot' || f.phase !== 'drop' || before !== 0 || clears !== 1) continue;
        const g = lootView(w)!.ground.find((x) => x.gid === f.gid)!;
        fresh.set(f.gid, { landAt: g.landAt, ground: 0, gathering: 0, takenAt: null });
      }
      for (const [gid, t] of fresh) {
        if (t.takenAt !== null) continue;
        const g = lootView(w)!.ground.find((x) => x.gid === gid);
        if (!g || g.state === 'taken') { t.takenAt = w.time; continue; }
        if (w.time < g.landAt) continue;
        if (w.time < g.landAt + GATHER_HOLD_SEC) { if (g.state === 'ground') t.ground++; else t.gathering++; }
      }
    }
    expect(clearT).toBeGreaterThan(0);
    expect(fresh.size).toBeGreaterThanOrEqual(1);
    for (const t of fresh.values()) {
      expect(t.ground, 'landed steps inside the hold in state ground').toBeGreaterThan(50);
      expect(t.gathering, 'landed steps inside the hold in state gathering').toBe(0);
      expect(t.takenAt, 'gathered after the hold').not.toBeNull();
      expect(t.takenAt! - t.landAt).toBeGreaterThanOrEqual(GATHER_HOLD_SEC - 1e-9);
    }
  });

  it('walk-over takes a held item during the hold; the gather queue does not take it again', () => {
    const { w, hero, sink, mk, put } = setup(40, true);
    const g = put(1, mk('held000000001', 'magic'), hero.pos, w.time + LAND_SEC);
    w.events.emit('roomCleared', { roomId: 0 });
    let takenAt = -1;
    for (let i = 0; i < 180; i++) {
      stepWorld(w, emptyIntent(), SIM_DT);
      if (takenAt < 0 && g.state === 'taken') takenAt = w.time;
    }
    expect(takenAt).toBeGreaterThanOrEqual(g.landAt);
    expect(takenAt).toBeLessThan(g.landAt + GATHER_HOLD_SEC);
    expect(sink.uids()).toEqual(['held000000001']);
    expect(WORLDS.get(w)!.gatherQueue).toHaveLength(0);
  });

  it('a label tap takes a held item during the hold', () => {
    const { w, hero, sink, mk, put } = setup(40, false);
    const g = put(7, mk('tapheld000001', 'magic'), { x: hero.pos.x + 1.5, y: hero.pos.y }, w.time + LAND_SEC);
    w.events.emit('roomCleared', { roomId: 0 });
    while (w.time < g.landAt + 0.2) stepWorld(w, emptyIntent(), SIM_DT);
    expect(g.state).toBe('ground');
    stepWorld(w, { ...emptyIntent(), pickupId: 7 }, SIM_DT);
    expect(g.state).toBe('taken');
    for (let i = 0; i < 120; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(sink.uids()).toEqual(['tapheld000001']);
  });

  it('hidden by the loot filter during the hold and shown again: never gathered (SPEC §4.11)', () => {
    const { w, sink, mk, put, sp } = setup(40, false);
    const far = { x: sp.x + 6, y: sp.y };
    // Old Commons ahead of it in the queue, so the held Magic is not the queue head while it is hidden.
    for (let k = 0; k < 4; k++) put(1 + k, mk(`old00000000${k}`, 'common'), far, 0);
    const g = put(9, mk('hide000000001', 'magic'), far, w.time + LAND_SEC);
    w.events.emit('roomCleared', { roomId: 0 });
    stepWorld(w, emptyIntent(), SIM_DT);
    setLootFilter(w, { commonBelow: 0, magicBelow: 10 });
    expect(g.hidden).toBe(true);
    stepWorld(w, emptyIntent(), SIM_DT);
    setLootFilter(w, { commonBelow: 0, magicBelow: 0 });
    expect(g.hidden).toBe(false);
    for (let i = 0; i < 240; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(sink.bag.map((i) => i.rarity)).toEqual(['common', 'common', 'common', 'common']);
    expect(g.state).toBe('ground');
  });

  it('the ground cap never converts a held, queued Common: an item is never both Ash and in the bag', () => {
    const { w, sink, mk, put, sp } = setup(40, false);
    const far = { x: sp.x + 6, y: sp.y };
    // The oldest live Common is the fresh drop of the cleared room 0; the rest lie in another room.
    const held = put(1, mk('held000000002', 'common'), far, w.time + LAND_SEC, 0);
    for (let k = 0; k < GROUND_CAP - 1; k++) put(2 + k, mk(`other${String(k).padStart(8, '0')}`, 'common'), far, 0, 1);
    w.events.emit('roomCleared', { roomId: 0 });
    stepWorld(w, emptyIntent(), SIM_DT);
    expect(WORLDS.get(w)!.gatherQueue).toContain(held);
    // One more drop during the hold: live count GROUND_CAP + 1, so the cap converts the oldest convertible Common.
    w.drainFx();
    spawnDrops(WORLDS.get(w)!, [{ kind: 'item', item: mk('extra00000001', 'common') }], far, 1, 'extra', 'kill');
    const converted = w.drainFx().filter((f) => f.type === 'currency' && f.phase === 'convert').map((f) => (f as { gid: number }).gid);
    expect(converted).toHaveLength(1);
    expect(converted[0]).not.toBe(held.gid);
    for (let i = 0; i < 180; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(sink.uids()).toContain('held000000002');
    const live = lootView(w)!.ground.filter((g) => g.state !== 'taken').length;
    expect(sink.bag.length + live + converted.length).toBe(GROUND_CAP + 1);
  });
});
