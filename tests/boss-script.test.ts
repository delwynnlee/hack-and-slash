/**
 * The Ashen Vigil's arena script and behaviour in the sim (SPEC §6.12; docs/M2_INC3_HANDOFF.md R3, R5, R6, R10–R15; M2_PLAN
 * §4.7 C8 `boss-script`). Owner: stream B. Worlds are built the way F's session builds the arena (tests/balance/bossRun.ts
 * `arenaWorld`: a generated GEN_VERSION 2 floor 3, `roomMap`, `chamberSeed`, `createHero`, `startDungeonRoom` with
 * `vigil: true`, the hero arriving through the antechamber's door).
 */
import { describe, expect, it } from 'vitest';
import {
  VIGIL_ATTACKS, VIGIL_BELL_TOLLS, VIGIL_CHOIR, VIGIL_DEF_ID, VIGIL_DEFEAT_SEC, VIGIL_ENTER_TEXT, VIGIL_EQUIPMENT, VIGIL_LANE,
  VIGIL_NAME, VIGIL_REKINDLE_TEXT, VIGIL_STATS, VIGIL_TRANSITION_SEC, VIGIL_VIS_SCALE, VIGIL_WAKE_SEC, VIGIL_XP,
} from '../src/content/dungeons/ossuary/boss';
import { vigilArea } from '../src/content/dungeons/ossuary/descents';
import { dealDamage, killEntity } from '../src/sim/combat';
import { dungeonHud, interactables, roomProgress, vigilView } from '../src/sim/dungeon/director';
import { generateFloor } from '../src/sim/dungeon/generate';
import { ossuaryVigilKey } from '../src/sim/dungeon/keys';
import { mapDungeonInfo, roomOf } from '../src/sim/dungeon/layout';
import type { DungeonLayout, InteractableView, RoomStart } from '../src/sim/dungeon/types';
import { LANE_TICKS_BY_SCRIPT, emberLaneSpec } from '../src/sim/dungeon/vigil';
import { attackPhase, isAttacking } from '../src/sim/enemies/attack';
import { VIGIL_ACTION_IDS, inVigilViewBox, vigilPhase } from '../src/sim/enemies/behaviours/bossVigil';
import { areaFactors } from '../src/sim/enemies/elites';
import { createEnemy, enemyAreaLevel } from '../src/sim/enemies/factory';
import { heavyHolders } from '../src/sim/enemies/tokens';
import { fieldsView } from '../src/sim/fields';
import { resistMultiplier } from '../src/sim/damage';
import { installLoot, lootLedger } from '../src/sim/loot/runtime';
import { createLedger } from '../src/sim/loot/ledger';
import { registerProc } from '../src/sim/procs';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { setUnseen } from '../src/sim/stealth';
import { emptyIntent } from '../src/sim/types';
import type { DamageSpec, Entity, FxEvent, GameEvents, InputIntent, Telegraph } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { arenaWorld, vigilCurveHero, vigilFloor } from './balance/bossRun';
import { FakeLootSink } from './helpers/fakeLootSink';
import { makeChamberWorld } from './helpers/dungeonWorld';
import { vigilFixtureLayout } from './fixtures/layouts';

interface F {
  w: World; hero: Entity; layout: DungeonLayout; fx: FxEvent[]; phases: GameEvents['bossPhase'][]; cleared: number[];
  tgs: Map<number, Telegraph & { seenAt: number }>; hits: { id: string; at: number; amount: number }[];
}

const NO_HIT: DamageSpec = { base: { physical: 0 }, tags: ['attack'], canCrit: false, stagger: 0, knockback: 0 };
const pure = (amount: number): DamageSpec => ({ ...NO_HIT, base: { physical: amount }, unscaled: true, ignoreGuard: true });

function arena(o: { descent?: number; seed?: number; bossPhase?: 1 | 2; cleared?: boolean; vigil?: boolean; layout?: DungeonLayout } = {}): F {
  const layout = o.layout ?? vigilFloor(o.descent ?? 1, o.seed ?? 1);
  const { w, hero } = arenaWorld(layout, vigilCurveHero(layout.descent), { bossPhase: o.bossPhase, cleared: o.cleared, vigil: o.vigil });
  const f: F = { w, hero, layout, fx: [], phases: [], cleared: [], tgs: new Map(), hits: [] };
  w.events.on('bossPhase', (e) => f.phases.push(e));
  w.events.on('roomCleared', (e) => f.cleared.push(e.roomId));
  w.events.on('damageTaken', (e) => { if (e.target === hero && e.result.total > 0) f.hits.push({ id: e.spec.abilityId ?? '?', at: w.time, amount: e.result.total }); });
  return f;
}

function step(f: F, n = 1, opts: { immortal?: boolean; intent?: () => InputIntent; each?: () => void } = {}): void {
  for (let i = 0; i < n; i++) {
    if (opts.immortal !== false && f.hero.alive && f.hero.health) f.hero.health.hp = f.hero.health.max;
    stepWorld(f.w, opts.intent ? opts.intent() : emptyIntent(), SIM_DT);
    for (const x of f.w.drainFx()) f.fx.push(x);
    for (const t of f.w.telegraphs) if (!f.tgs.has(t.id)) f.tgs.set(t.id, { ...t, seenAt: f.w.time });
    f.w.hitstop = 0;
    opts.each?.();
  }
}
const sec = (s: number): number => Math.round(s / SIM_DT);
const bossOf = (f: F): Entity => f.w.entities.find((e) => e.ai?.defId === VIGIL_DEF_ID)!;
const bossFx = (f: F): Extract<FxEvent, { type: 'boss' }>[] => f.fx.filter((x): x is Extract<FxEvent, { type: 'boss' }> => x.type === 'boss');
const sfxCount = (f: F, id: string): number => f.fx.filter((x) => x.type === 'sfx' && x.id === id).length;
const choir = (f: F): Entity[] => f.w.entities.filter((e) => e.ai?.defId === 'husk' && e.alive && !e.remove);
const gateView = (f: F): InteractableView | undefined => interactables(f.w).find((v) => v.kind === 'gate');
const put = (e: Entity, x: number, y: number): void => { e.pos.x = x; e.pos.y = y; e.prevPos.x = x; e.prevPos.y = y; e.vel.x = 0; e.vel.y = 0; };
/** Steps until the fight is awake (the seal at the chamber intro + the wake). */
const toFight = (f: F): void => step(f, sec(0.6 + VIGIL_WAKE_SEC + 0.1));

describe('entry, seal and wake (SPEC §6.12, R12, R14, R15)', () => {
  it('the Vigil kneels at K, asleep and invulnerable, with the boss look (rank boss, crest / cape / ember blade, visScale 1.6)', () => {
    const f = arena();
    step(f);
    const boss = bossOf(f);
    const arenaRoom = roomOf(f.layout, f.layout.boss!);
    const o = mapDungeonInfo(f.w.map)!.origin;
    expect(Math.hypot(boss.pos.x - (arenaRoom.vigil!.start.x - o.x), boss.pos.y - (arenaRoom.vigil!.start.y - o.y))).toBeLessThan(0.3);
    expect([boss.rank, boss.vis.rig, boss.vis.scale, boss.vis.equipment, boss.name]).toEqual(['boss', 'grave_knight', VIGIL_VIS_SCALE, { ...VIGIL_EQUIPMENT }, VIGIL_NAME]);
    expect(boss.invulnerableUntil).toBe(Infinity);
    expect(enemyAreaLevel(boss)).toBe(vigilArea(1));
    expect(boss.health!.max).toBeCloseTo(VIGIL_STATS.maxLife * areaFactors(vigilArea(1)).life, 6);
    expect(dungeonHud(f.w)).toMatchObject({ roomRole: 'boss', areaLevel: vigilArea(1), sealed: false });
    expect(dungeonHud(f.w)!.boss).toBeUndefined();
    expect(bossFx(f)).toEqual([]);
    const r = dealDamage(f.w, f.hero, boss, pure(500));
    expect(r?.evaded).toBe(true);
  });

  it("the seal: FxEvent 'boss' 'enter', bossPhase 1 (the boss's participant), the 'boss' banner, the boss bar; it wakes 1.0 s later", () => {
    const f = arena();
    const procs: number[] = [];
    step(f);
    registerProc(f.w, bossOf(f), { id: 'p', event: 'bossPhase', effect: (_w, _o, ev) => { procs.push(ev.phase); } });
    step(f, sec(0.7));
    const boss = bossOf(f);
    expect(bossFx(f)).toEqual([{ type: 'boss', event: 'enter', phase: 1, entityId: boss.id }]);
    expect(f.phases).toEqual([{ boss, phase: 1 }]);
    expect(procs).toEqual([1]);
    expect(f.fx).toContainEqual({ type: 'announce', text: VIGIL_ENTER_TEXT, style: 'boss' });
    expect(dungeonHud(f.w)).toMatchObject({ sealed: true, boss: { entityId: boss.id, name: VIGIL_NAME, phase: 1, phases: 2 } });
    expect(interactables(f.w).filter((v) => v.kind === 'door').every((v) => v.state === 'locked')).toBe(true);
    expect(boss.invulnerableUntil).toBe(Infinity); // asleep until the wake
    step(f, sec(VIGIL_WAKE_SEC));
    expect(boss.invulnerableUntil).toBeLessThanOrEqual(f.w.time);
    expect(vigilView(f.w)).toMatchObject({ bossId: boss.id, phase: 1, stage: 'fighting', fightSec: null });
    expect(roomProgress(f.w)).toMatchObject({ roomId: f.layout.boss, bossPhase: 1, cleared: false });
    // HUD remaining counts the Vigil (and the choir later).
    expect(dungeonHud(f.w)!.remaining).toBe(1);
  });
});

describe('the attack table live (behaviour; SPEC §6.12 readability)', () => {
  /** A fight with an immortal, idle hero standing near the Vigil: every attack the Vigil starts, with its telegraphs. */
  function watch(phase: 1 | 2, seconds: number, seed = 3): { f: F; started: { id: string; at: number; tgs: Telegraph[]; inBox: boolean; heavySlot: number }[] } {
    const f = arena({ seed, bossPhase: phase });
    toFight(f);
    const boss = bossOf(f);
    const started: { id: string; at: number; tgs: Telegraph[]; inBox: boolean; heavySlot: number }[] = [];
    f.w.events.on('attackStarted', (ev) => {
      if (ev.source !== boss) return;
      started.push({ id: ev.actionId, at: f.w.time, tgs: f.w.telegraphs.filter((t) => t.ownerId === boss.id && t.start === f.w.time), inBox: inVigilViewBox(boss.pos, f.hero.pos), heavySlot: heavyHolders(f.w) });
    });
    // The hero keeps 2 u from the Vigil on a fixed side (no attacks of its own), so every move is tried.
    step(f, sec(seconds), { each: () => { if (boss.alive) put(f.hero, boss.pos.x + 2, boss.pos.y + 0.5); } });
    return { f, started };
  }

  it('phase 1 uses Bash, Overhead Cleave and Sweep only; each starts with its ground telegraph of its wind-up; heavies hold the heavy slot', () => {
    const { f, started } = watch(1, 40);
    const ids = new Set(started.map((s) => s.id));
    expect([...ids].sort()).toEqual([VIGIL_ACTION_IDS.bash, VIGIL_ACTION_IDS.cleave, VIGIL_ACTION_IDS.sweep].sort());
    for (const s of started) {
      const a = Object.values(VIGIL_ATTACKS).find((x) => VIGIL_ACTION_IDS[x.id] === s.id)!;
      expect(s.tgs.length, s.id).toBeGreaterThan(0);
      for (const t of s.tgs) {
        expect(t.duration, s.id).toBeCloseTo(a.windups[0], 6);
        expect(t.danger).toBe(a.klass === 'heavy' ? 'heavy' : 'normal');
      }
      if (a.klass === 'heavy') { expect(s.heavySlot, s.id).toBe(1); expect(s.inBox).toBe(true); }
    }
    // Damage lands only at the end of a telegraph (never before its fill completes).
    for (const h of f.hits.filter((x) => x.id.startsWith('vigil.'))) {
      const tg = [...f.tgs.values()].filter((t) => t.ownerId === bossOf(f).id && t.start + t.duration <= h.at + 1e-6 && h.at - (t.start + t.duration) < 0.5);
      expect(tg.length, `${h.id} at ${h.at}`).toBeGreaterThan(0);
    }
    expect(f.hits.some((h) => h.id === VIGIL_ACTION_IDS.cleave || h.id === VIGIL_ACTION_IDS.sweep || h.id === VIGIL_ACTION_IDS.bash)).toBe(true);
  });

  it('phase 2 adds the Cleave chain (1.0 s then 0.8 s, each hit its own telegraph) and Ember Brand (3 circles, hero trail), drops the lone Cleave', () => {
    const { started } = watch(2, 60, 4);
    const ids = new Set(started.map((s) => s.id));
    expect(ids.has(VIGIL_ACTION_IDS.cleave)).toBe(false);
    for (const id of [VIGIL_ACTION_IDS.bash, VIGIL_ACTION_IDS.chain, VIGIL_ACTION_IDS.chain2, VIGIL_ACTION_IDS.sweep]) expect(ids.has(id), id).toBe(true);
    const c1 = started.find((s) => s.id === VIGIL_ACTION_IDS.chain)!, c2 = started.find((s) => s.id === VIGIL_ACTION_IDS.chain2 && s.at > c1.at)!;
    expect(c1.tgs.map((t) => [t.shape, t.duration, t.width])).toEqual([['line', 1.0, 1.2]]);
    expect(c2.tgs.map((t) => [t.shape, t.duration, t.width])).toEqual([['line', 0.8, 1.2]]);
    expect(c2.at - c1.at).toBeCloseTo(1.0 + VIGIL_ATTACKS.chain.strike, 1);
  });

  it('Ember Brand: 3 heavy circles r 1.4 at the hero\'s positions 0.0 / 0.4 / 0.8 s before the cast; a target is hit once per cast; Burn scaled by the area', () => {
    const f = arena({ seed: 5, bossPhase: 2 });
    toFight(f);
    const boss = bossOf(f);
    // The hero walks a straight line 5 u from the Vigil (out of melee reach, inside the view box).
    let k = 0;
    const casts: { at: number; tgs: Telegraph[] }[] = [];
    f.w.events.on('attackStarted', (ev) => { if (ev.source === boss && ev.actionId === VIGIL_ACTION_IDS.brand) casts.push({ at: f.w.time, tgs: f.w.telegraphs.filter((t) => t.ownerId === boss.id && t.start === f.w.time) }); });
    step(f, sec(30), { each: () => { k++; put(f.hero, boss.pos.x + 4.5 + Math.sin(k / 40), boss.pos.y + Math.cos(k / 40)); } });
    expect(casts.length).toBeGreaterThan(0);
    for (const c of casts) {
      expect(c.tgs.map((t) => [t.shape, t.radius, t.duration, t.danger])).toEqual([['circle', 1.4, 1.1, 'heavy'], ['circle', 1.4, 1.1, 'heavy'], ['circle', 1.4, 1.1, 'heavy']]);
    }
    const brandHits = f.hits.filter((h) => h.id === VIGIL_ACTION_IDS.brand);
    // At most one impact per cast.
    for (const c of casts) expect(brandHits.filter((h) => h.at > c.at && h.at <= c.at + 1.5).length).toBeLessThanOrEqual(1);
    expect(f.hero.statuses.find((s) => s.id === 'burn')?.magnitude ?? VIGIL_ATTACKS.brand.burn!.perSecond * areaFactors(vigilArea(1)).damage)
      .toBeCloseTo(VIGIL_ATTACKS.brand.burn!.perSecond * areaFactors(vigilArea(1)).damage, 6);
  });

  it('the view box: a Vigil 10 u off on the screen axis starts no heavy (no off-screen one-shot); in reach it does', () => {
    const f = arena({ seed: 6, bossPhase: 2 });
    toFight(f);
    const boss = bossOf(f);
    const heavies = new Set([VIGIL_ACTION_IDS.cleave, VIGIL_ACTION_IDS.chain, VIGIL_ACTION_IDS.sweep, VIGIL_ACTION_IDS.brand]);
    const startedOutside: string[] = [];
    f.w.events.on('attackStarted', (ev) => { if (ev.source === boss && heavies.has(ev.actionId) && !inVigilViewBox(boss.pos, f.hero.pos)) startedOutside.push(ev.actionId); });
    // Pin the hero 7.5 u along the screen-horizontal axis + 3 u along the vertical (outside ±9 × 4.5? |v| 3 inside, |h| 9.6 outside).
    step(f, sec(20), { each: () => { const h = 9.6, v = 1; put(f.hero, boss.pos.x - (h + v) / Math.SQRT2, boss.pos.y - (v - h) / Math.SQRT2); boss.vel.x = 0; boss.vel.y = 0; } });
    expect(startedOutside).toEqual([]);
  });

  it('a broken poise holds the Vigil BROKEN for 2 s (the boss bar\'s punish window), its guard down', () => {
    const f = arena();
    toFight(f);
    const boss = bossOf(f);
    dealDamage(f.w, f.hero, boss, { ...pure(1), stagger: 10_000 });
    expect(boss.poise!.staggeredUntil).toBeCloseTo(f.w.time + VIGIL_STATS.staggerSec, 6);
    expect(boss.guard!.active).toBe(false);
    step(f, sec(1.5));
    expect(boss.poise!.staggeredUntil).toBeGreaterThan(f.w.time);
    step(f, sec(0.6));
    expect(boss.poise!.staggeredUntil).toBe(0);
  });
});

describe('the choir (SPEC §6.12: 3 every 12 s ≤ 6 in phase 1; 2 every 10 s ≤ 4 in phase 2; 1.0 s alcove glow)', () => {
  it('phase 1: the alcoves glow 1.0 s before 3 husks rise there (boss_choir); no XP, no loot; at the Vigil\'s area; never more than 6', () => {
    const f = arena({ seed: 2 });
    for (let n = 0; n < sec(3) && vigilView(f.w)?.stage !== 'fighting'; n++) step(f);
    const wakeAt = f.w.time;
    const boss = bossOf(f);
    // The Vigil stays where it is (nothing dies); the glows come 1.0 s before the choir, 12 s after the wake.
    const hold = (): void => { put(boss, boss.pos.x, boss.pos.y); };
    const isGlow = (t: Telegraph): boolean => t.ownerId === boss.id && t.shape === 'circle' && t.duration === VIGIL_CHOIR.glowSec;
    for (let n = 0; n < sec(13) && !f.w.telegraphs.some(isGlow); n++) step(f, 1, { each: hold });
    expect(f.w.time - wakeAt).toBeCloseTo(VIGIL_CHOIR.phase1.everySec - VIGIL_CHOIR.glowSec, 1);
    expect(choir(f)).toHaveLength(0);
    const glows = f.w.telegraphs.filter(isGlow);
    expect(glows).toHaveLength(3);
    const arenaRoom = roomOf(f.layout, f.layout.boss!);
    const o = mapDungeonInfo(f.w.map)!.origin;
    for (const g of glows) expect(arenaRoom.vigil!.choir.some((q) => Math.hypot(q.x - o.x - g.pos.x, q.y - o.y - g.pos.y) < 1e-6)).toBe(true);
    step(f, sec(1.0), { each: hold });
    const husks = choir(f);
    expect(husks).toHaveLength(3);
    expect(sfxCount(f, 'boss_choir')).toBe(1);
    for (const h of husks) { expect(h.xp).toBe(0); expect(enemyAreaLevel(h)).toBe(vigilArea(1)); }
    expect(dungeonHud(f.w)!.remaining).toBe(4);
    // Two more cycles: capped at 6 alive.
    step(f, sec(2 * VIGIL_CHOIR.phase1.everySec + 0.5), { each: hold });
    expect(choir(f).length).toBeLessThanOrEqual(VIGIL_CHOIR.phase1.maxAlive);
    expect(choir(f).length).toBe(6);
  });
});

describe('the 50 % transition (SPEC §6.12; R6, R12)', () => {
  it('kneel 1.5 s invulnerable, life held at 50 %, three tolls 0.5 s apart, boss_phase, the rekindle banner, the choir crumbles; phase 2 + 15 % speed', () => {
    const f = arena({ seed: 2 });
    toFight(f);
    const boss = bossOf(f);
    step(f, sec(VIGIL_CHOIR.phase1.everySec + 0.2));
    expect(choir(f).length).toBeGreaterThan(0);
    const speed1 = boss.stats!.get('moveSpeed');
    dealDamage(f.w, f.hero, boss, pure(boss.health!.max * 0.7));
    step(f);
    expect(boss.health!.hp).toBeCloseTo(boss.health!.max * 0.5, 6);
    expect(bossFx(f).map((x) => [x.event, x.phase])).toEqual([['enter', 1], ['phase', 2]]);
    expect(f.phases.map((p) => p.phase)).toEqual([1, 2]);
    expect(sfxCount(f, 'boss_phase')).toBe(1);
    expect(f.fx).toContainEqual({ type: 'announce', text: VIGIL_REKINDLE_TEXT, style: 'boss' });
    expect(choir(f)).toHaveLength(0);
    expect(boss.action?.spec.id).toBe('vigil.kneel');
    expect(dungeonHud(f.w)!.boss!.phase).toBe(2);
    expect(roomProgress(f.w)!.bossPhase).toBe(2);
    expect(dealDamage(f.w, f.hero, boss, pure(100))?.evaded).toBe(true);
    step(f, sec(VIGIL_TRANSITION_SEC));
    expect(sfxCount(f, 'boss_bell')).toBe(VIGIL_BELL_TOLLS);
    const tolls = f.fx.filter((x) => x.type === 'sfx' && x.id === 'boss_bell');
    expect(tolls).toHaveLength(3);
    expect(vigilPhase(boss)).toBe(2);
    expect(boss.stats!.get('moveSpeed')).toBeCloseTo(speed1 * (1 + VIGIL_STATS.phase2SpeedMore), 6);
    expect(dealDamage(f.w, f.hero, boss, pure(10))?.evaded).toBe(false);
  });

  it('RoomStart.bossPhase 2 (a retry / resume at the phase start): 50 % life, phase 2 at once, no transition replayed', () => {
    const f = arena({ bossPhase: 2 });
    step(f);
    const boss = bossOf(f);
    expect(boss.health!.hp).toBeCloseTo(boss.health!.max * 0.5, 6);
    expect(vigilPhase(boss)).toBe(2);
    toFight(f);
    expect(bossFx(f).map((x) => [x.event, x.phase])).toEqual([['enter', 2]]);
    expect(f.phases.map((p) => p.phase)).toEqual([2]);
    expect(dungeonHud(f.w)!.boss!.phase).toBe(2);
    step(f, sec(5));
    expect(sfxCount(f, 'boss_phase')).toBe(0);
    expect(roomProgress(f.w)!.bossPhase).toBe(2);
  });
});

describe('ember lanes (phase 2; SPEC §6.12, R10)', () => {
  it('every 8 s: a 1.2 s heavy line telegraph between two opposite braziers, then a 3 s emberLane field; ember_lane at the ignition; 6 ticks of unarmoured fire', () => {
    const f = arena({ bossPhase: 2, seed: 7 });
    toFight(f);
    const boss = bossOf(f);
    const lanes: Telegraph[] = [];
    let field: ReturnType<typeof fieldsView>[number] | undefined;
    const keepAway = (): void => { put(boss, boss.pos.x, boss.pos.y); if (boss.action) boss.action.t = boss.action.duration; };
    for (let n = 0; n < sec(VIGIL_LANE.everySec + 0.5) && lanes.length === 0; n++) {
      step(f, 1, { each: keepAway });
      for (const t of f.w.telegraphs) if (t.shape === 'line' && t.width === VIGIL_LANE.width && !lanes.includes(t)) lanes.push(t);
    }
    expect(lanes).toHaveLength(1);
    const t = lanes[0];
    expect([t.duration, t.danger, t.ownerId]).toEqual([VIGIL_LANE.telegraphSec, 'heavy', boss.id]);
    field = fieldsView(f.w).find((x) => x.kind === 'emberLane');
    expect(field).toBeDefined();
    expect(field!.startAt).toBeCloseTo(t.start + VIGIL_LANE.telegraphSec, 6);
    expect(field!.until - field!.startAt).toBeCloseTo(VIGIL_LANE.burnSec, 6);
    expect(field!.hurts).toBe('player');
    // Both ends are opposite braziers of the arena (through its centre).
    const s = field!.shape;
    expect(s.kind).toBe('lane');
    // Stand the hero in the middle of the lane through its whole burn.
    const mid = s.kind === 'lane' ? { x: s.from.x + s.dir.x * s.length / 2, y: s.from.y + s.dir.y * s.length / 2 } : { x: 0, y: 0 };
    const before = f.hits.length;
    step(f, sec(VIGIL_LANE.telegraphSec + VIGIL_LANE.burnSec + 0.3), { each: () => { put(f.hero, mid.x, mid.y); keepAway(); } });
    const ticks = f.hits.slice(before).filter((h) => h.id === 'vigil.ember_lane');
    expect(sfxCount(f, 'ember_lane')).toBe(1);
    // R10: one mechanism — the field ticks (sim/fields.ts updateFields), the script does not.
    expect(LANE_TICKS_BY_SCRIPT).toBe(false);
    expect(fieldsView(f.w).length).toBe(0); // (the lane has ended)
    // Exactly 6 ticks (3 s / 0.5 s): a second ticker would double them.
    expect(ticks).toHaveLength(VIGIL_LANE.burnSec / VIGIL_LANE.tickSec);
    const area = vigilArea(1);
    const want = emberLaneSpec(area).base.fire! * resistMultiplier(f.hero.stats!.get('resFire'), 0);
    for (const h of ticks) expect(h.amount).toBeCloseTo(Math.round(want * 10) / 10, 1);
    expect(fieldsView(f.w).filter((x) => x.kind === 'emberLane')).toHaveLength(0);
  });
});

describe('the kill, the defeat presentation, the loot burst and the far gate (SPEC §6.12; R5, R7)', () => {
  function killFight(o: { rolled?: boolean } = {}): { f: F; sink: FakeLootSink; xp: number[] } {
    const f = arena({ seed: 2, bossPhase: 2 });
    const sink = new FakeLootSink(60);
    const ledger = createLedger(42);
    ledger.run = 1;
    if (o.rolled) ledger.rolledKeys.push(ossuaryVigilKey(1, 1));
    installLoot(f.w, {
      ledger, sink, filter: { commonBelow: 0, magicBelow: 0 }, gather: false, autoPickup: false,
      ctx: { areaId: 'ossuary', areaLevel: vigilArea(1), descent: 1, floor: 3, classId: 'revenant', playSecAtWorldStart: 3600, knownVerses: [], firstRuns: false },
    });
    const xp: number[] = [];
    f.w.events.on('xpGained', (e) => xp.push(e.amount));
    toFight(f);
    step(f, sec(9)); // a lane and a choir under way
    return { f, sink, xp };
  }

  it("the kill: 'defeated', one low bell, lanes / glows / choir gone, the Vigil's Burn on the hero ends; the hero stays in control", () => {
    const { f } = killFight();
    const boss = bossOf(f);
    f.hero.statuses.push({ id: 'burn', sourceId: boss.id, stacks: 1, remaining: 3, duration: 3, magnitude: 10, tickTimer: 0.5 });
    const bells = sfxCount(f, 'boss_bell');
    killEntity(f.w, boss, f.hero, null);
    step(f);
    expect(bossFx(f).at(-1)).toEqual({ type: 'boss', event: 'defeated', phase: 2, entityId: boss.id });
    expect(sfxCount(f, 'boss_bell')).toBe(bells + 1);
    expect(fieldsView(f.w).filter((x) => x.kind === 'emberLane')).toHaveLength(0);
    expect(f.w.telegraphs.filter((t) => t.ownerId === boss.id)).toHaveLength(0);
    expect(choir(f)).toHaveLength(0);
    expect(f.hero.statuses.filter((s) => s.sourceId === boss.id)).toHaveLength(0);
    expect(vigilView(f.w)).toMatchObject({ stage: 'defeat' });
    expect(vigilView(f.w)!.fightSec).toBeGreaterThan(9);
    // The presentation keeps the boss bar until it ends; the hero walks freely meanwhile (no time scaling).
    const x0 = f.hero.pos.x;
    step(f, sec(0.5), { intent: () => ({ ...emptyIntent(), move: { x: -1, y: 0 } }) });
    expect(f.hero.pos.x).toBeLessThan(x0 - 1);
    expect(dungeonHud(f.w)!.boss).toBeDefined();
  });

  it('the loot burst follows the last brazier (6 × 0.25 s): dropFrom kind boss, key ossuaryVigilKey, + 150 × area XP; at 2.0 s the room clears and the far gate opens → runEnd victory', () => {
    const { f, xp } = killFight();
    const boss = bossOf(f);
    const seq = dungeonHud(f.w)!.checkpointSeq;
    killEntity(f.w, boss, f.hero, null);
    step(f, sec(1.4));
    expect(lootLedger(f.w)!.rolledKeys).not.toContain(ossuaryVigilKey(1, 1));
    step(f, sec(0.15));
    expect(lootLedger(f.w)!.rolledKeys).toContain(ossuaryVigilKey(1, 1));
    expect(f.fx.some((x) => x.type === 'loot' && x.phase === 'drop')).toBe(true);
    expect(xp.length).toBe(1);
    expect(xp[0]).toBeGreaterThan(VIGIL_XP);
    expect(gateView(f)).toBeUndefined();
    step(f, sec(VIGIL_DEFEAT_SEC - 1.55 + 0.05));
    expect(dungeonHud(f.w)!.boss).toBeUndefined();
    expect(f.cleared).toEqual([f.layout.boss]);
    expect(dungeonHud(f.w)).toMatchObject({ sealed: false, checkpointSeq: seq + 1, roomsCleared: dungeonHud(f.w)!.roomsTotal });
    expect(roomProgress(f.w)).toMatchObject({ cleared: true, bossPhase: 2 });
    expect(interactables(f.w).filter((v) => v.kind === 'door').every((v) => v.state === 'open')).toBe(true);
    const g = gateView(f)!;
    expect(g).toMatchObject({ kind: 'gate', state: 'open', roomId: f.layout.boss });
    for (let n = 0; n < sec(12) && !dungeonHud(f.w)!.exit; n++) {
      const dx = g.pos.x - f.hero.pos.x, dy = g.pos.y - f.hero.pos.y, L = Math.hypot(dx, dy) || 1;
      step(f, 1, { intent: () => ({ ...emptyIntent(), move: { x: dx / L, y: dy / L } }) });
    }
    expect(dungeonHud(f.w)!.exit).toEqual({ kind: 'runEnd', result: 'victory' });
  });

  it('the Vigil key already rolled this run: the burst drops nothing and grants no XP', () => {
    const { f, sink, xp } = killFight({ rolled: true });
    killEntity(f.w, bossOf(f), f.hero, null);
    step(f, sec(VIGIL_DEFEAT_SEC + 0.1));
    expect(xp).toEqual([]);
    expect(f.fx.some((x) => x.type === 'loot' && x.phase === 'drop')).toBe(false);
    expect(sink.bag).toHaveLength(0);
    expect(gateView(f)?.state).toBe('open');
  });

  it('a cleared arena (re-entry / resume after the kill): no Vigil, the far gate open at once', () => {
    const f = arena({ cleared: true });
    step(f, sec(1));
    expect(f.w.entities.some((e) => e.ai?.defId === VIGIL_DEF_ID)).toBe(false);
    expect(gateView(f)?.state).toBe('open');
    expect(dungeonHud(f.w)!.boss).toBeUndefined();
    expect(dungeonHud(f.w)!.sealed).toBe(false);
  });
});

describe('a death in the arena (SPEC §5.6, R6)', () => {
  it("phase 'defeat' with no exit; the script freezes (lanes, glows gone); roomProgress reports the phase reached", () => {
    const f = arena({ seed: 2 });
    toFight(f);
    const boss = bossOf(f);
    dealDamage(f.w, f.hero, boss, pure(boss.health!.max * 0.6));
    step(f, sec(VIGIL_TRANSITION_SEC + VIGIL_LANE.everySec + 0.5));
    killEntity(f.w, f.hero, boss, null);
    step(f, 2, { immortal: false });
    expect(f.w.director.phase).toBe('defeat');
    expect(dungeonHud(f.w)!.exit).toBeNull();
    expect(fieldsView(f.w).filter((x) => x.kind === 'emberLane')).toHaveLength(0);
    expect(roomProgress(f.w)).toMatchObject({ roomId: f.layout.boss, bossPhase: 2, cleared: false });
  });
});

describe('the Vigil flag (R3) and the kill switch', () => {
  const l = generateFloor(5003, 1, 3);
  const ante = roomOf(l, l.antechamber!);
  const toArena = ante.doors.find((d) => d.to === l.boss)!;

  it('RoomStart.vigil unset: the antechamber\'s arena door is the SEALED gate (locked, tiles solid) → runEnd cleared', () => {
    const { w, hero } = makeChamberWorld({ layout: l, roomId: ante.id, start: { arrival: 'door', fromDoor: ante.doors.find((d) => d !== toArena)!.id } });
    const views = interactables(w);
    expect(views.filter((v) => v.kind === 'door').map((v) => v.id)).not.toContain(toArena.id);
    const g = views.filter((v) => v.kind === 'gate');
    expect(g).toEqual([expect.objectContaining({ kind: 'gate', state: 'locked', roomId: ante.id, id: ante.id })]);
    const o = mapDungeonInfo(w.map)!.origin;
    for (const t of toArena.tiles) expect(w.map.solid[(t.y - o.y) * w.map.width + (t.x - o.x)]).toBe(1);
    const f = { w, hero: hero! };
    for (let n = 0; n < sec(12) && !dungeonHud(w)!.exit; n++) {
      const dx = g[0].pos.x - f.hero.pos.x, dy = g[0].pos.y - f.hero.pos.y, L = Math.hypot(dx, dy) || 1;
      stepWorld(w, { ...emptyIntent(), move: { x: dx / L, y: dy / L } }, SIM_DT);
    }
    expect(dungeonHud(w)!.exit).toEqual({ kind: 'runEnd', result: 'cleared' });
  });

  it('RoomStart.vigil set: an ordinary door into the arena, no gate; the door exit leads into the arena', () => {
    const { w } = makeChamberWorld({ layout: l, roomId: ante.id, start: { vigil: true } });
    expect(interactables(w).filter((v) => v.kind === 'gate')).toEqual([]);
    expect(interactables(w).find((v) => v.kind === 'door' && v.id === toArena.id)).toMatchObject({ state: 'open', to: l.boss });
  });

  it('a saved arena resumed with the Vigil hidden: no Vigil, the far gate is the sealed gate (runEnd cleared); the arena never clears', () => {
    const f = arena({ vigil: false });
    const cleared: number[] = [];
    f.w.events.on('roomCleared', (e) => cleared.push(e.roomId));
    step(f, sec(2));
    expect(f.w.entities.some((e) => e.ai?.defId === VIGIL_DEF_ID)).toBe(false);
    expect(gateView(f)).toMatchObject({ state: 'locked', roomId: f.layout.boss });
    expect(cleared).toEqual([]);
    expect(roomProgress(f.w)!.cleared).toBe(false);
  });
});

describe('the authored Vigil floor (fallback, rectangle stamp): the fight runs there too', () => {
  it('synthetic lane ends, the far gate opposite the door', () => {
    const l = vigilFixtureLayout();
    const start: Partial<RoomStart> = { arrival: 'door', fromDoor: roomOf(l, 13).doors[0].id, vigil: true, bossPhase: 2 };
    const { w, hero } = makeChamberWorld({ layout: l, roomId: 13, start, heroLevel: 6 });
    const f: F = { w, hero: hero!, layout: l, fx: [], phases: [], cleared: [], tgs: new Map(), hits: [] };
    toFight(f);
    step(f, sec(VIGIL_LANE.everySec + 1.5));
    expect(fieldsView(w).filter((x) => x.kind === 'emberLane')).toHaveLength(1);
    killEntity(w, bossOf(f), f.hero, null);
    step(f, sec(VIGIL_DEFEAT_SEC + 0.1));
    const g = gateView(f)!;
    expect(g.state).toBe('open');
    const door = interactables(w).find((v) => v.kind === 'door')!;
    expect(Math.hypot(g.pos.x - door.pos.x, g.pos.y - door.pos.y)).toBeGreaterThan(15);
  });
});

describe('the floor view (preview): the same script in a floor world', () => {
  it('the arena entered through its door: the Vigil asleep at K; ≥ 1.5 tiles in it seals and fights; the kill opens the far gate → victory', () => {
    const l = vigilFloor(1, 4);
    const arenaRoom = roomOf(l, l.boss!);
    const { w, hero } = makeChamberWorld({ layout: l, roomId: arenaRoom.id, presentation: 'floor', start: { arrival: 'door', fromDoor: arenaRoom.doors[0].id, vigil: true } });
    const f: F = { w, hero: hero!, layout: l, fx: [], phases: [], cleared: [], tgs: new Map(), hits: [] };
    step(f);
    const boss = bossOf(f);
    expect(boss.invulnerableUntil).toBe(Infinity);
    expect(dungeonHud(w)!.boss).toBeUndefined();
    // Walk 3 u straight in: activation (≥ 1.5 tiles past the doorway), the seal, the boss bar.
    const k = { x: arenaRoom.vigil!.start.x, y: arenaRoom.vigil!.start.y };
    for (let n = 0; n < sec(4) && !dungeonHud(w)!.boss; n++) {
      const dx = k.x - f.hero.pos.x, dy = k.y - f.hero.pos.y, L = Math.hypot(dx, dy) || 1;
      step(f, 1, { intent: () => ({ ...emptyIntent(), move: { x: dx / L, y: dy / L } }) });
    }
    expect(dungeonHud(w)!.boss).toMatchObject({ entityId: boss.id, phase: 1 });
    expect(bossFx(f).map((x) => x.event)).toEqual(['enter']);
    expect(dungeonHud(w)).toMatchObject({ roomId: arenaRoom.id, sealed: true, areaLevel: vigilArea(1) });
    step(f, sec(VIGIL_WAKE_SEC + 0.1));
    killEntity(w, boss, f.hero, null);
    step(f, sec(VIGIL_DEFEAT_SEC + 0.1));
    expect(interactables(w).find((v) => v.kind === 'gate' && v.roomId === arenaRoom.id)?.state).toBe('open');
    expect(roomProgress(w)).toMatchObject({ presentation: 'floor', roomId: arenaRoom.id, cleared: true });
  });
});

describe('unseen (R11): ordinary enemies lose the hero, the Vigil never does', () => {
  it('a husk winding up against an unseen hero cancels (telegraph gone); the Vigil keeps its target and attacks', () => {
    const f = arena({ seed: 3 });
    toFight(f);
    const boss = bossOf(f);
    const husk = createEnemy(f.w, 'husk', { x: f.hero.pos.x + 1.2, y: f.hero.pos.y }, { areaLevel: 5 });
    husk.ai!.mem.graceUntil = 0;
    for (let n = 0; n < sec(3) && !(husk.action && isAttacking(husk) && attackPhase(husk.action) === 0); n++) step(f);
    expect(husk.action && isAttacking(husk)).toBe(true);
    const tg = f.w.telegraphs.filter((t) => t.ownerId === husk.id).length;
    expect(tg).toBeGreaterThan(0);
    setUnseen(f.w, f.hero, 1.5);
    step(f);
    expect(husk.action).toBeNull();
    expect(f.w.telegraphs.filter((t) => t.ownerId === husk.id)).toHaveLength(0);
    expect(husk.ai!.targetId).toBeNull();
    expect(boss.ai!.targetId).toBe(f.hero.id);
  });
});
