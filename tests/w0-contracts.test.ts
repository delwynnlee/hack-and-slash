/**
 * M2 W0 contracts, LEAD part (M2_PLAN §2.4, §2.5): the lead-owned pure helpers (`hash32`, `hashString64`), the
 * stat-id contract (24 ids, pools and clamps, SPEC §2.3), the lead-owned FEATURES values and the test helpers in
 * tests/helpers/** that every stream builds on. Nothing here pins a stream's stub.
 *
 * Each stream's W0 stub expectations live in a file under that stream's OWN test globs, so replacing a stub
 * means editing only your own file (M2_PLAN §1.9): A tests/item-w0-stubs.test.ts and tests/loot-w0-stubs.test.ts;
 * B tests/dungeon-w0-stubs.test.ts; C tests/hero-w0-stubs.test.ts and tests/persist-w0-settings.test.ts;
 * E tests/ui-w0-callbacks.test.ts; F tests/app-w0-features.test.ts, tests/input-w0-bag.test.ts and
 * tests/audio-w0-stubs.test.ts. When you replace a stub, move or delete its expectation there.
 */
import { describe, expect, it } from 'vitest';
import { FEATURE_IDS, FEATURES, Features, PREVIEW_KEY } from '../src/app/features';
import { clearEdges } from '../src/app/intentEdges';
import { hash32, hashString, hashString64 } from '../src/core/rng';
import { dungeonHud } from '../src/sim/dungeon/director';
import type { ItemInstance } from '../src/sim/items/types';
import { Stats } from '../src/sim/stats';
import { emptyIntent, type StatModifier } from '../src/sim/types';
import { GROUND_SAVED_PER_FLOOR } from '../src/content/loot/rules';
import { RUN_GROUND_MAX } from '../src/meta/types';
import { roomProgress } from '../src/sim/dungeon/director';
import { chamberSeed } from '../src/sim/dungeon/flow';
import { mapDungeonInfo } from '../src/sim/dungeon/layout';
import { makeChamberWorld, makeDungeonWorld } from './helpers/dungeonWorld';
import { FakeLootSink } from './helpers/fakeLootSink';
import { FaultyStorage, QuotaError } from './helpers/faultyStorage';
import { driveFrame, edgesOf } from './helpers/frameDriver';
// Inc 3 W0 delta (lead)
import { createArenaMap } from '../src/sim/arena';
import { VIGIL_BOSS_ID } from '../src/content/dungeons/ossuary/boss';
import { NAMED } from '../src/content/items/named';
import { NAMED_POOL, poolRank, worldLootPool } from '../src/content/items/pools';
import { fieldsView } from '../src/sim/fields';
import { ossuaryVigilKey } from '../src/sim/dungeon/keys';
import { HERO_POWER_COOLDOWNS_KEY as CARRY_KEY_HERO } from '../src/sim/hero/create';
import { HERO_POWER_COOLDOWNS_KEY as CARRY_KEY_CLOCK } from '../src/sim/items/powers/clock';
import { POWER_IMPLS } from '../src/sim/items/powers';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { World } from '../src/sim/world';
import type { BossHudState, DamageSpec, EnemyBehaviour, FxEvent, GameEvents, PowerFxKind, SfxId } from '../src/sim/types';
import { powerWorld, countingCtx } from './helpers/powers';
import { sampleNamedItem } from './fixtures/items/sampleNamed';

/** A minimal valid item for the helper tests (no dependency on any stream's stub or fixture). */
const plainItem = (uid: string): ItemInstance => ({
  uid, defVersion: 1, baseId: 'greatsword', baseTier: 1, rarity: 'common', itemLevel: 1, requiredLevel: 1, affixes: [],
  sockets: { max: 0, glyphs: [], bored: false }, enhance: 0, marks: { left: 0, max: 0 }, condition: 'sound', veiled: false,
  acquired: { at: 0, playSec: 0, source: 'debug', areaId: 'courtyard', areaLevel: 1, heroLevel: 1 },
  flags: { favourite: false, junk: false, seen: true },
});

describe('core/rng: hash32 and hashString64 (SPEC §2.3, §2.7)', () => {
  it('hash32 is a deterministic, order- and length-sensitive uint32', () => {
    expect(hash32(1, 2, 3)).toBe(hash32(1, 2, 3));
    expect(hash32(1, 2)).not.toBe(hash32(2, 1));
    expect(hash32(0)).not.toBe(hash32(0, 0));
    for (const v of [hash32(), hash32(0xffffffff, -1, 3.7), hash32(12345, hashString('cy:3:p2:e4'), 0)]) {
      expect(Number.isInteger(v) && v >= 0 && v <= 0xffffffff).toBe(true);
    }
  });

  it('hashString64: 14 base-36 chars, lane A = FNV-1a, no collisions over 200 000 drop keys', () => {
    const u = hashString64('o:7:d1:f2:r9:chest1:1');
    expect(u).toMatch(/^[0-9a-z]{14}$/);
    expect(u.slice(0, 7)).toBe(hashString('o:7:d1:f2:r9:chest1:1').toString(36).padStart(7, '0'));
    const seen = new Set<string>();
    for (let run = 0; run < 100; run++) for (let s = 0; s < 1000; s++) for (let r = 0; r < 2; r++) seen.add(hashString64(`cy:${run}:p${s % 7}:e${s}:${r}`));
    expect(seen.size).toBe(200_000);
  });
});

describe('sim/stats: the 24 M2 stat ids (SPEC §2.3)', () => {
  it('defaults, pools and clamps', () => {
    const s = new Stats();
    expect(s.get('knockbackTaken')).toBe(1);
    expect(s.get('addedFire')).toBe(0);
    const mods: StatModifier[] = [
      { stat: 'bleedChance', kind: 'flat', value: 1.7, source: 't' },
      { stat: 'resourceCostReduction', kind: 'flat', value: 0.95, source: 't' },
      { stat: 'potionCharges', kind: 'flat', value: 5.6, source: 't' },
      { stat: 'knockbackTaken', kind: 'flat', value: -3, source: 't' },
      { stat: 'damageVsElites', kind: 'increased', value: 0.2, source: 't' },
    ];
    for (const m of mods) s.addModifier(m);
    expect(s.get('bleedChance')).toBe(1);
    expect(s.get('resourceCostReduction')).toBe(0.8);
    expect(s.get('potionCharges')).toBe(3);
    expect(s.get('knockbackTaken')).toBe(0);
    expect(s.get('damageVsElites')).toBeCloseTo(0.2); // a pool: base + flat + increased
    s.removeBySource('t');
    s.addModifier({ stat: 'potionCharges', kind: 'flat', value: 1.9, source: 't' });
    expect(s.get('potionCharges')).toBe(1);
  });
});

describe('FEATURES values (lead-owned, M2_PLAN §2.2, §3.4, SPEC §2.6)', () => {
  it('Inc 2 integrated: courtyard, manifestIcons, ossuary and forge on; preview features opt in separately', () => {
    expect(FEATURES.courtyard).toBe('on');
    expect(FEATURES.manifestIcons).toBe('on');
    expect([FEATURES.ossuary, FEATURES.forge, FEATURES.floorView]).toEqual(['on', 'on', 'preview']);
    const inc2 = ['courtyard', 'manifestIcons', 'ossuary', 'forge', 'floorView', 'vigil', 'named'];
    for (const id of FEATURE_IDS) if (!inc2.includes(id)) expect(FEATURES[id], id).toBe('off');
  });

  it('every device sees the Ossuary and the Forge; the floor view still needs the opt-in', () => {
    const plain = new Features(FEATURES, new FaultyStorage(), false);
    expect([plain.enabled('ossuary'), plain.enabled('forge'), plain.enabled('floorView')]).toEqual([true, true, false]);
    const opted = new Features(FEATURES, new FaultyStorage({}, { [PREVIEW_KEY]: '["floorView"]' }), false);
    expect(opted.enabled('floorView')).toBe(true);
    // The single-file build forces off only side-file features.
    const single = new Features(FEATURES, new FaultyStorage(), true);
    expect([single.enabled('ossuary'), single.enabled('manifestIcons')]).toEqual([true, false]);
  });
});

describe('test helpers (tests/helpers/**, lead)', () => {
  it('clearEdges clears the M2 pickup edges; the frame driver samples once per frame', () => {
    const i = emptyIntent();
    i.pickupId = 7; i.pickupNearest = true; i.attackPressed = true;
    clearEdges(i);
    expect([i.pickupId, i.pickupNearest, i.attackPressed]).toEqual([null, false, false]);
    const seen: ReturnType<typeof edgesOf>[] = [];
    const samples = driveFrame(3, () => ({ ...emptyIntent(), pickupNearest: true, pickupId: 4, dodgePressed: true }), (intent) => seen.push(edgesOf(intent)));
    expect(samples).toBe(1);
    expect(seen.map((e) => [e.pickupId, e.pickupNearest, e.dodge])).toEqual([[4, true, true], [null, false, false], [null, false, false]]);
  });

  it('FaultyStorage refuses writes after k writes, by key and over quota', () => {
    const s = new FaultyStorage({ failAfterWrites: 1 });
    s.setItem('a', '1');
    expect(() => s.setItem('b', '2')).toThrow(QuotaError);
    expect(s.writtenKeys()).toEqual(['a']);
    const q = new FaultyStorage({ quotaChars: 10, failKeys: /^hc\.run\./ });
    expect(() => q.setItem('hc.run.h', 'x')).toThrow(QuotaError);
    q.setItem('k', '12345');
    expect(() => q.setItem('k2', '12345')).toThrow(QuotaError);
    expect(q.totalChars()).toBe(6);
  });

  it('FakeLootSink honours its capacity and logs every call', () => {
    const sink = new FakeLootSink(1);
    const item = plainItem('u1');
    expect(sink.tryTakeItem(item)).toBe(true);
    expect(sink.tryTakeItem(plainItem('u2'))).toBe(false);
    sink.addCurrency('ash', 2);
    expect(sink.knownUid(item.uid)).toBe(true);
    expect(sink.calls.map((c) => c.op)).toEqual(['take', 'take', 'currency', 'known']);
    expect(sink.wallet.ash).toBe(2);
  });

  it('makeDungeonWorld: a courtyard world in dungeon mode with the hero (SPEC §6.11 guarantees only)', () => {
    const { w, hero, room } = makeDungeonWorld({ areaLevel: 3, heroLevel: 4 });
    expect(w.director.mode).toBe('dungeon');
    expect(dungeonHud(w)).toMatchObject({ areaId: 'courtyard', areaLevel: 3, roomRole: 'courtyard' });
    expect(hero?.player?.level).toBe(4);
    expect(w.player()).toBe(hero);
    expect(room.role).toBe('courtyard');
  });
});

describe('Inc 2 W0 delta: lead helpers and cross-file invariants', () => {
  it('makeChamberWorld: an Ossuary chamber (or floor) world built as F builds one — seeded by chamberSeed, hero then startDungeonRoom', () => {
    const c = makeChamberWorld({ roomId: 4, start: { visit: 2 } });
    expect(c.w.director.mode).toBe('dungeon');
    expect(dungeonHud(c.w)).toMatchObject({ areaId: 'ossuary', roomId: 4, floor: 1 });
    expect(mapDungeonInfo(c.w.map)).toMatchObject({ presentation: 'chamber', roomId: 4 });
    expect(c.hero?.player?.heroId).toBe('hero-test');
    expect(c.w.player()).toBe(c.hero);
    expect(c.start).toMatchObject({ run: 1, arrival: 'entry', visit: 2, urnPending: true });
    expect(roomProgress(c.w)?.roomId).toBe(4);
    const again = makeChamberWorld({ roomId: 4, start: { visit: 2 } });
    expect(again.w.rng.state).toBe(c.w.rng.state);
    expect(makeChamberWorld({ roomId: 4 }).w.rng.state).not.toBe(c.w.rng.state);
    expect(chamberSeed(c.layout, 4, 2, 0)).toBeTypeOf('number');
    const sealed = makeChamberWorld({ roomId: 4, sealed: true });
    expect([...sealed.w.map.solid]).not.toEqual([...sealed.w.map.wallMask!]);
    expect([...sealed.w.map.wallMask!]).toEqual([...c.w.map.wallMask!]);
    const f = makeChamberWorld({ presentation: 'floor', hero: false });
    expect(f.hero).toBeNull();
    expect(mapDungeonInfo(f.w.map)?.presentation).toBe('floor');
  });

  it('RUN_GROUND_MAX (meta/types, read by persist) equals the loot rule GROUND_SAVED_PER_FLOOR (content)', () => {
    expect(RUN_GROUND_MAX).toBe(GROUND_SAVED_PER_FLOOR);
  });
});

describe('Inc 3 W0 delta: the lead-owned contract and cross-file invariants (docs/M2_INC3_HANDOFF.md)', () => {
  // Compile-time pins of the SPEC §2.3 Inc 3 delta in sim/types.ts (a signature change fails `tsc`).
  const behaviour: EnemyBehaviour = 'boss_vigil';
  const spec: Pick<DamageSpec, 'fromStatus'> = { fromStatus: 'poison' };
  const bossFx: FxEvent = { type: 'boss', event: 'defeated', phase: 2, entityId: 7 };
  const powerFx: PowerFxKind = 'moteBurst';
  const boss: BossHudState = { entityId: 7, name: 'The Ashen Vigil', phase: 1, phases: 2 };
  const phaseEv: GameEvents['bossPhase'] = { boss: {} as GameEvents['bossPhase']['boss'], phase: 1 };
  const sfx: SfxId[] = ['boss_choir', 'ember_lane'];

  it('sim/types.ts additions (EnemyBehaviour, DamageSpec.fromStatus, FxEvent boss / power, DungeonHudState.boss, GameEvents.bossPhase, SfxIds)', () => {
    expect([behaviour, spec.fromStatus, bossFx.type, powerFx, boss.phases, phaseEv.phase, sfx.length]).toEqual(['boss_vigil', 'poison', 'boss', 'moteBurst', 2, 1, 2]);
  });

  it("the fields step hook is a no-op for a world without fields (the lab arena): no field state, the world's rng untouched by it", () => {
    const w = new World(createArenaMap(), 3);
    for (let i = 0; i < 30; i++) stepWorld(w, emptyIntent(), SIM_DT);
    expect(fieldsView(w)).toHaveLength(0);
  });

  it('one carry key for the power cooldowns (hero/create.ts re-exports clock.ts); one boss id across named sources and drop keys', () => {
    expect(CARRY_KEY_HERO).toBe(CARRY_KEY_CLOCK);
    expect(CARRY_KEY_HERO).toBe('hero.powerCooldowns');
    // The Vigil keeps The Last Bastion × 4 (SPEC §3.7); every other boss source is inert in M2.
    const bastion = NAMED.find((n) => n.id === 'last_bastion')!;
    expect(bastion.sources.flatMap((s) => (s.kind === 'boss' ? [s.bossId] : []))).toEqual([VIGIL_BOSS_ID]);
    expect(ossuaryVigilKey(1, 1).endsWith(`:${VIGIL_BOSS_ID}`)).toBe(true);
  });

  it('every named item has a registered power; a world with named items disabled can never roll one (pool below NAMED_POOL)', () => {
    for (const n of NAMED) expect(POWER_IMPLS[n.powerId], n.id).toBeDefined();
    for (const active of ['inc1', 'inc2', 'inc3', 'inc4'] as const) expect(poolRank(worldLootPool(false, active))).toBeLessThan(poolRank(NAMED_POOL));
  });

  it('tests/helpers/powers.ts: powerWorld + countingCtx count and forward every registration', () => {
    const { w, hero } = powerWorld();
    const { ctx, counts } = countingCtx(w, hero, sampleNamedItem('faultline'));
    ctx.hooks.param('earthsplitter', 'length', { add: 4 });
    ctx.hooks.hit({ id: 'x', order: 200 });
    ctx.hooks.proc({ id: 'p', event: 'dodged', effect: () => undefined });
    ctx.hooks.cost({ id: 'c', resolve: () => undefined });
    expect(counts).toEqual({ procs: 1, hits: 1, costs: 1, params: 1 });
    ctx.hooks.removeAll();
  });
});
