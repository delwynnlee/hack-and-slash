/**
 * Courtyard Spoils room director v0 (SPEC §6.8, §6.11, §1.3; M2_PLAN §2.8 B `dungeon-courtyard`): the encounter
 * sequence, packs and pack 2, the opening urn on the first clear, the Courtyard Reliquary, clear once, the area
 * by hero level, `enemiesAlive` / `enemiesRemainingInWave` set every step, drop keys and loot-source registration,
 * defeat, last stand in a room, and a full bot run through the balance harness.
 *
 * The loot runtime (stream A) is wrapped, not replaced: `registerLootSource` and `dropFrom` are logged and then
 * call the real functions, so these tests hold whatever A's runtime does in a world without `installLoot`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DropRef } from '../src/sim/loot/types';

const log = vi.hoisted(() => [] as { op: 'register' | 'drop' | 'cleared'; key?: string; kind?: string; id?: number; t?: number }[]);

vi.mock('../src/sim/loot/runtime', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../src/sim/loot/runtime')>();
  return {
    ...orig,
    registerLootSource: (e: import('../src/sim/types').Entity, ref: DropRef) => {
      log.push({ op: 'register', key: ref.key, kind: ref.kind, id: e.id });
      orig.registerLootSource(e, ref);
    },
    dropFrom: (w: import('../src/sim/types').WorldLike, ref: DropRef) => {
      log.push({ op: 'drop', key: ref.key, kind: ref.kind, t: w.time });
      orig.dropFrom(w, ref);
    },
  };
});

import { COURTYARD_CHEST_POS, COURTYARD_PACING, COURTYARD_URN_POS } from '../src/content/dungeons/courtyard';
import { arenaLayout, createArenaMap } from '../src/sim/arena';
import { killEntity } from '../src/sim/combat';
import {
  courtyardArea, courtyardChestKey, courtyardPlans, courtyardRoom, courtyardSpawnKey, courtyardStage, courtyardUrnKey, planCourtyard,
} from '../src/sim/dungeon/courtyard';
import { COURTYARD_ENCOUNTERS, dungeonHud, interactables, startCourtyard } from '../src/sim/dungeon/director';
import { beginEncounter, planSize, planThreat, stepEncounter, threatCost, writeEncounterCounts } from '../src/sim/dungeon/encounters';
import type { EncounterHost } from '../src/sim/dungeon/encounters';
import type { EncounterPlan } from '../src/sim/dungeon/types';
import { enemyAreaLevel } from '../src/sim/enemies/factory';
import { inLastStand } from '../src/sim/enemies/kit';
import { circleBlocked } from '../src/sim/physics';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent } from '../src/sim/types';
import type { Entity, FxEvent } from '../src/sim/types';
import { World, emptyMap } from '../src/sim/world';
import { runCourtyard } from './balance/runner';
import { courtyardHud3of6, courtyardHudCleared } from './fixtures/dungeonHud';
import { makeDungeonWorld } from './helpers/dungeonWorld';

beforeEach(() => { log.length = 0; });

const idle = emptyIntent();

interface Driver { w: World; hero: Entity; fx: FxEvent[]; cleared: number[] }

function driver(opts: { seed?: number; areaLevel?: number; heroLevel?: number; run?: number } = {}): Driver {
  const { w, hero } = makeDungeonWorld({ seed: opts.seed ?? 3, areaLevel: opts.areaLevel ?? 2, heroLevel: opts.heroLevel ?? 1, run: opts.run ?? 1 });
  const dr: Driver = { w, hero: hero!, fx: [], cleared: [] };
  w.events.on('roomCleared', () => { dr.cleared.push(w.time); log.push({ op: 'cleared', t: w.time }); });
  return dr;
}

/** One step with an idle, immortal hero; drained fx are kept. */
function step(dr: Driver, n = 1, each?: () => void): void {
  for (let i = 0; i < n; i++) {
    if (dr.hero.alive && dr.hero.health) dr.hero.health.hp = dr.hero.health.max;
    stepWorld(dr.w, idle, SIM_DT);
    for (const f of dr.w.drainFx()) dr.fx.push(f);
    dr.w.hitstop = 0;
    each?.();
  }
}

function living(w: World): Entity[] {
  return w.entities.filter((e) => e.kind === 'enemy' && e.team === 'enemy' && e.alive && !e.remove);
}

function killAll(dr: Driver): void {
  for (const e of living(dr.w)) killEntity(dr.w, e, dr.hero, null);
}

/** Step (killing everything every `killEvery` steps while fighting) until `done()` or `maxSec` passes. */
function runUntil(dr: Driver, done: () => boolean, maxSec = 120, killEvery = 1): void {
  const steps = Math.round(maxSec / SIM_DT);
  for (let n = 0; n < steps && !done(); n++) {
    step(dr);
    if (dr.w.director.phase === 'fighting' && n % killEvery === 0) killAll(dr);
  }
}

const registered = (prefix: string): typeof log => log.filter((l) => l.op === 'register' && l.key!.startsWith(prefix));

describe('area by hero level (SPEC §6.11)', () => {
  it('courtyardArea = clamp(heroLevel − 1, 2, 4)', () => {
    const want: Record<number, number> = { 1: 2, 2: 2, 3: 2, 4: 3, 5: 4, 6: 4, 12: 4, 20: 4 };
    for (const [lv, a] of Object.entries(want)) expect(courtyardArea(Number(lv)), `Lv ${lv}`).toBe(a);
    expect(courtyardArea(Number.NaN)).toBe(2);
  });

  it('the run uses CourtyardStart.areaLevel for the HUD and every spawn; an invalid one falls back to the hero level', () => {
    const dr = driver({ heroLevel: 5, areaLevel: courtyardArea(5) });
    expect(dungeonHud(dr.w)?.areaLevel).toBe(4);
    runUntil(dr, () => living(dr.w).length > 0, 10, 1e9);
    expect(living(dr.w).length).toBeGreaterThan(0);
    for (const e of living(dr.w)) expect(enemyAreaLevel(e)).toBe(4);
    const w = new World(createArenaMap(), 1);
    startCourtyard(w, { runSeed: 1, run: 1, heroLevel: 4, areaLevel: Number.NaN });
    expect(dungeonHud(w)?.areaLevel).toBe(3);
  });
});

describe('courtyardRoom adapter (SPEC §6.11)', () => {
  it('gates and rise points become spawn sockets; the reliquary is the room chest; no doors', () => {
    const map = createArenaMap();
    const layout = arenaLayout(map)!;
    const room = courtyardRoom(map);
    expect(room.role).toBe('courtyard');
    expect(room.doors).toEqual([]);
    expect(room.spawns.filter((s) => s.group === 'gate').map((s) => s.pos)).toEqual(layout.gates);
    expect(room.spawns.filter((s) => s.group === 'rise').map((s) => s.pos)).toEqual(layout.risePoints);
    expect(new Set(room.spawns.map((s) => s.id)).size).toBe(room.spawns.length);
    expect(room.chests).toEqual([{ id: 2, pos: COURTYARD_CHEST_POS }]);
    expect(createArenaMap().solid).toEqual(map.solid); // the M1 map is not modified
  });

  it('the urn and the reliquary stand on floor, clear of walls and solid props', () => {
    const w = new World(createArenaMap(), 1);
    for (const p of [COURTYARD_URN_POS, COURTYARD_CHEST_POS]) expect(circleBlocked(w, p.x, p.y, 0.6), JSON.stringify(p)).toBe(false);
  });

  it('a map without an arena layout uses its enemySpawns and derived spots', () => {
    const map = emptyMap(20, 20);
    map.enemySpawns = [{ x: 3, y: 3 }, { x: 16, y: 3 }];
    const room = courtyardRoom(map);
    expect(room.spawns.map((s) => s.group)).toEqual(['gate', 'gate']);
    expect(room.chests[0].pos).toEqual({ x: 10, y: 10 });
  });
});

describe('encounter plans (SPEC §6.7, §6.11)', () => {
  const sockets = courtyardRoom(createArenaMap()).spawns;

  it('are deterministic per run seed and differ between seeds', () => {
    expect(JSON.stringify(planCourtyard(5, sockets))).toBe(JSON.stringify(planCourtyard(5, sockets)));
    const distinct = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => JSON.stringify(planCourtyard(s, sockets))));
    expect(distinct.size).toBeGreaterThan(4);
  });

  it('budgets 5, 6, 7, elite (1 + 5), 8, 9; one pack up to 8, two above; ≤ 1 knight; husks first, the elite last', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const plans = planCourtyard(seed, sockets);
      expect(plans).toHaveLength(COURTYARD_ENCOUNTERS);
      const threat = plans.map(planThreat);
      expect([threat[0], threat[1], threat[2], threat[4], threat[5]]).toEqual([5, 6, 7, 8, 9]);
      const eliteDefs = plans[3].packs.flatMap((p) => p.defs).filter((d) => d.elite);
      expect(eliteDefs).toHaveLength(1);
      expect(threat[3]).toBe(5 + threatCost(eliteDefs[0].defId, true));
      expect(['ironclad', 'frenzied']).toContain(eliteDefs[0].elite);
      plans.forEach((plan, i) => {
        const defs = plan.packs.flatMap((p) => p.defs);
        if (i !== 3) expect(defs.some((d) => d.elite), `seed ${seed} enc ${i + 1}`).toBe(false);
        expect(defs.filter((d) => d.defId === 'grave_knight').length).toBeLessThanOrEqual(1);
        expect(plan.packs.length).toBe(i === 5 ? 2 : 1);
        expect(plan.packs[0].trigger).toBe('enter');
        if (i === 5) expect(plan.packs[1].trigger).toEqual({ remainingAtMost: 2, orAfterSec: 12 });
        for (const p of plan.packs) {
          const order = p.defs.map((d) => (d.elite ? 2 : d.defId === 'husk' ? 0 : 1));
          expect(order, `seed ${seed} enc ${i + 1}`).toEqual([...order].sort((a, b) => a - b));
          for (const d of p.defs) {
            const s = sockets.find((k) => k.id === d.socket);
            expect(s, `socket ${d.socket}`).toBeDefined();
            if (d.defId !== 'husk') expect(s!.group).toBe('gate');
          }
        }
      });
      const kills = plans.reduce((n, p) => n + planSize(p), 0);
      expect(kills).toBeGreaterThanOrEqual(24);
      expect(kills).toBeLessThanOrEqual(40);
    }
  });

  it('planning never draws world.rng', () => {
    const w = new World(createArenaMap(), 9);
    const before = w.rng.state;
    startCourtyard(w, { runSeed: 9, run: 1, heroLevel: 1, areaLevel: 2 });
    expect(w.rng.state).toBe(before);
    expect(courtyardPlans(w)).toEqual(planCourtyard(9, courtyardRoom(w.map).spawns));
  });
});

describe('the encounter sequence (SPEC §6.8, §6.11)', () => {
  it('intro → six encounters with 4 s between → reliquary → run end; every clear once; urn on the first clear only', () => {
    const dr = driver({ seed: 3, run: 1 });
    const { w } = dr;
    const d = w.director;
    // Start state.
    expect(d.mode).toBe('dungeon');
    expect(d.phase).toBe('intermission');
    expect(d.countdown).toBeCloseTo(COURTYARD_PACING.introSec, 9);
    expect(interactables(w).map((v) => [v.kind, v.state])).toEqual([['urn', 'idle'], ['chest', 'locked']]);
    expect(interactables(w)).toBe(interactables(w)); // one live list, no per-frame allocation
    expect(dungeonHud(w)).toMatchObject({ areaId: 'courtyard', roomsCleared: 0, roomsTotal: 6, sealed: false, checkpointSeq: 0, exit: null });
    let entered = 0;
    w.events.on('roomEntered', (ev) => { entered++; expect(ev.entity).toBe(dr.hero); });

    const starts: number[] = [];
    for (let k = 1; k <= 6; k++) {
      runUntil(dr, () => d.phase === 'fighting', 10, 1e9);
      starts.push(w.time);
      expect(d.wave).toBe(k);
      expect(dungeonHud(w)!.sealed).toBe(true);
      expect(dungeonHud(w)!.roomsCleared).toBe(k - 1);
      if (k === 4) {
        // Matches E's fixture semantics (tests/fixtures/dungeonHud.ts): 3/6 cleared, the elite encounter sealed.
        const fx = courtyardHud3of6();
        expect(Object.keys(dungeonHud(w)!).sort()).toEqual(Object.keys(fx).sort());
        expect(dungeonHud(w)).toMatchObject({ roomsCleared: 3, roomsTotal: 6, sealed: true, checkpointSeq: 3, exit: null });
      }
      runUntil(dr, () => dr.cleared.length >= k, 60);
      expect(dr.cleared).toHaveLength(k);
      expect(dungeonHud(w)!.checkpointSeq).toBe(k);
      expect(dungeonHud(w)!.roomsCleared).toBe(k);
      expect(registered(`cy:1:p${k}:`)).toHaveLength(planSize(courtyardPlans(w)![k - 1]));
      expect(interactables(w)[0].state).toBe('open');
    }
    expect(entered).toBe(1);
    // 4 s between a clear and the next encounter (± one step).
    for (let k = 1; k < 6; k++) expect(starts[k] - dr.cleared[k - 1]).toBeCloseTo(COURTYARD_PACING.betweenSec, 1);
    // The urn broke on the first clear, before the roomCleared event (the first step of the gather cascade).
    const urnAt = log.findIndex((l) => l.op === 'drop' && l.kind === 'urn');
    expect(log.filter((l) => l.op === 'drop' && l.kind === 'urn')).toEqual([{ op: 'drop', key: courtyardUrnKey(1), kind: 'urn', t: dr.cleared[0] }]);
    expect(urnAt).toBeLessThan(log.findIndex((l) => l.op === 'cleared'));
    expect(dr.fx.filter((f) => f.type === 'interact' && f.kind === 'urn')).toHaveLength(1);
    expect(dr.fx.filter((f) => f.type === 'sfx' && f.id === 'urn_break')).toHaveLength(1);
    // After encounter 6: the reliquary unlocks; nothing ends until the hero walks to it.
    expect(d.phase).toBe('intermission');
    expect(courtyardStage(w)).toBe('chest');
    expect(interactables(w)[1].state).toBe('idle');
    expect(dungeonHud(w)!.sealed).toBe(false);
    step(dr, 600);
    expect(dungeonHud(w)!.exit).toBeNull();
    expect(log.some((l) => l.op === 'drop' && l.kind === 'chest')).toBe(false);
    // Walk in: it opens within 1.2 u, once; the run ends 2.5 s later.
    let interacted = 0;
    w.events.on('interacted', (ev) => { interacted++; expect(ev).toMatchObject({ kind: 'chest', id: 2 }); });
    dr.hero.pos.x = COURTYARD_CHEST_POS.x; dr.hero.pos.y = COURTYARD_CHEST_POS.y + 1.0;
    step(dr);
    expect(interactables(w)[1].state).toBe('open');
    expect(interacted).toBe(1);
    expect(log.filter((l) => l.op === 'drop' && l.kind === 'chest').map((l) => l.key)).toEqual([courtyardChestKey(1)]);
    const openedAt = w.time;
    runUntil(dr, () => dungeonHud(w)!.exit !== null, 10);
    expect(w.time - openedAt).toBeCloseTo(COURTYARD_PACING.runEndDelaySec, 1);
    expect(dungeonHud(w)!.exit).toEqual({ kind: 'runEnd', result: 'cleared' });
    expect(d.phase).toBe('victory');
    const fx = courtyardHudCleared();
    expect(dungeonHud(w)).toMatchObject({ ...fx, areaLevel: 2 });
    // Clear once: a minute later nothing has moved.
    const regs = log.filter((l) => l.op === 'register').length;
    step(dr, 3600, () => killAll(dr));
    expect(dr.cleared).toHaveLength(6);
    expect(dungeonHud(w)!.checkpointSeq).toBe(6);
    expect(log.filter((l) => l.op === 'drop')).toHaveLength(2);
    expect(log.filter((l) => l.op === 'register')).toHaveLength(regs);
    expect(interacted).toBe(1);
    expect(d.phase).toBe('victory');
  });

  it('every spawn is registered once with its drop key and source kind; keys carry the ledger run', () => {
    const dr = driver({ seed: 11, run: 7 });
    runUntil(dr, () => courtyardStage(dr.w) === 'chest', 400);
    const regs = log.filter((l) => l.op === 'register');
    const plans = courtyardPlans(dr.w)!;
    expect(regs).toHaveLength(plans.reduce((n, p) => n + planSize(p), 0));
    expect(new Set(regs.map((r) => r.key)).size).toBe(regs.length);
    expect(new Set(regs.map((r) => r.id)).size).toBe(regs.length);
    plans.forEach((plan, i) => {
      const defs = plan.packs.flatMap((p) => p.defs);
      defs.forEach((def, s) => {
        const r = regs.find((x) => x.key === courtyardSpawnKey(7, i + 1, s));
        expect(r, `cy:7:p${i + 1}:e${s}`).toBeDefined();
        expect(r!.kind).toBe(def.elite ? 'elite' : 'kill');
      });
    });
    // Summons (Bone Caller) are never registered: every registered id is a planned spawn.
    expect(regs.every((r) => /^cy:7:p[1-6]:e\d+$/.test(r.key!))).toBe(true);
    const elite = dr.w.entities.find((e) => e.rank === 'elite');
    if (elite) expect(regs.find((r) => r.id === elite.id)?.kind).toBe('elite');
  });

  it('enemiesAlive and enemiesRemainingInWave are set every step (alive + queued + untriggered packs)', () => {
    const dr = driver({ seed: 5 });
    const { w } = dr;
    const d = w.director;
    let checked = 0, sawPack2Pending = false;
    const steps = Math.round(400 / SIM_DT);
    for (let n = 0; n < steps && courtyardStage(w) !== 'chest'; n++) {
      step(dr);
      const alive = living(w).length;
      expect(d.enemiesAlive).toBe(alive);
      let pending = 0;
      if (d.phase === 'fighting') {
        const k = d.wave;
        pending = planSize(courtyardPlans(w)![k - 1]) - registered(`cy:1:p${k}:`).length;
        if (k === 6 && pending > 0 && alive > 0) sawPack2Pending = true;
      }
      expect(d.enemiesRemainingInWave, `t ${w.time.toFixed(2)}`).toBe(alive + pending);
      expect(dungeonHud(w)!.remaining).toBe(d.enemiesRemainingInWave);
      checked++;
      // Kill one foe every 0.5 s: intermediate counts, summons and pack 2 all show up.
      if (n % 30 === 0) { const e = living(w)[0]; if (e) killEntity(w, e, dr.hero, null); }
    }
    expect(courtyardStage(w)).toBe('chest');
    expect(checked).toBeGreaterThan(600);
    expect(sawPack2Pending).toBe(true);
  });

  it('pack 2 rises 12 s after pack 1, or as soon as at most 2 foes remain', () => {
    const toSix = (): Driver => {
      const dr = driver({ seed: 2 });
      runUntil(dr, () => dr.w.director.phase === 'fighting' && dr.w.director.wave === 6, 300);
      return dr;
    };
    const plan = (dr: Driver): EncounterPlan => courtyardPlans(dr.w)![5];
    // (a) nobody dies: pack 2 waits for the timer.
    const a = toSix();
    const startA = a.w.time;
    const pack1 = plan(a).packs[0].defs.length;
    step(a, Math.round(11.5 / SIM_DT));
    expect(registered('cy:1:p6:')).toHaveLength(pack1);
    step(a, Math.round(3 / SIM_DT));
    expect(registered('cy:1:p6:')).toHaveLength(planSize(plan(a)));
    expect(a.w.time - startA).toBeGreaterThan(12);
    // (b) pack 1 killed down to 2: pack 2 triggers at once (its arrivals start after the delivery delay).
    log.length = 0;
    const b = toSix();
    const n1 = plan(b).packs[0].defs.length;
    runUntil(b, () => registered('cy:1:p6:').length >= n1, 5, 1e9);
    for (const e of living(b.w).slice(2)) killEntity(b.w, e, b.hero, null);
    const t0 = b.w.time;
    runUntil(b, () => registered('cy:1:p6:').length > n1, 5, 1e9);
    expect(registered('cy:1:p6:').length).toBeGreaterThan(n1);
    expect(b.w.time - t0).toBeLessThan(1);
  });

  it('a dead hero ends the run: defeat, nothing more spawns, no exit, the encounter stays uncleared', () => {
    const dr = driver({ seed: 4 });
    runUntil(dr, () => dr.cleared.length >= 1, 60);
    runUntil(dr, () => dr.w.director.phase === 'fighting', 10, 1e9);
    killEntity(dr.w, dr.hero, null, null);
    step(dr);
    const d = dr.w.director;
    expect(d.phase).toBe('defeat');
    expect(courtyardStage(dr.w)).toBe('defeat');
    expect(dungeonHud(dr.w)).toMatchObject({ exit: null, sealed: false, roomsCleared: 1, checkpointSeq: 1 });
    expect(dr.fx.some((f) => f.type === 'announce' && f.style === 'defeat')).toBe(true);
    const regs = log.filter((l) => l.op === 'register').length;
    step(dr, 1200, () => killAll(dr));
    expect(log.filter((l) => l.op === 'register')).toHaveLength(regs);
    expect(dr.cleared).toHaveLength(1);
    expect(d.phase).toBe('defeat');
  });
});

describe('last stand inside a room (SPEC §6.8)', () => {
  function roomWorld(plan: EncounterPlan): { w: World; host: EncounterHost; run: () => ReturnType<typeof beginEncounter> } {
    const { w } = makeDungeonWorld({ seed: 6 });
    const host: EncounterHost = { areaLevel: 2, roomId: 0, sockets: courtyardRoom(w.map).spawns, cursor: { cursor: 0 }, dropKey: (s) => `t:${s}` };
    w.director.phase = 'fighting';
    return { w, host, run: () => beginEncounter(w, plan, host) };
  }
  const caster = (socket: number): EncounterPlan['packs'][number]['defs'] => [{ defId: 'ash_cultist', socket }, { defId: 'bone_caller', socket: socket + 1 }];

  it('engages when the last two foes are a cultist and a caller; queued pack-2 arrivals block it', () => {
    const solo = roomWorld({ budget: 5, motif: 't', packs: [{ defs: caster(0), trigger: 'enter' }] });
    const enc = solo.run();
    for (let n = 0; n < 240; n++) { stepEncounter(solo.w, enc, solo.host); writeEncounterCounts(solo.w, enc); solo.w.time += SIM_DT; }
    expect(solo.w.director.enemiesAlive).toBe(2);
    expect(solo.w.director.enemiesRemainingInWave).toBe(2);
    expect(inLastStand(solo.w)).toBe(true);

    const queued = roomWorld({
      budget: 7, motif: 't',
      packs: [{ defs: caster(0), trigger: 'enter' }, { defs: [{ defId: 'husk', socket: 3 }, { defId: 'husk', socket: 4 }], trigger: { remainingAtMost: 0, orAfterSec: 99 } }],
    });
    const enc2 = queued.run();
    for (let n = 0; n < 240; n++) { stepEncounter(queued.w, enc2, queued.host); writeEncounterCounts(queued.w, enc2); queued.w.time += SIM_DT; }
    expect(queued.w.director.enemiesAlive).toBe(2);
    expect(queued.w.director.enemiesRemainingInWave).toBe(4);
    expect(inLastStand(queued.w)).toBe(false);
  });
});

describe('a full Courtyard Spoils run through the balance harness (tests/balance/runner.ts)', () => {
  it('the skilled bot (immortal hero) clears six encounters, opens the reliquary and reaches the run end; deterministic', () => {
    const r = runCourtyard('skilled', 1, { immortal: true });
    expect(r.cleared).toBe(true);
    expect(r.encountersCleared).toBe(6);
    expect(r.checkpointSeq).toBe(6);
    expect(r.chestOpenedAt).not.toBeNull();
    expect(r.endAt! - r.chestOpenedAt!).toBeCloseTo(COURTYARD_PACING.runEndDelaySec, 1);
    expect(r.clearAt[0]).toBeLessThan(60); // SPEC §1.3: the first clear (and the urn) inside the first minute
    expect(r.endAt!).toBeLessThan(400);
    expect(r.kills).toBeGreaterThanOrEqual(24);
    expect(log.filter((l) => l.op === 'drop').map((l) => l.kind)).toEqual(['urn', 'chest']);
    expect(runCourtyard('skilled', 1, { immortal: true })).toEqual(r);
  });
});

describe('the breath between encounters (Inc 1 fixer, critic "encounter 4 wall")', () => {
  it('each clear before the last refills one flask charge and heals 25 % of max life; the last clear does not', () => {
    const dr = driver({ seed: 5 });
    const st = dr.hero.player!;
    const h = dr.hero.health!;
    expect(COURTYARD_PACING.clearFlaskRefill).toBe(1);
    expect(COURTYARD_PACING.clearHealFrac).toBeCloseTo(0.25, 9);
    // encounter 1 begins; drain the flasks and wound the hero, then clear it (no immortality top-up in between)
    runUntil(dr, () => dr.w.director.phase === 'fighting', 10, 1e9);
    let seenRefill = 0;
    for (let k = 0; k < 6; k++) {
      runUntil(dr, () => dr.w.director.phase === 'fighting', 20, 1e9);
      const clears = dr.cleared.length;
      for (let n = 0; n < 6000 && dr.cleared.length === clears; n++) {
        killAll(dr);
        st.potionCharges = 0;   // kills refill fractions of a charge: drained again before every step
        h.hp = h.max * 0.2;
        stepWorld(dr.w, idle, SIM_DT);
        dr.w.drainFx();
        dr.w.hitstop = 0;
      }
      expect(dr.cleared.length).toBe(clears + 1);
      if (k < 5) {
        expect(st.potionCharges, `clear ${k + 1}`).toBe(1);
        expect(h.hp / h.max, `clear ${k + 1}`).toBeCloseTo(0.45, 2);
        seenRefill++;
      } else {
        expect(st.potionCharges).toBe(0);   // the reliquary follows; no breath after the sixth clear
        expect(h.hp / h.max).toBeCloseTo(0.2, 2);
      }
    }
    expect(seenRefill).toBe(5);
  });

  it('fix 2 (QA LOOT-V2-3): the breath heal is seen (heal FX + healed event, via combat heal); a refill to full drops the flask progress', () => {
    const dr = driver({ seed: 5 });
    const st = dr.hero.player!;
    const h = dr.hero.health!;
    const healed: number[] = [];
    dr.w.events.on('healed', (p) => { if (p.target === dr.hero) healed.push(p.amount); });
    runUntil(dr, () => dr.w.director.phase === 'fighting', 10, 1e9);
    const clears = dr.cleared.length;
    let clearFx: FxEvent[] = [];
    for (let n = 0; n < 6000 && dr.cleared.length === clears; n++) {
      killAll(dr);
      st.potionCharges = st.potionMax - 1;   // the breath's +1 tops the flask up to max
      st.potionFill = 0.5;
      h.hp = h.max * 0.3;
      healed.length = 0;
      stepWorld(dr.w, idle, SIM_DT);
      clearFx = dr.w.drainFx();
      dr.w.hitstop = 0;
    }
    expect(dr.cleared.length).toBe(clears + 1);
    expect(h.hp / h.max).toBeCloseTo(0.55, 2);
    const healFx = clearFx.filter((f) => f.type === 'heal' && f.entityId === dr.hero.id);
    expect(healFx).toHaveLength(1);
    expect((healFx[0] as { amount: number }).amount).toBeCloseTo(h.max * COURTYARD_PACING.clearHealFrac, 6);
    expect(healed).toEqual([expect.closeTo(h.max * COURTYARD_PACING.clearHealFrac, 6)]);
    expect(st.potionCharges).toBe(st.potionMax);
    expect(st.potionFill).toBe(0);   // addPotionFill's rule: a full flask keeps no progress
  });
});
